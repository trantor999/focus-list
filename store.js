/* Saves everything in one file, data.json, in a private GitHub repository.
   A copy is kept on the device, so the app opens and edits without signal and syncs later.
   Every record carries _t, the time it last changed; when two devices differ, the newer record wins. */
window.FocusStore = (() => {
  const K = 'focus-list:', FILE = 'data.json', LISTS = ['tasks', 'areas', 'events'], KEEP = 180 * 864e5;
  const ls = { get: k => { try { return localStorage.getItem(K + k); } catch { return null; } }, set: (k, v) => localStorage.setItem(K + k, v), del: k => { try { localStorage.removeItem(K + k); } catch {} } };
  const blank = () => ({ version: 1, tasks: {}, areas: {}, events: {}, deleted: {} });
  const isObj = x => !!x && typeof x == 'object' && !Array.isArray(x);
  function clean(d) {
    if (!isObj(d) || LISTS.some(l => d[l] !== undefined && !isObj(d[l]))) throw fail('bad_file', 'The saved file isn’t in a form this app can read, so nothing was changed.');
    return { ...blank(), ...d, deleted: isObj(d.deleted) ? d.deleted : {} };
  }
  function fail(code, message) { return Object.assign(new Error(message), { code }); }
  function merge(a, b) {
    const out = { ...blank(), version: 1 };
    for (const k of new Set([...Object.keys(a.deleted), ...Object.keys(b.deleted)])) out.deleted[k] = Math.max(a.deleted[k] || 0, b.deleted[k] || 0);
    for (const l of LISTS) for (const id of new Set([...Object.keys(a[l]), ...Object.keys(b[l])].sort())) {
      const x = a[l][id], y = b[l][id], dt = (y?._t || 0) - (x?._t || 0), win = !x ? y : !y ? x : dt > 0 || !dt && text(y) > text(x) ? y : x, k = l + '/' + id;
      if ((out.deleted[k] || 0) >= (win._t || 0) && out.deleted[k]) continue;
      out[l][id] = win; delete out.deleted[k];
    }
    for (const k in out.deleted) if (out.deleted[k] < Date.now() - KEEP) delete out.deleted[k];
    return out;
  }
  const sorted = x => isObj(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorted(x[k])])) : x;
  const text = d => JSON.stringify(sorted(d), null, 1), same = (a, b) => text(a) == text(b);

  let data = blank(), remote = { sha: null, etag: null }, dirty = ls.get('dirty') == '1', edits = 0, state = { kind: 'idle', at: +ls.get('at') || 0 };
  const listeners = {}, watchers = new Set();
  function readLocal() { try { const s = ls.get('data'); return s ? clean(JSON.parse(s)) : blank(); } catch { return blank(); } }
  data = readLocal();
  function keep() { data = merge(readLocal(), data); ls.set('data', JSON.stringify(data)); }
  function setState(kind, message) { state = { ...state, kind, message }; if (kind == 'saved') { state.at = Date.now(); try { ls.set('at', state.at); } catch {} } watchers.forEach(f => f(state)); }
  const snap = l => ({ docs: Object.entries(data[l]).map(([id, { _t, ...v }]) => ({ id, exists: true, data: () => Object.freeze({ ...v }) })), metadata: { fromCache: false } });
  const tell = () => LISTS.forEach(l => (listeners[l] || []).forEach(f => f(snap(l))));

  /* GitHub */
  const b64 = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(o); };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
  async function call(repo, key, path, opt = {}) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
    try {
      return await fetch('https://api.github.com/repos/' + repo + path, { ...opt, cache: 'no-store', signal: stop.signal, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + key, 'X-GitHub-Api-Version': '2022-11-28', ...opt.headers } });
    } catch { throw fail('offline', 'No connection. Changes are kept on this device and will sync later.'); }
    finally { clearTimeout(t); }
  }
  function refuse(res, saving) {
    if (res.status == 401) return fail('auth', 'GitHub no longer accepts this key. It may have expired.');
    if (res.status == 429 || res.status == 403 && res.headers.get('x-ratelimit-remaining') == '0') return fail('busy', 'GitHub asked the app to slow down. It will try again soon.');
    if (res.status == 403 || res.status == 404) return fail('auth', saving ? 'This key can read your list but not save to it. Give it “Contents: Read and write”.' : 'This key can’t open your data repository.');
    return fail('busy', 'GitHub had a problem (' + res.status + '). It will try again soon.');
  }
  async function pull(repo, key, etag) {
    const res = await call(repo, key, '/contents/' + FILE, etag ? { headers: { 'If-None-Match': etag } } : {});
    if (res.status == 304) return { unchanged: true };
    if (res.status == 404) { const r = await call(repo, key, ''); if (!r.ok) throw refuse(r); return { sha: null, etag: null, data: blank(), empty: true }; }
    if (!res.ok) throw refuse(res);
    const j = await res.json(); let body = j.content;
    if (!body && j.size) { const r = await call(repo, key, '/git/blobs/' + j.sha); if (!r.ok) throw refuse(r); body = (await r.json()).content; }
    let d; try { d = JSON.parse(unb64(body)); } catch { d = null; }
    return { sha: j.sha, etag: res.headers.get('etag'), data: clean(d) };
  }
  /* GitHub answers "not found" for anything a key may not see, so ask what the key can see */
  async function why(repo, key, status) {
    const ask = async p => { try { const r = await fetch('https://api.github.com' + p, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + key } }); return r.ok ? await r.json() : null; } catch { return null; } };
    const start = 'This key can’t open ' + repo + '. ', owner = repo.split('/')[0];
    if (!key.startsWith('github_pat_')) return start + 'It looks like a different kind of key: the one you need starts with github_pat_. Your phone may have filled in an older saved key, so clear the box and paste the new one.';
    const [me, list] = await Promise.all([ask('/user'), ask('/user/repos?visibility=private&per_page=100')]);
    if (me?.login && me.login.toLowerCase() != owner.toLowerCase()) return start + 'It belongs to the GitHub account ' + me.login + ', not ' + owner + '.';
    if (list?.length) return start + 'It was given ' + list.slice(0, 3).map(r => r.name).join(', ') + ' instead. Edit the key and tick ' + repo.split('/')[1] + '.';
    return start + (list ? 'No private repository is ticked for this key. If you did tick one, this is probably an older key: make a new one and paste that.' : 'GitHub wouldn’t say what it was given (code ' + status + '). Make a new key and paste that.');
  }
  let running = null, again = false, timer;
  function sync() { if (running) { again = true; return running; } return running = run().finally(() => { running = null; if (again) { again = false; sync(); } }); }
  async function run() {
    const key = ls.get('key'), repo = ls.get('repo'); if (!key || !repo) return;
    if (dirty) setState('saving');
    try {
      for (let i = 0; i < 6; i++) {
        const got = await pull(repo, key, dirty ? null : remote.etag);
        if (ls.get('key') != key) return;
        if (got.unchanged) break;
        const mark = edits, before = data; keep(); data = merge(data, got.data);
        ls.set('data', JSON.stringify(data)); remote = { sha: got.sha, etag: got.etag };
        if (!same(before, data)) tell();
        if (same(data, got.data) && !got.empty) { if (edits == mark) { dirty = false; ls.set('dirty', '0'); } break; }
        const res = await call(repo, key, '/contents/' + FILE, { method: 'PUT', body: JSON.stringify({ message: 'Update list', content: b64(text(data) + '\n'), ...(got.sha ? { sha: got.sha } : {}) }) });
        if (res.status == 409 || res.status == 422) { await new Promise(r => setTimeout(r, 300 + Math.random() * 700)); continue; }
        if (!res.ok) throw refuse(res, true);
        remote = { sha: (await res.json()).content.sha, etag: null };
        if (edits == mark) { dirty = false; ls.set('dirty', '0'); break; }
      }
      if (dirty) { setState('busy', 'Still saving. It will try again soon.'); soon(5000); } else { setState('saved'); if (collect) try { const fresh = await inbox(repo, key); if (fresh) collect.done?.(fresh); } catch {} }
    } catch (e) { setState(e.code || 'busy', e.code ? e.message : 'Something went wrong while syncing. It will try again soon.'); }
  }
  /* Siri leaves each spoken thought as a file in inbox/. It joins the tasks or events first, and the file goes only once GitHub has the list.
     Its id comes from the file's name and contents (a name can come round again if the shortcut leaves out the time) and its _t from when it was said, so two devices collecting it make one task and later edits win. */
  let collect = null;
  async function inbox(repo, key) {
    const res = await call(repo, key, '/contents/inbox'); if (!res.ok) return;
    const files = (await res.json()).filter?.(f => f.type == 'file' && !/^(readme|\.)/i.test(f.name)).slice(0, 30) || [], fresh = [];
    for (const f of files) {
      const id = 'siri-' + f.name.replace(/[^\w-]/g, '_') + '-' + f.sha.slice(0, 10), known = () => ['tasks', 'events'].some(l => data[l][id] || data.deleted[l + '/' + id]);
      if (!known()) {
        const r = await call(repo, key, '/git/blobs/' + f.sha); if (!r.ok) continue;
        const heard = unb64((await r.json()).content).replace(/^\uFEFF/, '').trim(), got = heard && collect(heard, f.name);
        if (ls.get('key') != key) return;
        if (got && !known()) { data = merge(readLocal(), data); if (!known()) { const { list = 'tasks', ...rec } = got; data = { ...data, [list]: { ...data[list], [id]: { ...rec, _t: rec.created } } }; fresh.push(got); } }
        if (got) continue;
      }
      if (dirty || fresh.length) continue;
      await call(repo, key, '/contents/inbox/' + encodeURIComponent(f.name), { method: 'DELETE', body: JSON.stringify({ message: 'Collected from Siri', sha: f.sha }) });
    }
    if (!fresh.length) return;
    dirty = true; edits++; again = true; ls.set('data', JSON.stringify(data)); ls.set('dirty', '1'); tell(); return fresh;
  }
  function soon(ms = 1200) { clearTimeout(timer); timer = setTimeout(sync, ms); }
  function write(l, id, change) {
    const old = readLocal(), prev = merge(old, data)[l][id], k = l + '/' + id, t = Math.max(Date.now(), (prev?._t || 0) + 1, (data.deleted[k] || 0) + 1);
    const next = change(prev), was = data; data = merge(old, data); data = { ...data, [l]: { ...data[l] }, deleted: { ...data.deleted } };
    if (next) { data[l][id] = { ...next, _t: t }; delete data.deleted[k]; } else { delete data[l][id]; data.deleted[k] = t; }
    try { ls.set('data', JSON.stringify(data)); ls.set('dirty', '1'); } catch { data = was; throw fail('quota_exceeded', 'This device is out of space.'); }
    dirty = true; edits++; tell(); setState('saving'); soon();
  }
  const db = { collection: l => ({ path: l, doc: id => ({
      set: async v => write(l, id, () => ({ ...v })),
      update: async v => write(l, id, p => { if (!p) throw fail('invalid_argument', 'Not found'); return { ...p, ...v }; }),
      delete: async () => write(l, id, () => null) }),
    onSnapshot: f => { (listeners[l] ??= []).push(f); f(snap(l)); } }) };

  addEventListener('storage', e => { if (e.key == K + 'data' && e.newValue) { data = merge(data, readLocal()); tell(); } if (e.key == K + 'key' || e.key === null) location.reload(); });
  addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState == 'visible' || dirty) sync(); });
  setInterval(() => { if (document.visibilityState == 'visible') sync(); }, 30000);

  return {
    db, sync, connected: () => !!ls.get('key'), repo: () => ls.get('repo') || '', unsaved: () => dirty, state: () => state,
    watch: f => { watchers.add(f); f(state); },
    backup: () => text(data),
    spoken: (f, done) => { collect = f; collect.done = done; },
    siri: () => ({ address: 'https://api.github.com/repos/' + ls.get('repo') + '/contents/inbox/', auth: 'Bearer ' + ls.get('key') }),
    async connect(repo, key) {
      repo = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''); key = key.trim();
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw fail('input', 'Write the repository as owner/name.');
      if (!/^[\x21-\x7e]+$/.test(key)) throw fail('input', 'Paste the key from GitHub.');
      const r = await call(repo, key, ''); if (!r.ok) throw r.status == 404 || r.status == 403 ? fail('auth', await why(repo, key, r.status)) : refuse(r);
      if ((await r.json()).private !== true) throw fail('public', repo + ' is public, so anyone could read your list. Use a private repository.');
      await pull(repo, key);
      if (ls.get('repo') && ls.get('repo') != repo) { ls.del('data'); ls.del('dirty'); data = blank(); dirty = false; }
      ls.set('repo', repo); ls.set('key', key); remote = { sha: null, etag: null }; await sync();
      if (state.kind == 'auth') { const m = state.message; ls.del('key'); throw fail('auth', m); }
      try { navigator.storage?.persist?.(); } catch {}
    },
    disconnect() { ['key', 'data', 'dirty', 'at', 'repo'].forEach(ls.del); location.reload(); }
  };
})();
