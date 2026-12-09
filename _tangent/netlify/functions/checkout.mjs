// Starts a Square checkout for the subscription plan and returns the Square-hosted payment page URL.
import { safe, json, userFrom, createCheckout } from '../lib/shared.mjs';
export default safe(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const user = await userFrom(req);
  if (!user) return json({ error: 'Not signed in' }, 401);
  try { return json({ url: await createCheckout(user, new URL(req.url).origin) }); }
  catch (e) { console.error(e, e.square); return json({ error: e.message || 'Checkout failed' }, 502); }
});
export const config = { path: '/api/checkout' };
