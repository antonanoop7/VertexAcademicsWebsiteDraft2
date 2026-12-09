// Cancels the person's Square subscription at the end of the period they have paid for.
import { safe, json, userFrom, sbSelect, sbUpsert, square } from '../lib/shared.mjs';
export default safe(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const user = await userFrom(req);
  if (!user) return json({ error: 'Not signed in' }, 401);
  const [row] = await sbSelect('subscriptions', `user_id=eq.${encodeURIComponent(user.id)}&select=*`);
  if (!row || !row.square_subscription_id) return json({ error: 'No subscription found' }, 404);
  try {
    const { subscription: s } = await square(`/v2/subscriptions/${encodeURIComponent(row.square_subscription_id)}/cancel`, {});
    await sbUpsert('subscriptions', { ...row, status: s.status, canceled_date: s.canceled_date || null, charged_through_date: s.charged_through_date || row.charged_through_date, checked_at: new Date().toISOString() });
    return json({ ok: true, canceledDate: s.canceled_date || null });
  } catch (e) { console.error(e, e.square); return json({ error: e.message || 'Could not cancel' }, 502); }
});
export const config = { path: '/api/cancel' };
