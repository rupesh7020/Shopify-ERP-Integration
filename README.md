# Shopify ↔ Odoo ERP Event-Driven Middleware

Production-grade **Node.js (TypeScript)** integration middleware demonstrating resilient, bidirectional synchronization between **Shopify (GraphQL Admin API & Webhooks)** and **Odoo 17 ERP (XML-RPC)**.

---

## System Architecture

```text
[Shopify Store]
      │
      ├─► 1. Webhook (orders/create) ─► [Express Receiver] ─► HMAC Verification ─► 200 OK (<5s)
      │                                         │
      │                                         ▼
      │                                 [Redis / BullMQ] (Exponential Backoff + DLQ)
      │                                         │
      │                                         ▼
      │                                 [Node.js Worker] ──► Idempotency Check ──► [Odoo ERP]
      │
      ◄─ 2. GraphQL Mutation ◄────────── [Inventory Sync] ◄── Stock Updates ───────┘
         (inventorySetQuantities + Throttle Monitoring)
```

---

## Key Architectural Decisions & Engineering Highlights

* **Zero-Timeout Webhook Ingestion:** Express validates the `X-Shopify-Hmac-Sha256` signature against the raw request buffer (`crypto.timingSafeEqual`), pushes the event into a **Redis-backed BullMQ queue**, and returns `200 OK` within milliseconds—preventing Shopify's 5-second timeout from dropping orders during traffic spikes.
* **Two-Layer Idempotency:**
  1. *Queue Level:* Uses `X-Shopify-Webhook-Id` as the BullMQ `jobId` to deduplicate identical webhook deliveries before processing.
  2. *ERP Database Level:* Queries Odoo's `sale.order` model (`client_order_ref`) before creation so orders are never duplicated even if queues are replayed.
* **OAuth Client Credentials + Redis Caching:** Dynamically exchanges `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` for 24-hour Admin API access tokens (`grant_type=client_credentials`) and caches them in Redis with an automated refresh buffer.
* **Fault Tolerance & Dead Letter Queue (DLQ):** Configured with exponential backoff retries (`attempts: 5`) and `removeOnFail: false` so transient ERP downtime or missing SKUs self-heal without losing payloads.
* **GraphQL Cost-Based Rate-Limit Awareness:** Reverse inventory sync (`inventorySetQuantities`) inspects `extensions.cost.throttleStatus` to track calculated query cost points and avoid `429 Throttled` responses.

---

## Project Structure

```text
├── docker-compose.yml                  # Spins up Odoo 17, PostgreSQL 15, and Redis 7
├── .env.example                        # Environment configuration template
└── src/
    ├── index.ts                        # Express server + rawBody capture + worker bootstrap
    ├── queue.ts                        # Redis connection & BullMQ retry/DLQ configuration
    ├── webhooks/
    │   └── shopifyWebhook.ts           # HMAC-SHA256 verification & queue producer
    ├── workers/
    │   └── orderWorker.ts              # Concurrency-limited consumer & data mapper
    └── services/
        ├── shopifyAuth.ts              # OAuth Client Credentials token manager + Redis cache
        ├── shopifyInventorySync.ts     # GraphQL inventorySetQuantities + cost monitor
        └── odooService.ts              # Odoo XML-RPC client & idempotent order creator
```

---

## Local Setup & Quickstart

### 1. Start Local Infrastructure (Odoo, Postgres, Redis)
```bash
docker compose up -d
```
* Access Odoo at `http://localhost:8069`, create a database, activate **Sales** and **Inventory**, and create storable products with matching **Internal References** (e.g., `SKU-001`).

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Update `.env` with your Shopify Dev Dashboard (`SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`), Webhook Signing Secret, and Odoo credentials.

### 3. Install Dependencies & Start Middleware
```bash
npm install
npx tsx src/index.ts
```
