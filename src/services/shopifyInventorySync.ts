import { getShopifyAccessToken } from './shopifyAuth';

export async function updateShopifyInventory(inventoryItemId: string, locationId: string, quantity: number) {
  const token = await getShopifyAccessToken();
  const domain = process.env.SHOPIFY_STORE_DOMAIN!;
  const version = process.env.SHOPIFY_API_VERSION || '2026-10';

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

  const response = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token,
    },
    body: JSON.stringify({
      query: mutation,
      variables: {
        input: {
          name: 'available',
          reason: 'correction',
          ignoreCompareQuantity: true,
          quantities: [
            {
              inventoryItemId,
              locationId,
              quantity,
            },
          ],
        },
      },
    }),
  });

  const result = await response.json();

  // Senior Interview Talking Point: Cost-based GraphQL Throttle Monitoring
  const throttle = result.extensions?.cost?.throttleStatus;
  if (throttle) {
    console.log(`[GraphQL Cost] Available: ${throttle.currentlyAvailable}/${throttle.maximumAvailable} pts`);
  }

  if (result.data?.inventorySetQuantities?.userErrors?.length) {
    throw new Error(JSON.stringify(result.data.inventorySetQuantities.userErrors));
  }

  return result.data;
}
