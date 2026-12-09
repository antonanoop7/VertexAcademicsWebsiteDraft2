// Teachers only: lists the subscription plans in Square with their plan variation IDs, so you can copy the right one
// into the SQUARE_PLAN_VARIATION_ID setting.
import { safe, json, userFrom, accessFor, square } from '../lib/shared.mjs';
export default safe(async (req) => {
  const user = await userFrom(req);
  if (!user) return json({ error: 'Not signed in' }, 401);
  const a = await accessFor(user);
  if (!a.isAdmin) return json({ error: 'Teachers only' }, 403);
  if (!process.env.SQUARE_ACCESS_TOKEN) return json({ error: 'SQUARE_ACCESS_TOKEN is not set' }, 400);
  try {
    const out = [];
    let cursor;
    do {
      const r = await square('/v2/catalog/list?types=SUBSCRIPTION_PLAN,SUBSCRIPTION_PLAN_VARIATION' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      (r.objects || []).forEach(o => {
        if (o.type === 'SUBSCRIPTION_PLAN_VARIATION') {
          const d = o.subscription_plan_variation_data || {}, ph = (d.phases || []).find(p => p.pricing || p.recurring_price_money) || (d.phases || [])[0] || {};
          const m = (ph.pricing && (ph.pricing.price_money || ph.pricing.price)) || ph.recurring_price_money || null;
          out.push({ id: o.id, name: d.name || '', cadence: ph.cadence || '', price: m, plan: d.subscription_plan_id || '' });
        }
      });
      cursor = r.cursor;
    } while (cursor);
    return json({ variations: out, current: process.env.SQUARE_PLAN_VARIATION_ID || null });
  } catch (e) { return json({ error: e.message }, 502); }
});
export const config = { path: '/api/plans' };
