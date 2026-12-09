// A tiny in-browser stand-in for supabase-js, for testing. "Server" data lives in localStorage under mock-db.
(function () {
  const load = () => JSON.parse(localStorage.getItem('mock-db') || '{"progress":[],"docs":[],"profiles":[],"files":{}}');
  const store = d => localStorage.setItem('mock-db', JSON.stringify(d));
  const sess = () => JSON.parse(localStorage.getItem('mock-session') || 'null');
  const keyOf = { progress: 'user_id', docs: 'path', profiles: 'id' };
  function q(table) {
    const f = [];
    let single = false, upsertRow = null, patch = null;
    const run = async () => {
      const s = sess(); const d = load();
      if (patch) {
        if (!s) return { error: { message: 'not signed in' } };
        const id = (f.find(x => x[0] === 'id') || [])[2]; if (id !== s.user.id) return { error: { message: 'rls' } };
        const i = d[table].findIndex(r => r.id === id); if (i >= 0) Object.assign(d[table][i], patch); else d[table].push({ id, ...patch });
        store(d); window.__patched = patch; return { error: null };
      }
      if (upsertRow) {
        if (!s) return { error: { message: 'not signed in' } };
        if (table === 'docs' && upsertRow.coll === 'fb' && !window.__mockAdmin) return { error: { message: 'new row violates row-level security policy' } };
        if (table === 'docs' && upsertRow.coll === 'subs' && upsertRow.owner !== s.user.id) return { error: { message: 'row-level security policy' } };
        const k = keyOf[table], i = d[table].findIndex(r => r[k] === upsertRow[k]);
        if (i >= 0) d[table][i] = { ...d[table][i], ...upsertRow }; else d[table].push(upsertRow);
        store(d); return { error: null };
      }
      let rows = d[table].filter(r => f.every(([k, op, v]) => op === 'eq' ? r[k] === v : v.includes(r[k])));
      if (table === 'docs' && !window.__mockAdmin) rows = rows.filter(r => s && r.owner === s.user.id);
      if (table === 'progress') rows = rows.filter(r => s && r.user_id === s.user.id);
      return single ? { data: rows[0] || null, error: null } : { data: rows, error: null };
    };
    const b = {
      select() { return b; }, eq(k, v) { f.push([k, 'eq', v]); return b; }, in(k, v) { f.push([k, 'in', v]); return b; },
      maybeSingle() { single = true; return run(); }, upsert(row) { upsertRow = row; return run(); }, update(row) { patch = row; return b; },
      then(res, rej) { return run().then(res, rej); }
    };
    return b;
  }
  window.supabase = {
    createClient() {
      return {
        auth: {
          getSession: async () => ({ data: { session: sess() } }),
          signInWithOAuth: async () => { localStorage.setItem('mock-session', JSON.stringify(window.__mockUser)); location.href = '/'; return { error: null }; },
          onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
          signInWithPassword: async ({ email, password }) => {
            if (password !== 'rightpass1') return { error: { message: 'Invalid login credentials' } };
            localStorage.setItem('mock-session', JSON.stringify(window.__mockUser)); return { error: null };
          },
          signUp: async ({ email }) => ({ data: { user: { id: 'n', identities: [{}] }, session: null }, error: null }),
          resetPasswordForEmail: async () => ({ error: null }),
          updateUser: async () => ({ error: null }),
          signOut: async () => { localStorage.removeItem('mock-session'); return { error: null }; }
        },
        from: q,
        storage: {
          from: () => ({
            upload: async (path, blob) => { const d = load(); d.files[path] = blob.size; store(d); window.__uploads = (window.__uploads || 0) + 1; return { error: null }; },
            createSignedUrl: async (path) => ({ data: { signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' + '#' + encodeURIComponent(path) } })
          })
        }
      };
    }
  };
})();
