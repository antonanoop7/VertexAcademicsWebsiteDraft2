// Shared server code for the Netlify functions: Supabase (via its REST API), Square, and the access cookie.
import crypto from 'node:crypto';

const env = k => (process.env[k] || '').trim();
export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

// ---------- Supabase ----------
const SB = () => env('SUPABASE_URL').replace(/\/$/, '');
// Works with either kind of Supabase key: a legacy service_role key (a JWT, also sent as the Bearer token) or a newer
// secret key (sb_secret_..., which Supabase accepts in the apikey header only).
const svc = () => { const k = env('SUPABASE_SERVICE_ROLE_KEY'); return /^sb_secret_/.test(k) ? { apikey: k } : { apikey: k, Authorization: 'Bearer ' + k }; };

// The signed-in person, from the Bearer token the browser sends. Returns null if the token is missing or invalid.
export async function userFrom(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  const r = await fetch(SB() + '/auth/v1/user', { headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: 'Bearer ' + m[1] } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? { id: u.id, email: (u.email || '').toLowerCase(), name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || '' } : null;
}

export async function sbSelect(table, query) {
  const r = await fetch(`${SB()}/rest/v1/${table}?${query}`, { headers: svc() });
  if (!r.ok) throw new Error(`Supabase ${table}: ${r.status} ${await r.text()}`);
  return r.json();
}
export async function sbUpsert(table, row) {
  const r = await fetch(`${SB()}/rest/v1/${table}`, {
    method: 'POST', headers: { ...svc(), 'content-type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row)
  });
  if (!r.ok) throw new Error(`Supabase ${table}: ${r.status} ${await r.text()}`);
}
const eq = v => 'eq.' + encodeURIComponent(v);
// Case-insensitive exact match: escape LIKE wildcards so an email can only match itself.
const likeExact = v => encodeURIComponent(String(v).replace(/[\\%_*]/g, m => '\\' + m));

// ---------- Square ----------
const SQ = () => env('SQUARE_ENV') === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';
export async function square(path, body, method) {
  const r = await fetch(SQ() + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { Authorization: 'Bearer ' + env('SQUARE_ACCESS_TOKEN'), 'Square-Version': '2025-01-23', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Square: ' + ((data.errors && data.errors[0] && data.errors[0].detail) || r.status)); e.square = data; throw e; }
  return data;
}

const money = m => m && typeof m.amount === 'number' ? { amount: m.amount, currency: m.currency || 'AUD' } : null;
// The subscription plan students buy: its name, first-phase price and how often it charges.
export async function planInfo() {
  const id = env('SQUARE_PLAN_VARIATION_ID');
  if (!id || !env('SQUARE_ACCESS_TOKEN')) return null;
  const { object: o } = await square('/v2/catalog/object/' + encodeURIComponent(id));
  const d = (o && o.subscription_plan_variation_data) || {};
  const phases = d.phases || [];
  const priceOf = p => money((p.pricing && (p.pricing.price_money || p.pricing.price)) || p.recurring_price_money);
  const first = phases[0] || {};
  // Plans made in the Square Dashboard price each phase RELATIVE to the plan's item: the price is the item's price.
  const relative = phases.some(p => p.pricing && p.pricing.type === 'RELATIVE');
  let item = null;
  if (relative && d.subscription_plan_id) {
    const { object: plan } = await square('/v2/catalog/object/' + encodeURIComponent(d.subscription_plan_id));
    const itemId = plan && plan.subscription_plan_data && (plan.subscription_plan_data.eligible_item_ids || [])[0];
    if (itemId) {
      const { object: it } = await square('/v2/catalog/object/' + encodeURIComponent(itemId));
      const v = it && it.item_data && (it.item_data.variations || [])[0];
      if (v) item = { variationId: v.id, name: it.item_data.name, price: money(v.item_variation_data && v.item_variation_data.price_money) };
    }
  }
  const phasePrice = p => relative ? (p.pricing && p.pricing.type === 'RELATIVE' ? (item && item.price) : priceOf(p)) : priceOf(p);
  const paid = phases.find(p => (phasePrice(p) || {}).amount > 0) || first;
  const firstPrice = phasePrice(first) || { amount: 0, currency: 'AUD' };
  return {
    id, name: (item && item.name) || d.name || 'Tangent', cadence: paid.cadence || first.cadence || 'MONTHLY',
    price: phasePrice(paid), firstPrice, item,
    trialDays: phases.length > 1 && !firstPrice.amount && first.periods ? first.periods : 0, trialCadence: phases.length > 1 ? first.cadence : null
  };
}

async function locationId() {
  if (env('SQUARE_LOCATION_ID')) return env('SQUARE_LOCATION_ID');
  const { locations = [] } = await square('/v2/locations');
  const l = locations.find(x => x.status === 'ACTIVE') || locations[0];
  if (!l) throw new Error('No Square location found');
  return l.id;
}

export async function createCheckout(user, origin) {
  const plan = await planInfo();
  if (!plan) throw new Error('Payments are not set up yet');
  const loc = await locationId();
  // Item-based plans (made in the Dashboard) check out as an order for the plan's item; flat-price plans use quick pay.
  const out = await square('/v2/online-checkout/payment-links', {
    idempotency_key: crypto.randomUUID(),
    ...(plan.item
      ? { order: { location_id: loc, line_items: [{ quantity: '1', catalog_object_id: plan.item.variationId }] } }
      : { quick_pay: { name: plan.name, price_money: plan.firstPrice, location_id: loc } }),
    checkout_options: { subscription_plan_id: plan.id, redirect_url: origin + '/?paid=1', ask_for_shipping_address: false },
    pre_populated_data: user.email ? { buyer_email: user.email } : undefined
  });
  const link = out.payment_link || {};
  const orderId = link.order_id || (out.related_resources && out.related_resources.orders && out.related_resources.orders[0] && out.related_resources.orders[0].id);
  if (orderId) await sbUpsert('checkouts', { order_id: orderId, user_id: user.id });
  return link.url;
}

// Find the person's Square subscription (through the customer on any checkout they started) and store its status.
export async function refreshSubscription(user, row) {
  const customers = new Set(row && row.square_customer_id ? [row.square_customer_id] : []);
  const checks = await sbSelect('checkouts', `user_id=${eq(user.id)}&select=order_id&order=created_at.desc&limit=10`);
  for (const c of checks) {
    try {
      const { order } = await square('/v2/orders/' + encodeURIComponent(c.order_id));
      const cid = order && (order.customer_id || (order.tenders || []).map(t => t.customer_id).find(Boolean));
      if (cid) customers.add(cid);
    } catch (e) { /* order not paid or not found yet */ }
  }
  let best = null;
  if (customers.size) {
    const { subscriptions = [] } = await square('/v2/subscriptions/search', { query: { filter: { customer_ids: [...customers] } } });
    const planId = env('SQUARE_PLAN_VARIATION_ID');
    const mine = subscriptions.filter(s => !planId || s.plan_variation_id === planId || s.plan_id === planId);
    const rank = s => ({ ACTIVE: 4, PENDING: 3, PAUSED: 2, CANCELED: 1 }[s.status] || 0);
    best = (mine.length ? mine : subscriptions).sort((a, b) => rank(b) - rank(a) || String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
  }
  const next = {
    user_id: user.id, status: best ? best.status : 'NONE',
    square_customer_id: best ? best.customer_id : (row && row.square_customer_id) || [...customers][0] || null,
    square_subscription_id: best ? best.id : null, canceled_date: best ? best.canceled_date || null : null,
    charged_through_date: best ? best.charged_through_date || null : null, checked_at: new Date().toISOString()
  };
  await sbUpsert('subscriptions', next);
  return next;
}

// Decide whether this person can use Tangent. Admins and free-access emails always can; others need an active subscription.
export async function accessFor(user, { fresh } = {}) {
  const [admin, free] = await Promise.all([
    sbSelect('admins', `email=ilike.${likeExact(user.email)}&select=email`),
    sbSelect('free_access', `email=ilike.${likeExact(user.email)}&select=email`)
  ]);
  const isAdmin = admin.length > 0;
  const [row] = await sbSelect('subscriptions', `user_id=${eq(user.id)}&select=*`);
  let sub = row || null;
  const stale = !sub || !sub.checked_at || Date.now() - Date.parse(sub.checked_at) > 6 * 3600e3;
  if (!isAdmin && !free.length && (fresh || stale || sub.status !== 'ACTIVE') && env('SQUARE_ACCESS_TOKEN')) {
    try { sub = await refreshSubscription(user, sub); } catch (e) { console.error(e); }
  }
  const active = !!sub && sub.status === 'ACTIVE';
  return { ok: isAdmin || free.length > 0 || active, isAdmin, free: free.length > 0, sub };
}

// ---------- Access cookie (checked by the edge function before serving /app) ----------
const b64u = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function accessCookie(uid, hours = 12) {
  const exp = Math.floor(Date.now() / 1000) + hours * 3600, body = `${uid}.${exp}`;
  const sig = b64u(crypto.createHmac('sha256', env('COOKIE_SECRET')).update(body).digest());
  return `tg=${body}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${hours * 3600}`;
}
export const clearCookie = 'tg=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

export async function profileUpsert(user) {
  try { await sbUpsert('profiles', { id: user.id, email: user.email, name: user.name || null }); } catch (e) { console.error(e); }
}
export const missing = keys => keys.filter(k => !env(k));

// Turn a crash into a readable JSON error, so the page can show what went wrong.
export const safe = fn => async (req, ctx) => {
  try { return await fn(req, ctx); }
  catch (e) { console.error(e); return json({ error: 'Server error: ' + String(e && e.message || e).slice(0, 300) }, 500); }
};
