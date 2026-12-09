// Called after sign-in: records the profile, checks access (teacher, free access or active Square subscription),
// and on success sets the cookie that lets the browser open /app.
import { safe, json, userFrom, accessFor, accessCookie, profileUpsert, planInfo, missing, sbSelect } from '../lib/shared.mjs';
export default safe(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const miss = missing(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'COOKIE_SECRET']);
  if (miss.length) return json({ error: 'Missing settings: ' + miss.join(', ') }, 500);
  const user = await userFrom(req);
  if (!user) return json({ error: 'Not signed in' }, 401);
  await profileUpsert(user);
  const fresh = new URL(req.url).searchParams.has('fresh');
  const a = await accessFor(user, { fresh });
  // Students are asked for their school once. If the school column hasn't been added in Supabase yet, nobody is asked.
  let askSchool = false;
  if (!a.isAdmin) try { const [p] = await sbSelect('profiles', 'select=school&id=eq.' + encodeURIComponent(user.id)); askSchool = !!p && !p.school; } catch (e) { console.error(e); }
  const sub = a.sub ? { status: a.sub.status, canceledDate: a.sub.canceled_date, chargedThrough: a.sub.charged_through_date, canCancel: a.sub.status === 'ACTIVE' && !a.sub.canceled_date && !!a.sub.square_subscription_id } : null;
  if (a.ok) return json({ ok: true, isAdmin: a.isAdmin, free: a.free, sub, user, askSchool }, 200, { 'set-cookie': accessCookie(user.id) });
  let plan = null; try { plan = await planInfo(); } catch (e) { console.error(e); }
  return json({ ok: false, isAdmin: false, sub, plan, user, askSchool });
});
export const config = { path: '/api/enter' };
