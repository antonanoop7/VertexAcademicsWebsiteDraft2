// Email sign-in, account creation and the school question, in Chromium with Supabase and /api mocked.
// Run: node test/email.test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', 'public');
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
const STU = { access_token: 'tokS', user: { id: '11111111-1111-1111-1111-111111111111', email: 'stu@x.com' } };
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ', m); };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let school = null;
  await p.route('**/*', async rt => {
    const u = new URL(rt.request().url());
    if (/supabase-js/.test(u.href)) return rt.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.host !== 'tangent.test') return rt.fulfill({ status: 204, body: '' });
    if (u.pathname === '/api/config') return rt.fulfill({ contentType: 'application/json', body: '{"supabaseUrl":"https://sb.test","supabaseAnonKey":"anon"}' });
    if (u.pathname === '/api/enter') {
      school = await p.evaluate(() => (JSON.parse(localStorage.getItem('mock-db') || '{"profiles":[]}').profiles[0] || {}).school).catch(() => null);
      return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, isAdmin: false, user: { id: STU.user.id, email: STU.user.email, name: 'Stu' }, askSchool: !school }) });
    }
    if (u.pathname === '/app') return rt.fulfill({ contentType: 'text/html', body: '<p id="app">app</p>' });
    const file = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    if (fs.existsSync(path.join(PUB, file))) return rt.fulfill({ path: path.join(PUB, file) });
    return rt.fulfill({ status: 404, body: 'nf' });
  });
  await p.addInitScript(s => { window.__mockUser = s; }, STU);
  await p.goto('https://tangent.test/'); await p.waitForSelector('#ef');
  await p.waitForTimeout(500); await p.screenshot({ path: path.join(__dirname, 'e1-signin.png') });
  ok(await p.isVisible('#em') && await p.isVisible('#pw'), 'email and password fields shown');
  await p.click('#mode'); ok(await p.isVisible('#nm') && (await p.textContent('#es')) === 'Create Account', 'create account mode adds name');
  await p.fill('#nm', 'Stu'); await p.fill('#em', 'stu@x.com'); await p.fill('#pw', 'short'); await p.click('#es');
  ok((await p.textContent('#ee')).includes('8 characters'), 'short password rejected');
  await p.fill('#pw', 'longenough1'); await p.click('#es'); await p.waitForSelector('#en:not([hidden])');
  ok((await p.textContent('#en')).includes('Check your email'), 'sign-up asks to confirm email');
  await p.click('#forgot'); ok((await p.textContent('#es')) === 'Send Reset Link' && !(await p.isVisible('#pw')), 'forgot password mode');
  await p.click('#es'); await p.waitForSelector('#en:not([hidden])'); ok((await p.textContent('#en')).includes('reset link'), 'reset link sent');
  await p.fill('#pw', 'wrong'); await p.click('#es'); await p.waitForSelector('#ee:not([hidden])');
  ok((await p.textContent('#ee')) === 'Wrong email or password.', 'wrong password message');
  await p.fill('#pw', 'rightpass1'); await p.click('#es');
  await p.waitForSelector('#si'); ok(await p.isVisible('text=Which School Do You Go To?'), 'new student asked for school');
  ok(await p.isDisabled('#ok'), 'continue disabled until a school is picked');
  await p.type('#si', 'james ruse'); await p.waitForSelector('#sl li[data-i]');
  await p.screenshot({ path: path.join(__dirname, 'e2-school.png') });
  ok((await p.textContent('#sl li[data-i="0"]')).includes('James Ruse Agricultural High School'), 'search finds school');
  await p.keyboard.press('Enter'); ok((await p.inputValue('#si')) === 'James Ruse Agricultural High School, Carlingford', 'enter picks highlighted school');
  await p.fill('#si', 'baulk hills'); await p.waitForSelector('#sl li[data-i]');
  ok((await p.textContent('#sl li[data-i="0"]')).includes('Baulkham Hills High School'), 'word search works');
  await p.click('#sl li[data-i="0"]'); await p.click('#ok'); await p.waitForSelector('#app');
  ok(school === 'Baulkham Hills High School', 'school saved to profile');
  ok(!errs.length, 'page errors: ' + (errs.join(' | ') || 'none'));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
