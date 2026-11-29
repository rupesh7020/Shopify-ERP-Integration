import xmlrpc from 'xmlrpc';

export class OdooService {
  private url = process.env.ODOO_URL!;
  private db = process.env.ODOO_DB!;
  private username = process.env.ODOO_USERNAME!;
  private password = process.env.ODOO_PASSWORD!;

  private execute(client: xmlrpc.Client, method: string, params: any[]): Promise<any> {
    return new Promise((resolve, reject) => {
      client.methodCall(method, params, (err, value) => {
        if (err) reject(err);
        else resolve(value);
      });
    });
  }

  private async authenticate(): Promise<number> {
    const common = xmlrpc.createClient({ url: `${this.url}/xmlrpc/2/common` });
    return this.execute(common, 'authenticate', [this.db, this.username, this.password, {}]);
  }

  async orderExists(shopifyOrderName: string): Promise<boolean> {
    const uid = await this.authenticate();
    const models = xmlrpc.createClient({ url: `${this.url}/xmlrpc/2/object` });

    const existingIds = await this.execute(models, 'execute_kw', [
      this.db, uid, this.password,
      'sale.order', 'search',
      [[['client_order_ref', '=', shopifyOrderName]]],
    ]);

    return existingIds.length > 0;
  }

  async createSalesOrder(orderData: {
    shopifyOrderName: string;
    customerName: string;
    customerEmail: string;
    lineItems: { sku: string; quantity: number; price: number }[];
  }) {
    const uid = await this.authenticate();
    const models = xmlrpc.createClient({ url: `${this.url}/xmlrpc/2/object` });

    const partnerIds = await this.execute(models, 'execute_kw', [
      this.db, uid, this.password,
      'res.partner', 'search',
      [[['email', '=', orderData.customerEmail]]],
    ]);

    let partnerId = partnerIds[0];
    if (!partnerId) {
      partnerId = await this.execute(models, 'execute_kw', [
        this.db, uid, this.password,
        'res.partner', 'create',
        [{ name: orderData.customerName, email: orderData.customerEmail }],
      ]);
    }

    const orderLines = [];
    for (const item of orderData.lineItems) {
      const productIds = await this.execute(models, 'execute_kw', [
        this.db, uid, this.password,
        'product.product', 'search',
        [[['default_code', '=', item.sku]]],
      ]);

      if (!productIds.length) {
        throw new Error(`SKU not found in Odoo: ${item.sku}`);
      }

      orderLines.push([0, 0, {
        product_id: productIds[0],
        product_uom_qty: item.quantity,
        price_unit: item.price,
      }]);
    }

    const salesOrderId = await this.execute(models, 'execute_kw', [
      this.db, uid, this.password,
      'sale.order', 'create',
      [{
        partner_id: partnerId,
        client_order_ref: orderData.shopifyOrderName,
        order_line: orderLines,
      }],
    ]);

    return salesOrderId;
  }

    async getProductQuantities(): Promise<{ sku: string; quantity: number }[]> {
    const uid = await this.authenticate();
    const models = xmlrpc.createClient({ url: `${this.url}/xmlrpc/2/object` });

    // Only sync e-commerce SKUs (e.g., matching "SKU-%")
    const products = await this.execute(models, 'execute_kw', [
      this.db,
      uid,
      this.password,
      'product.product',
      'search_read',
      [[['default_code', '=like', 'SKU-%']]],
      { fields: ['default_code', 'qty_available'] },
    ]);

    console.log('[Odoo] E-commerce products to sync:', products);

    return products.map((p: any) => ({
      sku: String(p.default_code).trim(),
      quantity: Math.floor(p.qty_available),
    }));
  }
}
