/* Tangent hosted build: connects the app to the student's account.
   Loaded before the app. It provides window.claude.use(...) with the same small API the app uses on claude.ai
   (db, assets, user, downloads), backed by Supabase, and keeps progress saved to the account. */
(function () {
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const cfg = read('tangent-config'), me = read('tangent-host');
  if (!cfg || !me || !window.supabase) { location.replace('/'); return; }
  window.TANGENT_HOST = { isAdmin: !!me.isAdmin, uid: me.uid, email: me.email, name: me.name };
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' } });
  window.TANGENT_SB = sb;
  const ready = sb.auth.getSession().then(({ data }) => {
    const s = data && data.session;
    if (!s || s.user.id !== me.uid) { location.replace('/'); throw new Error('signed out'); }
    return s;
  });

  // Re-check the account with the server on every open, so removed access or teacher status takes effect straight away.
  ready.then(s => fetch('/api/enter', { method: 'POST', headers: { Authorization: 'Bearer ' + s.access_token } }))
    .then(r => r.ok ? r.json() : null)
    .then(a => {
      if (!a) return;
      if (!a.ok) { location.replace('/'); return; }
      if (!!a.isAdmin !== !!me.isAdmin) { localStorage.setItem('tangent-host', JSON.stringify({ ...me, isAdmin: !!a.isAdmin })); location.reload(); }
    }).catch(() => {});

  /* ---------- Progress: every tangent-* key in this browser is saved to the account ---------- */
  const SKIP = new Set(['tangent-config', 'tangent-host']);
  const mine = k => /^tangent/.test(k) && !SKIP.has(k);
  let timer = null, dirty = false;
  function snapshot() { const d = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (mine(k)) d[k] = localStorage.getItem(k); } return d; }
  async function push() {
    timer = null; if (!dirty) return; dirty = false;
    try { await ready; const { error } = await sb.from('progress').upsert({ user_id: me.uid, data: snapshot(), updated_at: new Date().toISOString() }); if (error) throw error; }
    catch (e) { dirty = true; timer = setTimeout(push, 15000); }
  }
  const schedule = () => { dirty = true; clearTimeout(timer); timer = setTimeout(push, 1500); };
  const setItem = Storage.prototype.setItem, removeItem = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (k, v) { setItem.call(this, k, v); if (this === localStorage && mine(k)) schedule(); };
  Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (this === localStorage && mine(k)) schedule(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && dirty) { clearTimeout(timer); push(); } });
  window.TANGENT_FLUSH = () => { clearTimeout(timer); return push(); };

  /* ---------- db: documents 'subs/<uid>' and 'fb/<uid>' in the docs table ---------- */
  const listeners = new Set();
  const notify = () => listeners.forEach(l => l());
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const merge = (a, b) => { const o = { ...(a || {}) }; Object.keys(b).forEach(k => { o[k] = isObj(b[k]) && isObj(o[k]) ? merge(o[k], b[k]) : b[k]; }); return o; };
  const snap = (path, row) => ({ id: path.split('/')[1], exists: !!row, data: () => (row ? row.data : undefined) });
  const fail = e => { const err = new Error((e && e.message) || 'Request failed'); err.code = e && /permission|policy|denied/i.test(e.message || '') ? 'invalid_argument' : 'unavailable'; return err; };
  async function getRow(path) { await ready; const { data, error } = await sb.from('docs').select('path,data').eq('path', path).maybeSingle(); if (error) throw fail(error); return data; }
  async function putRow(path, data) {
    await ready; const [coll, owner] = path.split('/');
    const { error } = await sb.from('docs').upsert({ path, coll, owner, data, updated_at: new Date().toISOString() });
    if (error) throw fail(error); notify();
  }
  function watch(fn, onErr) {
    let live = true; const run = () => { if (live) fn().catch(e => { if (onErr) onErr(fail(e)); }); };
    listeners.add(run); run(); const iv = setInterval(run, 30000);
    return () => { live = false; listeners.delete(run); clearInterval(iv); };
  }
  const db = {
    doc(path) {
      return {
        get: async () => snap(path, await getRow(path)),
        set: async obj => putRow(path, obj),
        update: async obj => { const cur = await getRow(path); await putRow(path, merge(cur ? cur.data : {}, obj)); },
        onSnapshot: (cb, onErr) => watch(async () => cb(snap(path, await getRow(path))), onErr)
      };
    },
    collection(coll) {
      return {
        onSnapshot: (cb, onErr) => watch(async () => {
          await ready; const { data, error } = await sb.from('docs').select('path,data').eq('coll', coll); if (error) throw error;
          cb({ docs: (data || []).map(r => snap(r.path, r)) });
        }, onErr)
      };
    }
  };

  /* ---------- assets: photos and PDFs of working, in the private 'work' bucket ---------- */
  const urls = new Map(), pending = new Set();
  const assets = {
    async upload(blob) {
      await ready;
      const type = blob.type || 'application/octet-stream', ext = type === 'application/pdf' ? 'pdf' : (type.split('/')[1] || 'bin').replace('jpeg', 'jpg');
      const id = `${me.uid}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const { error } = await sb.storage.from('work').upload(id, blob, { contentType: type, upsert: false });
      if (error) throw fail(error);
      return { id, contentType: type, sizeBytes: blob.size };
    }
  };
  // Signed links to uploaded files; null until ready, then the app re-renders.
  window.tangentBlobUrl = id => {
    const hit = urls.get(id); if (hit && hit.exp > Date.now()) return hit.url;
    if (!pending.has(id)) {
      pending.add(id);
      ready.then(() => sb.storage.from('work').createSignedUrl(id, 3600)).then(({ data }) => {
        pending.delete(id); if (data && data.signedUrl) { urls.set(id, { url: data.signedUrl, exp: Date.now() + 3500e3 }); if (typeof softRender === 'function') softRender(); }
      }).catch(() => pending.delete(id));
    }
    return null;
  };

  /* ---------- user ---------- */
  const user = {
    id: async () => me.uid, canEdit: async () => !!me.isAdmin, isOwner: async () => !!me.isAdmin,
    async profiles(ids) {
      await ready; const { data } = await sb.from('profiles').select('id,name,email').in('id', ids);
      const out = {}; (data || []).forEach(p => { out[p.id] = { name: p.name || p.email || '' }; }); return out;
    }
  };

  /* ---------- downloads: an ordinary browser download ---------- */
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    }
  };

  const caps = { db, assets, user, downloads };
  window.claude = { use: name => Promise.resolve(caps[name] || null) };

  /* ---------- Account menu in the header ---------- */
  window.TANGENT_SIGNOUT = async () => {
    try { await window.TANGENT_FLUSH(); } catch (e) {}
    try { await sb.auth.signOut(); } catch (e) {}
    try { await fetch('/api/leave', { method: 'POST' }); } catch (e) {}
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (/^tangent/.test(k) && k !== 'tangent-config') removeItem.call(localStorage, k); }
    location.replace('/');
  };
  document.addEventListener('DOMContentLoaded', () => {
    if (!me.isAdmin) document.body.classList.add('host-student');
    const right = document.querySelector('.bar-right'); if (!right) return;
    const wrap = document.createElement('div'); wrap.className = 'acct';
    const initial = ((me.name || me.email || '?').trim()[0] || '?').toUpperCase();
    wrap.innerHTML = `<button class="acct-btn" aria-haspopup="true" aria-expanded="false" title="${(me.email || '').replace(/"/g, '&quot;')}"><span aria-hidden="true">${initial.replace(/[<>&]/g, '')}</span><span class="sr">Account</span></button>
      <div class="acct-menu" hidden><p class="acct-who"></p><a href="/?account">Account and Subscription</a><button type="button" class="acct-out">Sign Out</button></div>`;
    wrap.querySelector('.acct-who').textContent = me.email || '';
    right.appendChild(wrap);
    const btn = wrap.querySelector('.acct-btn'), menu = wrap.querySelector('.acct-menu');
    btn.addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
    document.addEventListener('click', e => { if (!wrap.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    wrap.querySelector('.acct-out').addEventListener('click', () => window.TANGENT_SIGNOUT());
  });
  const css = document.createElement('style');
  css.textContent = `
    body.host-student .bar-right .seg{display:none}
    .acct{position:relative}
    .acct-btn{width:36px; height:36px; border-radius:50%; border:1px solid rgba(255,255,255,.35); background:rgba(255,255,255,.12); color:#fff; font:600 15px var(--f-body, sans-serif); cursor:pointer; display:grid; place-items:center}
    .acct-btn:hover{background:rgba(255,255,255,.22)}
    .acct-menu{position:absolute; right:0; top:calc(100% + 8px); min-width:240px; background:#fff; color:#0D2347; border:1px solid #D3DCE7; border-radius:10px; box-shadow:0 10px 30px rgba(13,35,71,.18); padding:8px; z-index:60; display:grid; gap:2px}
    .acct-menu[hidden]{display:none}
    .acct-who{font-size:13px; color:#55647C; padding:6px 10px 8px; border-bottom:1px solid #E2E8F0; margin:0 0 4px; overflow:hidden; text-overflow:ellipsis}
    .acct-menu a,.acct-menu button{display:block; text-align:left; padding:9px 10px; border-radius:6px; font:500 14px var(--f-body, sans-serif); color:#0D2347; text-decoration:none; background:none; border:0; cursor:pointer}
    .acct-menu a:hover,.acct-menu button:hover{background:#F4F7FB}`;
  document.head.appendChild(css);
})();
