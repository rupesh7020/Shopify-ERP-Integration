import { Request, Response } from 'express';
import crypto from 'crypto';
import { orderSyncQueue } from '../queue';

export const handleOrderCreateWebhook = async (req: Request, res: Response) => {
  const hmacHeader = req.get('X-Shopify-Hmac-Sha256');
  const webhookId = req.get('X-Shopify-Webhook-Id');
  const rawBody = (req as any).rawBody;

  if (!hmacHeader || !rawBody) {
    return res.status(401).send('Missing HMAC or raw body');
  }

  const generatedHash = crypto
    .createHmac('sha256', process.env.SHOPIFY_WEBHOOK_SECRET!)
    .update(rawBody, 'utf8')
    .digest('base64');

  const isValid = crypto.timingSafeEqual(
    Buffer.from(generatedHash),
    Buffer.from(hmacHeader)
  );

  if (!isValid) {
    return res.status(401).send('Invalid HMAC signature');
  }

  await orderSyncQueue.add(
    'sync-order',
    { payload: req.body },
    { jobId: webhookId }
  );

  return res.status(200).send('Accepted');
};
