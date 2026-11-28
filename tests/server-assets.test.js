// The files that publish and serve the app: the service worker's cache, the local `npm start` server, and the single-file build.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

/* ---------- sw.js in a small fake worker ---------- */

function worker(network) {
  const store = new Map(), handlers = {};
  const cache = { put: (req, res) => { store.set(req.url, res); return Promise.resolve(); }, addAll: () => Promise.resolve() };
  const caches = {
    open: () => Promise.resolve(cache), keys: () => Promise.resolve([]), delete: () => Promise.resolve(true),
    match: (req) => { const u = typeof req === 'string' ? new URL(req, 'https://tjs.example/').href : req.url.split('?')[0]; return Promise.resolve(store.get(u)); }
  };
  const self = { location: new URL('https://tjs.example/'), registration: { scope: 'https://tjs.example/' }, addEventListener: (t, fn) => { handlers[t] = fn; } };
  const ctx = vm.createContext({ self, caches, fetch: network, URL, Response, Promise, indexedDB: {} });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx, { filename: 'sw.js' });
  async function get(url, opts) {
    let out = null; const waits = [];
    const req = Object.assign({ url: new URL(url, 'https://tjs.example/').href, method: 'GET', mode: 'cors', headers: new Headers() }, opts || {});
    handlers.fetch({ request: req, respondWith: (p) => { out = p; }, waitUntil: (p) => waits.push(p) });
    const res = out ? await out : null;
    await Promise.all(waits);
    return res;
  }
  return { get, store };
}
const fake = (status, extra) => Object.assign({ status, type: 'basic', headers: new Headers(), clone() { return this; } }, extra || {});

test('service worker: caches only complete, successful copies of the app\'s own files', async () => {
  const replies = { '/js/app.js': fake(200), '/missing.js': fake(404), '/video.mp4': fake(206), '/redirect': fake(200, { type: 'opaqueredirect' }) };
  const w = worker((req) => Promise.resolve(replies[new URL(req.url).pathname]));
  for (const p of Object.keys(replies)) await w.get(p);
  assert.deepStrictEqual([...w.store.keys()], ['https://tjs.example/js/app.js']);
  assert.strictEqual(await w.get('/api/state'), null, 'clinic data is never handled');
  assert.strictEqual(await w.get('/video.mp4', { headers: new Headers({ range: 'bytes=0-' }) }), null, 'range requests go straight to the network');
});

test('service worker offline: the cached file, the app for a page, and an error (not the app\'s HTML) for a missing file', async () => {
  const w = worker(() => Promise.reject(new TypeError('offline')));
  const app = fake(200), js = fake(200);
  w.store.set('https://tjs.example/', app);
  w.store.set('https://tjs.example/js/app.js', js);
  assert.strictEqual(await w.get('/js/app.js?v=2'), js);
  assert.strictEqual(await w.get('/some/page', { mode: 'navigate' }), app);
  const miss = await w.get('/js/nothing.js');
  assert.strictEqual(miss.type, 'error');
});

/* ---------- scripts/serve.js ---------- */

test('npm start server: app files only, no reflected text, nosniff', async () => {
  const { server } = require('../scripts/serve.js');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    const page = await fetch(base);
    assert.strictEqual(page.status, 200);
    assert.strictEqual(page.headers.get('x-content-type-options'), 'nosniff');
    const miss = await fetch(base + 'nothing-%3Cscript%3Ealert(1)%3C%2Fscript%3E.html');
    assert.strictEqual(miss.status, 404);
    assert.strictEqual(await miss.text(), 'Not found');
    assert.strictEqual((await fetch(base + '.git/config')).status, 404);
    assert.strictEqual((await fetch(base + '%2e%2e/%2e%2e/etc/passwd')).status, 404);
    assert.strictEqual((await fetch(base + 'index.html', { method: 'POST' })).status, 405);
    assert.match((await fetch(base + 'LICENSE')).headers.get('content-type'), /text\/plain/);
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});

/* ---------- scripts/build-single.js ---------- */

test('single-file build: code and styles are copied exactly, and inline code cannot end its <script> early', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tjs-build-'));
  fs.mkdirSync(path.join(dir, 'scripts')); fs.mkdirSync(path.join(dir, 'css')); fs.mkdirSync(path.join(dir, 'js')); fs.mkdirSync(path.join(dir, 'icons'));
  fs.copyFileSync(path.join(ROOT, 'scripts/build-single.js'), path.join(dir, 'scripts/build-single.js'));
  fs.writeFileSync(path.join(dir, 'icons/icon.svg'), '<svg/>');
  fs.writeFileSync(path.join(dir, 'css/styles.css'), "a::after { content: \"$& $' $1\"; }");
  fs.writeFileSync(path.join(dir, 'js/one.js'), "var s = '</script><b>x</b>';");
  fs.writeFileSync(path.join(dir, 'js/two.js'), 'var t = "$&";');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>\n<html>\n<head>\n  <link rel="icon" href="icons/icon.svg">\n  <link rel="stylesheet" href="css/styles.css">\n</head>\n<body class="x">\n  <main>hi</main>\n  <script src="js/one.js"></script>\n  <script src="js/two.js"></script>\n</body>\n</html>\n');
  execFileSync(process.execPath, [path.join(dir, 'scripts/build-single.js')], { stdio: 'pipe' });
  const out = fs.readFileSync(path.join(dir, 'tjs.html'), 'utf8');
  assert.ok(out.includes("content: \"$& $' $1\""), 'CSS copied as written');
  assert.ok(out.includes('var t = "$&";'));
  assert.ok(out.includes("var s = '<\\/script><b>x</b>';"));
  assert.strictEqual(out.match(/<script/g).length, 1);
  assert.ok(!out.includes('src="js/'));
  const frag = path.join(dir, 'frag.html');
  execFileSync(process.execPath, [path.join(dir, 'scripts/build-single.js'), '--fragment', frag], { stdio: 'pipe' });
  assert.match(fs.readFileSync(frag, 'utf8'), /<main>hi<\/main>/);
  assert.notStrictEqual(spawnSync(process.execPath, [path.join(dir, 'scripts/build-single.js'), '--fragment']).status, 0, 'a missing output name is an error');
});
