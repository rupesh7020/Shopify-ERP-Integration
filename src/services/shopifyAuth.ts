import { redisConnection } from '../queue';

const TOKEN_CACHE_KEY = 'shopify:admin_access_token';

export async function getShopifyAccessToken(): Promise<string> {
  const cachedToken = await redisConnection.get(TOKEN_CACHE_KEY);
  if (cachedToken) {
    return cachedToken;
  }

  const domain = process.env.SHOPIFY_STORE_DOMAIN!;
  const response = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.SHOPIFY_CLIENT_ID!,
      client_secret: process.env.SHOPIFY_CLIENT_SECRET!,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to fetch Shopify token (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as { access_token: string; expires_in: number };
  const ttlSeconds = Math.max((data.expires_in || 86400) - 3600, 60);
  await redisConnection.set(TOKEN_CACHE_KEY, data.access_token, 'EX', ttlSeconds);

  console.log('[ShopifyAuth] Fetched and cached new Admin API access token');
  return data.access_token;
}
