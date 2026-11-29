import express from 'express';
import dotenv from 'dotenv';
import { handleOrderCreateWebhook } from './webhooks/shopifyWebhook';
import { startOrderWorker } from './workers/orderWorker';
import { startInventorySyncPoller } from './workers/inventoryWorker';
import { getShopifyAccessToken } from './services/shopifyAuth';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(
  express.json({
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

app.use((req, _res, next) => {
  console.log(`[Incoming] ${req.method} ${req.url}`);
  next();
});

app.post('/webhooks/orders/create', handleOrderCreateWebhook);

app.listen(PORT, async () => {
  console.log(`Middleware server running on port ${PORT}`);
  startOrderWorker();
  startInventorySyncPoller(15000);

  try {
    await getShopifyAccessToken();
    console.log('Shopify OAuth connection verified!');
  } catch (err: any) {
    console.error('Shopify Auth Error:', err.message);
  }
});
