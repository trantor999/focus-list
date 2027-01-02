// Drives the app on two pretend devices against a mock GitHub. Run: node tests/sync.js (needs Playwright)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), types = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/manifest+json' };
const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] == '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': types[f.split('.').pop()] || 'text/plain' }); r.end(b); }); });
(async () => {
  await new Promise(r => server.listen(0, r)); const url = 'http://localhost:' + server.address().port + '/';
  const gh = { file: null, n: 0, puts: 0, priv: true, clash: 0 }, sha = () => 's' + gh.n, body = () => JSON.parse(gh.file);
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'etag' };
  async function api(route) {
    const q = route.request(), u = new URL(q.url()), key = (q.headers().authorization || '').slice(7), send = (status, j) => route.fulfill({ status, headers: { ...H, etag: '"' + sha() + '"' }, contentType: 'application/json', body: j ? JSON.stringify(j) : '' });
    if (q.method() == 'OPTIONS') return send(204);
    if (!['github_pat_good', 'github_pat_read', 'github_pat_none', 'github_pat_wrong', 'github_pat_them', 'ghp_old'].includes(key)) return send(401, {});
    if (u.pathname == '/user') return send(200, { login: key == 'github_pat_them' ? 'them' : 'me' });
    if (u.pathname == '/user/repos') return send(200, key == 'github_pat_wrong' ? [{ name: 'other' }] : []);
    if (/none|wrong|them|old/.test(key)) return send(404, {});
    if (u.pathname == '/repos/me/data') return send(200, { private: gh.priv });
    if (u.pathname != '/repos/me/data/contents/data.json') return send(404, {});
    if (q.method() == 'GET') return gh.file == null ? send(404, {}) : q.headers()['if-none-match'] == '"' + sha() + '"' ? send(304) : send(200, { sha: sha(), size: gh.file.length, content: Buffer.from(gh.file).toString('base64') });
    if (key == 'github_pat_read') return send(403, {});
    const j = q.postDataJSON(); if (gh.clash-- > 0) return send(409, {}); if ((j.sha || null) != (gh.file == null ? null : sha())) return send(409, {});
    gh.file = Buffer.from(j.content, 'base64').toString(); gh.n++; gh.puts++; return send(200, { content: { sha: sha() } });
  }
  const b = await chromium.launch(), errs = [];
  async function device() { const c = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => /Content Security/.test(m.text()) && errs.push(m.text())); await c.route('https://api.github.com/**', api); await p.goto(url); return { c, p }; }
  const join = async (d, repo, key) => { await d.p.fill('#s-repo', repo); await d.p.fill('#s-key', key); await d.p.click('#s-go'); await d.p.waitForFunction(() => !document.querySelector('#s-go').disabled); return (await d.p.isVisible('#s-err')) ? d.p.locator('#s-err').innerText() : ''; };
  const settle = d => d.p.evaluate(async () => { for (let i = 0; i < 40; i++) { await FocusStore.sync(); if (!FocusStore.unsaved()) return; await new Promise(r => setTimeout(r, 200)); } throw Error('did not settle: ' + JSON.stringify(FocusStore.state())); });
  const list = d => d.p.$$eval('#list .ttl', x => x.map(e => e.firstChild.data).sort());
  const add = async (d, t) => { await d.p.click('#plus'); await d.p.fill('#k-text', t); await d.p.press('#k-text', 'Enter'); };
  const ok = m => console.log('ok  ' + m);

  const A = await device(), B = await device();
  if (process.env.SHOTS) await A.p.screenshot({ path: process.env.SHOTS + '/w0.png', fullPage: true });
  assert.match(await join(A, 'nonsense', 'github_pat_good'), /owner\/name/); assert.match(await join(A, 'me/data', 'bad'), /no longer accepts/); assert.match(await join(A, 'me/other', 'github_pat_good'), /can’t open/);
  assert.match(await join(A, 'me/data', 'ghp_old'), /different kind of key/); assert.match(await join(A, 'me/data', 'github_pat_none'), /No private repository/); assert.match(await join(A, 'me/data', 'github_pat_wrong'), /given other instead/); assert.match(await join(A, 'me/data', 'github_pat_them'), /account them/); ok('explains why a key was refused');
  gh.priv = false; assert.match(await join(A, 'me/data', 'github_pat_good'), /public/); gh.priv = true; ok('refuses bad keys, wrong and public repositories');
  assert.equal(await join(A, 'https://github.com/me/data/', 'github_pat_good'), ''); assert(await A.p.isVisible('#radar')); ok('connects to an empty repository');
  await add(A, 'Meet Zoë ☕ #Acme #bd'); await add(A, 'Milk #personal'); await settle(A); assert.equal(Object.keys(body().tasks).length, 2); assert(gh.puts <= 3); ok('saves, with accents, in few commits');
  await join(B, 'me/data', 'github_pat_good'); assert.deepEqual(await list(B), ['Meet Zoë ☕', 'Milk']); ok('second device sees the list');
  await A.c.setOffline(true); await A.c.unroute('https://api.github.com/**'); await add(A, 'Offline A #personal'); await A.p.click('[aria-label="Finish Milk"]');
  await add(B, 'From B #personal'); await B.p.click('#list >> text=Zoë'); await B.p.fill('#e-notes', 'bring slides'); await B.p.click('#tf >> text=Save'); await settle(B);
  await A.p.waitForFunction(() => /No connection/.test(document.querySelector('#sync').textContent)); await A.p.evaluate(() => localStorage.length); ok('keeps working without signal');
  await A.c.setOffline(false); await A.c.route('https://api.github.com/**', api); await A.p.reload(); assert((await list(A)).includes('Offline A')); await settle(A); await settle(B);
  assert.deepEqual(await list(A), ['From B', 'Meet Zoë ☕', 'Offline A']); assert.deepEqual(await list(B), await list(A)); assert.equal(Object.values(body().tasks).find(t => /Zoë/.test(t.title)).notes, 'bring slides'); ok('both devices’ changes survive');
  await B.p.click('#list >> text=From B'); await B.p.click('#e-del'); await settle(B); await settle(A); assert(!(await list(A)).includes('From B')); await B.p.click('#toast >> text=Undo'); await settle(B); await settle(A); assert((await list(A)).includes('From B')); ok('delete and undo travel');
  gh.clash = 2; await add(A, 'After clash #personal'); await settle(A); assert(Object.values(body().tasks).some(t => t.title == 'After clash')); ok('retries when GitHub reports a clash');
  await Promise.all([add(A, 'Race A #personal'), add(B, 'Race B #personal')]); await Promise.all([settle(A), settle(B)]); await settle(A); await settle(B); assert.deepEqual(await list(A), await list(B)); assert((await list(A)).includes('Race A') && (await list(A)).includes('Race B')); ok('simultaneous saves both kept');
  const puts = gh.puts; await settle(A); await settle(B); await settle(A); assert.equal(gh.puts, puts); ok('no commits when nothing changed');
  const good = gh.file; gh.file = '{broken'; gh.n++; await add(A, 'Safe #personal'); await A.p.waitForFunction(() => /isn’t in a form/.test(document.querySelector('#sync').textContent)); assert.equal(gh.file, '{broken'); gh.file = good; gh.n++; await settle(A); assert(Object.values(body().tasks).some(t => t.title == 'Safe')); ok('never overwrites a damaged file');
  await A.p.evaluate(() => localStorage.setItem('focus-list:key', 'expired')); await A.p.reload(); await A.p.waitForFunction(() => /no longer accepts/.test(document.querySelector('#status').textContent)); assert((await list(A)).length > 3);
  await add(A, 'While expired #personal'); await A.p.click('#sync-b'); if (process.env.SHOTS) await A.p.screenshot({ path: process.env.SHOTS + '/w1.png' }); await A.p.click('#y-key'); assert.match(await join(A, 'me/data', 'github_pat_read'), /can read your list but not save/); assert.equal(await join(A, 'me/data', 'github_pat_good'), ''); await settle(A); assert(Object.values(body().tasks).some(t => t.title == 'While expired')); assert(!(await A.p.isVisible('#status'))); ok('expired key: nothing lost, new key resumes');
  await B.p.click('#sync-b'); await B.p.click('#y-off'); await B.p.click('#y-off'); await B.p.waitForSelector('#setup:not([hidden])'); assert.equal(await B.p.evaluate(() => Object.keys(localStorage).filter(k => /list:(key|data)/.test(k)).length), 0); assert(gh.file.includes('Milk')); ok('removing a device leaves GitHub alone');
  assert.deepEqual(errs, []); ok('no page or security-policy errors');
  await b.close(); server.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
