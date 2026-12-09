// End-to-end test of the hosted site in Chromium, with Supabase and the /api functions mocked.
// Run: node test/browser.test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', 'public');
const MJ = fs.readFileSync(path.join(__dirname, '../../jsd/node_modules/mathjax/es5/tex-svg.js'), 'utf8');
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
const STU = { access_token: 'tokS', user: { id: '11111111-1111-1111-1111-111111111111', email: 'stu@x.com' } };
const ADM = { access_token: 'tokA', user: { id: '22222222-2222-2222-2222-222222222222', email: 'boss@vertex.com' } };
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ', m); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let access = { STU: false };
  await p.route('**/*', async rt => {
    const u = new URL(rt.request().url());
    if (/mathjax/.test(u.href)) return rt.fulfill({ contentType: 'application/javascript', body: MJ });
    if (/supabase-js/.test(u.href)) return rt.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.host !== 'tangent.test') return rt.fulfill({ status: 204, body: '' });
    if (u.pathname === '/api/config') return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ supabaseUrl: 'https://sb.test', supabaseAnonKey: 'anon' }) });
    if (u.pathname === '/api/leave') return rt.fulfill({ contentType: 'application/json', body: '{"ok":true}' });
    if (u.pathname === '/api/enter') {
      const tok = (rt.request().headers().authorization || '').replace('Bearer ', ''), who = tok === 'tokA' ? ADM : STU;
      const isAdmin = tok === 'tokA', okk = isAdmin || access.STU;
      return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: okk, isAdmin, user: { id: who.user.id, email: who.user.email, name: isAdmin ? 'Boss' : 'Stu Dent' }, sub: okk && !isAdmin ? { status: 'ACTIVE', canCancel: true, chargedThrough: '2027-01-08' } : null, plan: okk ? null : { price: { amount: 1999, currency: 'AUD' }, cadence: 'MONTHLY', trialDays: 0 } }) });
    }
    if (u.pathname === '/api/students') {
      const tok = (rt.request().headers().authorization || '').replace('Bearer ', '');
      if (tok !== 'tokA') return rt.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"Teachers only"}' });
      const today = new Date().toISOString().slice(0, 10);
      return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ students: [
        { id: STU.user.id, name: 'Stu Dent', email: 'stu@x.com', joined: '2026-12-01T00:00:00Z', school: 'James Ruse Agricultural High School', suburb: 'Carlingford', access: 'paid', active: new Date().toISOString(), level: 'ext1y12', days: [today], conf: { 'induction': 3 }, q: { 'q1': [3, Date.now()], 'q2': [1, Date.now()] }, exams: [{ got: 40, max: 70, at: Date.now() - 864e5, name: 'Full exam' }] },
        { id: '33333333-3333-3333-3333-333333333333', name: 'Ann Other', email: 'ann@y.com', joined: '2026-12-05T00:00:00Z', school: '', access: 'free', active: null, level: '', days: [], conf: {}, q: {}, exams: [] }
      ] }) });
    }
    if (u.pathname === '/api/checkout') return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: 'https://tangent.test/?paid=1' }) });
    const file = u.pathname === '/' ? 'index.html' : u.pathname === '/app' ? 'app.html' : u.pathname.slice(1);
    if (fs.existsSync(path.join(PUB, file))) return rt.fulfill({ path: path.join(PUB, file) });
    return rt.fulfill({ status: 404, body: 'nf' });
  });
  const shot = async n => { await p.waitForTimeout(700); return p.screenshot({ path: path.join(__dirname, n + '.png') }); };
  await p.addInitScript(s => { window.__mockUser = s; }, STU);

  // 1. Signed out: Google button
  await p.goto('https://tangent.test/'); await p.waitForSelector('#g'); await shot('1-signin');
  ok(await p.isVisible('text=Continue With Google'), 'sign-in page shows Google button');
  // 2. Sign in, no subscription yet: plan shown
  await p.click('#g'); await p.waitForSelector('#buy'); await shot('2-subscribe');
  ok((await p.textContent('.price')).includes('$19.99'), 'price from Square plan shown');
  // 3. Pay: checkout returns to /?paid=1, access now active, app opens
  access.STU = true; await p.click('#buy');
  await p.waitForURL('**/app', { timeout: 30000 }); await p.waitForSelector('#nav button', { timeout: 20000 });
  ok(await p.evaluate(() => !!window.TANGENT_HOST && !window.TANGENT_HOST.isAdmin), 'app opens as student');
  ok(!(await p.isVisible('#asTeacher')), 'teacher toggle hidden for students');
  ok(await p.isVisible('.acct-btn'), 'account button in header');
  // 4. Do a question, progress is saved to the account
  await p.waitForSelector('.lvp'); ok(true, 'course picker shown first'); await p.click('[data-act="setlevel"][data-id="ext1y12"]');
  ok((await p.$$('.dc-q')).length === 3, 'daily challenge has three questions');
  ok((await p.textContent('.wl-hero h1')).includes('Stu'), 'home page greets the student by name'); ok(await p.isVisible('.wl-streak'), 'streak shown on home page');
  await p.click('#nav [data-act="home"]');
  await p.click('[data-act="ytopicgo"][data-id="induction"]'); await p.click('[data-act="ytype"]'); await p.click('[data-act="yopen"]');
  const qid = await p.evaluate(() => S.yq);
  await p.click('[data-act="yself"]'); await p.click('[data-act="ymark"][data-k="2"]');
  await p.waitForTimeout(2200);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('mock-db')).progress[0]);
  ok(saved && saved.user_id === STU.user.id && JSON.parse(saved.data['tangent-proto-v1']).y12.q[qid].mark === 2, 'progress saved to account');
  // 5. Send working to the teacher
  ok(await p.isVisible('#upfiles') || !!(await p.$('#upfiles')), 'send panel available');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await p.setInputFiles('#upfiles', { name: 'work.png', mimeType: 'image/png', buffer: png });
  await p.waitForSelector('[data-act="upsend"]'); await p.click('[data-act="upsend"]');
  await p.waitForSelector('.subcard', { timeout: 15000 }); await p.waitForTimeout(800); await shot('3-sent');
  const subs = await p.evaluate(() => JSON.parse(localStorage.getItem('mock-db')).docs.find(d => d.coll === 'subs'));
  ok(subs && subs.owner === STU.user.id && Object.keys(subs.data.items).length === 1, 'submission stored under the student');
  ok(await p.evaluate(() => !!document.querySelector('.subcard img[src^="data:"]')), 'uploaded page shown through a signed link');
  // 6. New device: only the account remains; progress comes back
  await p.evaluate(() => { const db = localStorage.getItem('mock-db'), se = localStorage.getItem('mock-session'); localStorage.clear(); localStorage.setItem('mock-db', db); localStorage.setItem('mock-session', se); });
  await p.goto('https://tangent.test/'); await p.waitForURL('**/app'); await p.waitForSelector('#nav button');
  ok(await p.evaluate(q => markOf(q) === 2, qid), 'progress restored on a new device');
  await p.click('#nav [data-act="home"]'); await p.waitForSelector('[data-act="yfb"]', { timeout: 15000 }); await p.click('[data-act="yfb"]'); await p.waitForSelector('.subcard', { timeout: 15000 }); await shot('3b-feedback');
  ok(await p.evaluate(q => S.view === 'yfb' && S.yq === q && !document.querySelector('.qprog') && !!document.querySelector('#fb-stem'), qid), 'sent question opens on its own with its submission');
  await p.click('[data-act="fbback"]'); ok(await p.evaluate(() => S.view === 'home'), 'back returns to the topic list');
  // 7. Account page
  await p.goto('https://tangent.test/?account'); await p.waitForSelector('#out'); await shot('4-account');
  ok((await p.textContent('.kv')).includes('Active'), 'account page shows subscription');
  ok(await p.isVisible('#cancel'), 'cancel button offered');
  // 8. Sign out clears this browser
  await p.click('#out'); await p.waitForSelector('#g');
  ok(await p.evaluate(() => !Object.keys(localStorage).some(k => /^tangent/.test(k) && k !== 'tangent-config')), 'sign-out clears saved data in the browser');
  // 9. Teacher signs in: sees toggle and the submission in the inbox
  await p.addInitScript(s => { window.__mockUser = s; window.__mockAdmin = true; }, ADM);
  await p.goto('https://tangent.test/'); await p.click('#g'); await p.waitForURL('**/app'); await p.waitForSelector('#nav button');
  ok(await p.isVisible('#asTeacher'), 'teacher toggle visible for admins');
  await p.click('#asTeacher'); await p.waitForTimeout(300); await p.click('[data-act="inbox"]'); await p.waitForTimeout(1500); await shot('5-inbox');
  ok((await p.textContent('#app')).toLowerCase().includes('induction') || (await p.$$('.subcard')).length > 0, 'teacher inbox lists the submission');
  // 9b. Teacher sees the real students
  await p.click('[data-act="students"]'); await p.waitForSelector('.st-row[data-id]'); await shot('6-students');
  ok((await p.$$('.st-row[data-id]')).length === 2, 'students list shows signed-up students');
  ok((await p.textContent('.st-table')).includes('stu@x.com') && (await p.textContent('.st-table')).includes('James Ruse'), 'email and school shown as typed');
  await p.click('.st-row[data-id="' + STU.user.id + '"]'); await p.waitForSelector('.pg-stats'); await shot('7-student');
  ok((await p.textContent('#app')).includes('Stu Dent') && (await p.textContent('#app')).includes('Practice Exams'), 'student page shows progress and exams');
  // 10. Teacher can download PDFs (owner)
  ok(await p.evaluate(async () => (await window.claude.use('user').then(u => u.isOwner()))), 'teacher counts as owner for downloads');
  console.log(errs.length ? 'PAGE ERRORS: ' + errs.join(' | ') : 'page errors: none');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
