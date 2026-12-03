// TJS ↔ TJS Pay: what TJS sends (billing facts only), what comes back, and the real TJS Pay Worker behind the clinic server.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../js/logic.js');
const { createServer } = require('../server/server.js');

function clinic() {
  return {
    settings: { region: 'IN', messaging: { clinicName: 'Bright Steps Clinic' } },
    departments: [{ id: 'dep_slt', name: 'Speech therapy', code: 'SLT', discipline: 'slp' }, { id: 'dep_aud', name: 'Audiology', code: 'AUD', discipline: 'audiology' }],
    services: [{ id: 'svc_slt_0', deptId: 'dep_slt', name: 'Therapy session', minutes: 45, price: 1200 }, { id: 'svc_aud_0', deptId: 'dep_aud', name: 'Hearing test', minutes: 30, price: 800, active: false }],
    patients: [{ id: 'p1', name: 'Ava Thompson', caseCode: 'SLT-26-001', guardian: 'Ms. Thompson', contact: 'Ms. T <thompson.family@example.com>, 98450 12345', diagnosis: 'Secret', notes: 'Secret note' },
      { id: 'p2', name: 'Leo King', caseCode: 'SLT-26-002', contact: '98450 00000' }],
    appointments: [
      { id: 'a1', patientId: 'p1', date: '2026-11-20', time: '09:00', status: 'attended', payment: { serviceId: 'svc_slt_0', service: 'Therapy session', amount: 1200, status: 'due' } },
      { id: 'a2', patientId: 'p2', date: '2026-11-21', time: '09:00', status: 'attended', payment: { serviceId: 'svc_slt_0', amount: 1200, status: 'paid', method: 'Cash' } },
      { id: 'a3', patientId: 'p2', date: '2026-12-21', time: '09:00', status: 'scheduled', payment: { amount: 1200, status: 'due' } },
      { id: 'a4', patientId: 'p2', date: '2026-11-22', time: '09:00', status: 'attended', payment: { amount: 1200, status: 'paid', tjsPay: { state: 'to_invoice' } } },
      { id: 'a5', patientId: 'p2', busy: true, date: '2026-11-22', time: '10:00' }
    ]
  };
}

test('what TJS sends: due sessions that happened, with billing facts only; sessions paid at the desk are withdrawn', () => {
  const s = clinic(), b = L.paySyncPayload(s);
  assert.deepStrictEqual(b.clinic, { name: 'Bright Steps Clinic', currency: 'INR' });
  assert.deepStrictEqual(b.sessions.map((x) => [x.tjs_id, x.bill]), [['a1', true], ['a4', false]]);
  assert.deepStrictEqual(b.sessions[0], { tjs_id: 'a1', patient_tjs_id: 'p1', dept_id: 'dep_slt', service_id: 'svc_slt_0', service: 'Therapy session', price: 1200, date: '2026-11-20', where: 'in person', bill: true });
  assert.deepStrictEqual(b.patients, [{ tjs_id: 'p1', case_code: 'SLT-26-001', name: 'Ava Thompson', guardian: 'Ms. Thompson', email: 'thompson.family@example.com' }]);
  assert.ok(!JSON.stringify(b).includes('Secret'), 'no clinical details');
  assert.deepStrictEqual(b.services.map((x) => x.id), ['svc_slt_0'], 'inactive services stay out');
});

test('what comes back: the status is shown, and a session paid in TJS Pay is paid in TJS too', () => {
  const s = clinic();
  let changed = L.applyPayResult(s, { sessions: { a1: { state: 'invoiced', invoice: '20 Nov' } } }, '2026-11-23T10:00:00Z');
  assert.deepStrictEqual(changed.map((a) => a.id), ['a1']);
  assert.strictEqual(s.appointments[0].payment.tjsPay.state, 'invoiced');
  assert.strictEqual(L.applyPayResult(s, { sessions: { a1: { state: 'invoiced', invoice: '20 Nov' } } }, '2026-11-24T10:00:00Z').length, 0, 'just checking again is not a change');
  changed = L.applyPayResult(s, { sessions: { a1: { state: 'paid', invoice: '20 Nov', paid_at: '2026-11-25' } } });
  const p = s.appointments[0].payment;
  assert.strictEqual(p.status, 'paid'); assert.strictEqual(p.method, 'TJS Pay'); assert.strictEqual(p.paidVia, 'tjs-pay');
  // Paid there: nothing more to send for it, and it is not withdrawn.
  assert.ok(!L.paySyncPayload(s).sessions.some((x) => x.tjs_id === 'a1'));
});

test('end to end: the clinic server sends due sessions to the real TJS Pay Worker and shows what it says', async (t) => {
  let worker;
  try { worker = (await import('../pay/src/index.js')).default; } catch (e) { t.skip('TJS Pay’s packages are not installed: run npm ci in pay/'); return; }
  const rows = new Map();
  const DB = { prepare(sql) { let a = []; const st = { bind(...x) { a = x; return st; }, async first() { const r = rows.get(a[0]); return r ? { version: r.version, doc: r.doc } : null; },
    async run() { if (/^CREATE/.test(sql)) return { meta: { changes: 0 } }; if (/^INSERT/.test(sql)) { if (rows.has(a[0])) return { meta: { changes: 0 } }; rows.set(a[0], { version: 1, doc: a[1] }); return { meta: { changes: 1 } }; }
      const r = rows.get(a[2]); if (!r || r.version !== a[3]) return { meta: { changes: 0 } }; rows.set(a[2], { version: a[3] + 1, doc: a[0] }); return { meta: { changes: 1 } }; } }; return st; } };
  const env = { DB, CLINIC_MODE: 'clinic', PAYPAL_MODE: 'mock', CURRENCY: 'INR', ADMIN_PASSCODE: 'pc', TJS_KEY: 'shared-key-123' };
  const payFetch = (url, init) => worker.fetch(new Request(url, init), env);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-pay-'));
  delete process.env.THERAPY_DATA_PASSPHRASE;
  const server = createServer({ data: dir, demo: true, payUrl: 'https://pay.example', payKey: 'shared-key-123', payFetch });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: Object.assign({ cookie }, body !== undefined ? { 'content-type': 'application/json' } : {}), body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.deepStrictEqual((await call('GET', 'api/info')).body.tjsPay, { connected: true, url: 'https://pay.example' });
    await call('POST', 'api/login', { login: 'sam@clinic.example', password: 'demo1234' });
    assert.strictEqual((await call('POST', 'api/tjs-pay/sync', {})).status, 403, 'a therapist does not do billing');
    cookie = '';
    await call('POST', 'api/login', { login: 'rina@clinic.example', password: 'demo1234' });
    const r = await call('POST', 'api/tjs-pay/sync', {});
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.added.sessions > 0, 'the demo has sessions marked due');
    assert.strictEqual(r.body.changed, r.body.added.sessions);
    const st = (await call('GET', 'api/state')).body.state;
    const due = st.appointments.filter((a) => a.payment && a.payment.status === 'due' && a.status === 'attended');
    assert.ok(due.every((a) => a.payment.tjsPay && a.payment.tjsPay.state === 'to_invoice'));
    // In TJS Pay: the billing office invoices one and the family pays; TJS shows it as paid.
    const pay = (u, b) => worker.fetch(new Request('https://pay.example/api/pay/' + u, { method: b ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-passcode': 'pc' }, body: b ? JSON.stringify(b) : undefined }), env).then((x) => x.json());
    const ps = await pay('state');
    assert.strictEqual(ps.settings.currency, 'INR');
    const target = due[0], pp = ps.patients.find((p) => p.tjs_id === target.patientId);
    assert.ok(pp && !JSON.stringify(ps).includes('diagnosis'));
    const draft = (await pay('invoices/draft', { patient_id: pp.id })).draft;
    await pay(`invoices/${draft}/send`, {});
    const ps2 = await pay('state');
    const inv = ps2.invoices.find((i) => i.id === draft);
    await pay('claims/record', { patient_id: pp.id, pence: inv.total_pence, method: 'bank' });
    const again = await call('POST', 'api/tjs-pay/sync', {});
    assert.strictEqual(again.body.added.sessions, 0, 'nothing sent twice');
    const st2 = (await call('GET', 'api/state')).body.state;
    const paid = st2.appointments.filter((a) => a.payment && a.payment.paidVia === 'tjs-pay');
    assert.ok(paid.length >= 1);
    assert.ok(paid.every((a) => a.payment.status === 'paid' && a.payment.tjsPay.state === 'paid'));
    // The key is the server's: it never reaches a browser.
    assert.ok(!JSON.stringify(st2).includes('shared-key-123'));
  } finally { server.closeAllConnections(); server.close(); }
});

test('TJS Pay inside TJS: /pay/ on the clinic server, with each person’s part decided by the server', async (t) => {
  let worker;
  try { worker = (await import('../pay/src/index.js')).default; } catch (e) { t.skip('TJS Pay’s packages are not installed: run npm ci in pay/'); return; }
  const rows = new Map();
  const DB = { prepare(sql) { let a = []; const st = { bind(...x) { a = x; return st; }, async first() { const r = rows.get(a[0]); return r ? { version: r.version, doc: r.doc } : null; },
    async run() { if (/^CREATE/.test(sql)) return { meta: { changes: 0 } }; if (/^INSERT/.test(sql)) { if (rows.has(a[0])) return { meta: { changes: 0 } }; rows.set(a[0], { version: 1, doc: a[1] }); return { meta: { changes: 1 } }; }
      const r = rows.get(a[2]); if (!r || r.version !== a[3]) return { meta: { changes: 0 } }; rows.set(a[2], { version: a[3] + 1, doc: a[0] }); return { meta: { changes: 1 } }; } }; return st; } };
  const PUB = path.join(__dirname, '..', 'pay', 'public');
  const env = { DB, CLINIC_MODE: 'clinic', PAYPAL_MODE: 'mock', CURRENCY: 'INR', ADMIN_PASSCODE: 'pc', TJS_KEY: 'shared-key-123',
    ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; try { return new Response(fs.readFileSync(path.join(PUB, p === '/' ? 'index.html' : p)), { headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" } }); } catch (e) { return new Response('nf', { status: 404 }); } } } };
  const seen = [];
  const payFetch = (url, init) => { seen.push(init.headers || {}); return worker.fetch(new Request(url, init), env); };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-payin-'));
  delete process.env.THERAPY_DATA_PASSPHRASE;
  const server = createServer({ data: dir, demo: true, payUrl: 'https://pay.example', payKey: 'shared-key-123', payFetch });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const as = async (login) => {
    const res = await fetch(base + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login, password: 'demo1234' }) });
    const cookie = res.headers.get('set-cookie').split(';')[0];
    return (method, url, body) => fetch(base + url, { method, redirect: 'manual', headers: Object.assign({ cookie }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
  };
  try {
    assert.strictEqual((await fetch(base + 'pay/api/pay/state', { redirect: 'manual' })).status, 302, 'signed in only');
    const desk = await as('rina@clinic.example');
    const page = await desk('GET', 'pay/');
    assert.strictEqual(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'self'/, 'TJS may show it inside its own page');
    assert.strictEqual((await desk('GET', 'pay/api/pay/state')).status, 200);
    assert.strictEqual(seen.pop()['X-TJS-As'], 'billing', 'the front desk bills; the Administrator does finance');
    // A browser cannot claim another role: the server sets it.
    await fetch(base + 'pay/api/pay/state', { headers: { cookie: (await (await fetch(base + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'priya@clinic.example', password: 'demo1234' }) })).headers.get('set-cookie')).split(';')[0], 'x-tjs-as': 'billing' } });
    assert.strictEqual(seen.pop()['X-TJS-As'], 'approve', 'the director oversees and approves');
    const mgr = await as('geeta@clinic.example');
    await mgr('GET', 'pay/api/pay/state');
    assert.strictEqual(seen.pop()['X-TJS-As'], 'finance', 'the Administrator does finance');
    const head = await as('anjali@clinic.example');
    await head('GET', 'pay/api/pay/state');
    assert.strictEqual(seen.pop()['X-TJS-As'], 'dep_aud', 'a department head sees their own department');
    const ther = await as('sam@clinic.example');
    assert.strictEqual((await ther('GET', 'pay/api/pay/state')).status, 403, 'clinicians have no billing');
    assert.strictEqual((await desk('POST', 'pay/api/tjs/sync', {})).status, 404, 'only the billing screens go through /pay/');
  } finally { server.closeAllConnections(); server.close(); }
});
