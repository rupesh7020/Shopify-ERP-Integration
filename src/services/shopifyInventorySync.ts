import { getShopifyAccessToken } from './shopifyAuth';
import { redisConnection } from '../queue';

interface ShopifyInventoryTarget {
  inventoryItemId: string;
  locationId: string;
}

async function shopifyGraphQL(query: string, variables: Record<string, any> = {}) {
  const token = await getShopifyAccessToken();
  const domain = process.env.SHOPIFY_STORE_DOMAIN!;
  const version = process.env.SHOPIFY_API_VERSION || '2026-10';

  const response = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
  });

  const result = await response.json();

  const throttle = result.extensions?.cost?.throttleStatus;
  if (throttle) {
    console.log(
      `[GraphQL Cost] Requested: ${result.extensions.cost.requestedQueryCost} | Available: ${throttle.currentlyAvailable}/${throttle.maximumAvailable}`
    );
  }

  return result;
}

async function resolveInventoryTarget(sku: string): Promise<ShopifyInventoryTarget | null> {
  const cacheKey = `shopify:sku_map:${sku}`;
  const cached = await redisConnection.get(cacheKey);
  if (cached) {
    return cached === 'NOT_FOUND' ? null : JSON.parse(cached);
  }

  const query = `
    query getInventoryItemBySku($query: String!) {
      productVariants(first: 1, query: $query) {
        edges {
          node {
            sku
            inventoryItem {
              id
              inventoryLevels(first: 1) {
                edges {
                  node {
                    location {
                      id
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  `;

const result = await shopifyGraphQL(query, { query: `sku:${sku}` });
// console.log('[Debug Shopify Lookup]', sku, JSON.stringify(result));
  const variant = result.data?.productVariants?.edges?.[0]?.node;
  const inventoryItemId = variant?.inventoryItem?.id;
  const locationId = variant?.inventoryItem?.inventoryLevels?.edges?.[0]?.node?.location?.id;

  if (!inventoryItemId || !locationId) {
    return null;
  }

  const target = { inventoryItemId, locationId };
  await redisConnection.set(cacheKey, JSON.stringify(target), 'EX', 86400);
  return target;
}

export async function syncSkuInventoryToShopify(sku: string, quantity: number) {
  const target = await resolveInventoryTarget(sku);
  if (!target) {
    console.warn(`[InventorySync] SKU "${sku}" not found or has no location in Shopify. Skipping.`);
    return;
  }

  const lastQtyKey = `shopify:last_synced_qty:${sku}`;
  const lastSyncedQty = await redisConnection.get(lastQtyKey);
  if (lastSyncedQty !== null && Number(lastSyncedQty) === quantity) {
    return;
  }

  const mutation = `
    mutation inventorySetQuantities($input: InventorySetQuantitiesInput!) {
      inventorySetQuantities(input: $input) {
        inventoryAdjustmentGroup {
          reason
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const result = await shopifyGraphQL(mutation, {
    input: {
      name: 'available',
      reason: 'correction',
      ignoreCompareQuantity: true,
      quantities: [
        {
          inventoryItemId: target.inventoryItemId,
          locationId: target.locationId,
          quantity,
        },
      ],
    },
  });

  if (result.data?.inventorySetQuantities?.userErrors?.length) {
    throw new Error(JSON.stringify(result.data.inventorySetQuantities.userErrors));
  }

  await redisConnection.set(lastQtyKey, String(quantity));
  console.log(`[InventorySync] Synced ${sku} -> Shopify Available Qty: ${quantity}`);
}
