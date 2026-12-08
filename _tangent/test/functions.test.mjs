// Unit tests for the Netlify functions with Supabase and Square mocked. Run: node test/functions.test.mjs
import assert from 'node:assert/strict';
Object.assign(process.env, { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', COOKIE_SECRET: 'secret123', SQUARE_ACCESS_TOKEN: 'sq', SQUARE_PLAN_VARIATION_ID: 'VAR1' });
const DB = { admins: [], free_access: [], profiles: [], subscriptions: [], checkouts: [] };
const SQ = { orders: {}, subs: [], canceled: [], links: [] };
const users = { tokS: { id: '11111111-1111-1111-1111-111111111111', email: 'Stu@x.com', user_metadata: { full_name: 'Stu Dent' } }, tokA: { id: '22222222-2222-2222-2222-222222222222', email: 'boss@vertex.com', user_metadata: {} } };
const resp = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url), h = o.headers || {}, body = o.body ? JSON.parse(o.body) : null;
  if (u.host === 'sb.test') {
    if (u.pathname === '/auth/v1/user') { const t = (h.Authorization || '').replace('Bearer ', ''); return users[t] ? resp(users[t]) : resp({}, 401); }
    const table = u.pathname.split('/').pop();
    if ((o.method || 'GET') === 'POST') { const key = table === 'checkouts' ? 'order_id' : table === 'subscriptions' ? 'user_id' : 'id'; const rows = DB[table]; const i = rows.findIndex(r => r[key] === body[key]); if (i >= 0) rows[i] = { ...rows[i], ...body }; else rows.push(body); return new Response(null, { status: 201 }); }
    let rows = DB[table].slice();
    for (const [k, v] of u.searchParams) {
      if (['select', 'order', 'limit'].includes(k)) continue;
      if (v.startsWith('eq.')) rows = rows.filter(r => String(r[k]) === v.slice(3));
      if (v.startsWith('ilike.')) { const want = v.slice(6).replace(/\\(.)/g, '$1').toLowerCase(); rows = rows.filter(r => String(r[k]).toLowerCase() === want); }
    }
    return resp(rows);
  }
  if (u.host === 'connect.squareup.com') {
    const p = u.pathname;
    if (p === '/v2/catalog/object/VAR1') return resp({ object: { subscription_plan_variation_data: { name: 'Tangent Monthly', phases: [{ cadence: 'MONTHLY', pricing: { type: 'STATIC', price_money: { amount: 1999, currency: 'AUD' } } }] } } });
    if (p === '/v2/locations') return resp({ locations: [{ id: 'LOC', status: 'ACTIVE' }] });
    if (p === '/v2/online-checkout/payment-links') { SQ.links.push(body); return resp({ payment_link: { url: 'https://square.link/u/abc', order_id: 'ORD' + SQ.links.length } }); }
    if (p.startsWith('/v2/orders/')) { const o2 = SQ.orders[p.split('/').pop()]; return o2 ? resp({ order: o2 }) : resp({ errors: [{ detail: 'nf' }] }, 404); }
    if (p === '/v2/subscriptions/search') return resp({ subscriptions: SQ.subs.filter(s => body.query.filter.customer_ids.includes(s.customer_id)) });
    if (/\/v2\/subscriptions\/.+\/cancel/.test(p)) { const id = p.split('/')[3]; SQ.canceled.push(id); return resp({ subscription: { id, status: 'ACTIVE', canceled_date: '2027-01-08', charged_through_date: '2027-01-08' } }); }
  }
  throw new Error('unexpected fetch ' + url);
};
const call = async (mod, tok, method = 'POST', path = '/x') => { const { default: f } = await import('../netlify/functions/' + mod + '.mjs'); const r = await f(new Request('https://tangent.test' + path, { method, headers: tok ? { authorization: 'Bearer ' + tok } : {} })); return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie') }; };

// not signed in
assert.equal((await call('enter', null)).status, 401);
// student without subscription sees the plan
let r = await call('enter', 'tokS');
assert.equal(r.body.ok, false); assert.equal(r.body.plan.price.amount, 1999); assert.equal(r.cookie, null);
assert.equal(DB.profiles[0].name, 'Stu Dent');
// checkout: payment link with plan variation and prefilled email, and the order is remembered
r = await call('checkout', 'tokS');
assert.equal(r.body.url, 'https://square.link/u/abc');
assert.equal(SQ.links[0].checkout_options.subscription_plan_id, 'VAR1'); assert.equal(SQ.links[0].quick_pay.location_id, 'LOC');
assert.equal(SQ.links[0].quick_pay.price_money.amount, 1999); assert.equal(SQ.links[0].pre_populated_data.buyer_email, 'stu@x.com');
assert.deepEqual(DB.checkouts[0], { order_id: 'ORD1', user_id: users.tokS.id });
// payment completes: order gets a customer, customer has an active subscription
SQ.orders.ORD1 = { id: 'ORD1', customer_id: 'CUST' }; SQ.subs.push({ id: 'SUB', customer_id: 'CUST', status: 'ACTIVE', plan_variation_id: 'VAR1', charged_through_date: '2027-01-08', created_at: '2026-12-08' });
r = await call('enter', 'tokS', 'POST', '/api/enter?fresh=1');
assert.equal(r.body.ok, true); assert.match(r.cookie, /^tg=11111111-1111-1111-1111-111111111111\.\d+\.[\w-]+; Path=\/; HttpOnly; Secure/);
assert.equal(r.body.sub.canCancel, true);
// the cookie passes the edge gate; a tampered one does not
globalThis.Netlify = { env: { get: k => process.env[k] } };
const { default: gate } = await import('../netlify/edge-functions/gate.js');
const val = r.cookie.split(';')[0].slice(3);
const ctx = v => ({ cookies: { get: () => v }, next: () => new Response('APP') });
assert.equal(await (await gate(new Request('https://tangent.test/app'), ctx(val))).text(), 'APP');
assert.equal((await gate(new Request('https://tangent.test/app'), ctx(val.slice(0, -2) + 'xx'))).status, 302);
assert.equal((await gate(new Request('https://tangent.test/app'), ctx(undefined))).status, 302);
const expired = val.replace(/\.(\d+)\./, '.1000.'); assert.equal((await gate(new Request('https://tangent.test/app'), ctx(expired))).status, 302);
// cancel: Square is asked to cancel, status shows the end date
r = await call('cancel', 'tokS');
assert.equal(r.body.canceledDate, '2027-01-08'); assert.deepEqual(SQ.canceled, ['SUB']);
r = await call('enter', 'tokS'); assert.equal(r.body.ok, true); assert.equal(r.body.sub.canCancel, false); assert.equal(r.body.sub.canceledDate, '2027-01-08');
// subscription ends
SQ.subs[0].status = 'CANCELED'; r = await call('enter', 'tokS', 'POST', '/api/enter?fresh=1'); assert.equal(r.body.ok, false);
// admin (case-insensitive) and free access
DB.admins.push({ email: 'BOSS@vertex.com' }); r = await call('enter', 'tokA'); assert.equal(r.body.ok, true); assert.equal(r.body.isAdmin, true);
DB.free_access.push({ email: 'stu@x.com' }); r = await call('enter', 'tokS'); assert.equal(r.body.ok, true); assert.equal(r.body.free, true);
// LIKE wildcards can't widen a match
DB.admins.push({ email: 'a_b@x.com' }); users.tokW = { id: '33333333-3333-3333-3333-333333333333', email: 'acb@x.com', user_metadata: {} };
r = await call('enter', 'tokW'); assert.equal(r.body.isAdmin, false);
// plans: teachers only
assert.equal((await call('plans', 'tokS', 'GET')).status, 403);
// Dashboard-made plan: RELATIVE pricing, price comes from the plan's item; checkout is an order for that item
process.env.SQUARE_PLAN_VARIATION_ID = 'VAR2';
const prevFetch = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url);
  if (u.pathname === '/v2/catalog/object/VAR2') return resp({ object: { subscription_plan_variation_data: { name: 'Monthly', subscription_plan_id: 'PLAN2', phases: [{ cadence: 'MONTHLY', pricing: { type: 'RELATIVE' } }] } } });
  if (u.pathname === '/v2/catalog/object/PLAN2') return resp({ object: { subscription_plan_data: { eligible_item_ids: ['ITEM2'] } } });
  if (u.pathname === '/v2/catalog/object/ITEM2') return resp({ object: { item_data: { name: 'Tangent Subscription', variations: [{ id: 'IV2', item_variation_data: { price_money: { amount: 2499, currency: 'AUD' } } }] } } });
  return prevFetch(url, o);
};
r = await call('enter', 'tokW'); assert.equal(r.body.plan.price.amount, 2499); assert.equal(r.body.plan.cadence, 'MONTHLY');
r = await call('checkout', 'tokW'); const last = SQ.links[SQ.links.length - 1];
assert.equal(last.quick_pay, undefined); assert.deepEqual(last.order.line_items, [{ quantity: '1', catalog_object_id: 'IV2' }]); assert.equal(last.checkout_options.subscription_plan_id, 'VAR2');
console.log('FUNCTIONS OK');
