import { OdooService } from '../services/odooService';
import { syncSkuInventoryToShopify } from '../services/shopifyInventorySync';

const odoo = new OdooService();

export const startInventorySyncPoller = (intervalMs = 15000) => {
  console.log(`[InventoryPoller] Started ERP -> Shopify sync every ${intervalMs / 1000}s`);

  const runSync = async () => {
    try {
      const items = await odoo.getProductQuantities();
      for (const item of items) {
        await syncSkuInventoryToShopify(item.sku, item.quantity);
      }
    } catch (err: any) {
      console.error('[InventoryPoller] Sync error:', err.message);
    }
  };

  // Run immediately on startup, then poll on interval
  runSync();
  setInterval(runSync, intervalMs);
};
