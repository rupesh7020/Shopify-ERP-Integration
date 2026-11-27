import { Worker } from 'bullmq';
import { redisConnection } from '../queue';
import { OdooService } from '../services/odooService';

const odoo = new OdooService();

export const startOrderWorker = () => {
  const worker = new Worker(
    'shopify-order-sync',
    async (job) => {
      const shopifyOrder = job.data.payload;
      const orderRef = shopifyOrder.name;

      console.log(`[Worker] Processing Shopify Order ${orderRef}...`);

      const exists = await odoo.orderExists(orderRef);
      if (exists) {
        console.log(`[Worker] Order ${orderRef} already exists in Odoo. Skipping.`);
        return;
      }

      const mappedOrder = {
        shopifyOrderName: orderRef,
        customerName: `${shopifyOrder.customer?.first_name || 'Guest'} ${shopifyOrder.customer?.last_name || ''}`.trim(),
        customerEmail: shopifyOrder.email || shopifyOrder.contact_email || 'no-email@example.com',
        lineItems: shopifyOrder.line_items.map((item: any) => ({
          sku: item.sku,
          quantity: item.quantity,
          price: parseFloat(item.price),
        })),
      };

      const odooOrderId = await odoo.createSalesOrder(mappedOrder);
      console.log(`[Worker] Created Odoo Sales Order ID: ${odooOrderId} for ${orderRef}`);
    },
    {
      connection: redisConnection,
      concurrency: 5,
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed: ${err.message}`);
  });
};
