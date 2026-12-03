import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

// A stand-in for Cloudflare D1: one table, the three statements the Worker uses.
function fakeD1() {
  const rows = new Map();
  return {
    prepare(sql) {
      let args = [];
      const st = {
        bind(...a) { args = a; return st; },
        async first() { const r = rows.get(args[0]); return r ? { version: r.version, doc: r.doc } : null; },
        async run() {
          if (/^CREATE/.test(sql)) return { meta: { changes: 0 } };
          if (/^INSERT/.test(sql)) { if (rows.has(args[0])) return { meta: { changes: 0 } }; rows.set(args[0], { version: 1, doc: args[1] }); return { meta: { changes: 1 } }; }
          const [doc, , id, version] = args, r = rows.get(id);
          if (!r || r.version !== version) return { meta: { changes: 0 } };
          rows.set(id, { version: version + 1, doc }); return { meta: { changes: 1 } };
        },
      };
      return st;
    },
  };
}
const call = (env, path, body, headers = {}) => worker.fetch(new Request('https://pay.example' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env);
const session = { tjs_id: 'a_x', patient_tjs_id: 'p_ava', dept_id: 'dep_slt', service_id: 'svc_slt_0', price: 1200, date: '2026-11-20', bill: true };
const sync = { clinic: { name: 'Bright Steps Clinic', currency: 'INR' }, patients: [{ tjs_id: 'p_ava', name: 'Ava Thompson', guardian: 'Ms. Thompson', email: 'a@example.com' }], sessions: [session] };

test('worker: the public demo is the TJS demo clinic in rupees with PayPal simulated, and takes sessions from TJS', async () => {
  const env = { DB: fakeD1(), CLINIC_MODE: 'demo', PAYPAL_MODE: 'sandbox', CURRENCY: 'GBP' };
  const pre = await worker.fetch(new Request('https://pay.example/api/tjs/sync', { method: 'OPTIONS' }), env);
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  const st = await (await call(env, '/api/pay/state')).json();
  assert.equal(st.settings.practice, 'Bright Steps Clinic'); assert.equal(st.settings.currency, 'INR'); assert.equal(st.mode, 'mock');
  assert.ok(st.patients.some((p) => p.tjs_id === 'p_noah'));
  const r = await call(env, '/api/tjs/sync', sync);
  assert.equal(r.status, 200); assert.equal(r.headers.get('access-control-allow-origin'), '*');
  const j = await r.json();
  assert.equal(j.sessions.a_x.state, 'to_invoice'); assert.equal(j.currency, 'INR');
});

test('worker: a clinic copy needs the shared TJS key', async () => {
  const env = { DB: fakeD1(), CLINIC_MODE: 'clinic', PAYPAL_MODE: 'mock', CURRENCY: 'INR', ADMIN_PASSCODE: 'pass' };
  assert.equal((await call(env, '/api/tjs/sync', sync)).status, 403);
  env.TJS_KEY = 'a-long-shared-key';
  const bad = await call(env, '/api/tjs/sync', sync, { 'x-tjs-key': 'wrong' });
  assert.equal(bad.status, 401); assert.equal(bad.headers.get('access-control-allow-origin'), '*');
  const ok = await call(env, '/api/tjs/sync', sync, { 'x-tjs-key': 'a-long-shared-key' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).added.sessions, 1);
  // The billing screen still needs the passcode.
  assert.equal((await call(env, '/api/pay/state')).status, 401);
  assert.equal((await (await call(env, '/api/pay/state', undefined, { 'x-passcode': 'pass' })).json()).patients[0].tjs_id, 'p_ava');
});

test('worker: a message for the person is a 400, not a server error', async () => {
  const env = { DB: fakeD1(), CLINIC_MODE: 'demo', PAYPAL_MODE: 'mock' };
  const r = await call(env, '/api/pay/requests', { dept_id: 'dep_ot' });
  assert.equal(r.status, 400); assert.match((await r.json()).error, /how much/);
});

test('worker: inside TJS each person does only their own part', async () => {
  const env = { DB: fakeD1(), CLINIC_MODE: 'clinic', PAYPAL_MODE: 'mock', CURRENCY: 'INR', ADMIN_PASSCODE: 'pc', TJS_KEY: 'k-123' };
  const as = (who) => ({ 'x-tjs-key': 'k-123', 'x-tjs-as': who });
  // TJS sends a session first so there is a patient.
  await call(env, '/api/tjs/sync', sync, { 'x-tjs-key': 'k-123' });
  assert.equal((await call(env, '/api/pay/state', undefined, { 'x-tjs-key': 'k-123' })).status, 403, 'TJS must say who it is');
  assert.equal((await call(env, '/api/pay/state', undefined, { 'x-tjs-key': 'wrong', 'x-tjs-as': 'billing' })).status, 401, 'a wrong key falls back to the passcode');
  const st = await (await call(env, '/api/pay/state', undefined, as('billing'))).json();
  const pid = st.patients[0].id;
  // Billing office: invoices yes, budgets no.
  assert.equal((await call(env, '/api/pay/invoices/draft', { patient_id: pid }, as('billing'))).status, 200);
  assert.equal((await call(env, '/api/pay/departments/settings', { departments: [] }, as('billing'))).status, 400);
  // The director: sees everything, changes nothing but approvals.
  assert.equal((await call(env, '/api/pay/state', undefined, as('approve'))).status, 200);
  assert.equal((await call(env, '/api/pay/departments', {}, as('approve'))).status, 200);
  const o = await call(env, '/api/pay/reminders', {}, as('approve'));
  assert.equal(o.status, 400); assert.match((await o.json()).error, /director/);
  assert.equal((await call(env, '/api/pay/departments/settings', { departments: [{ id: 'dep_slt', budget: '1' }] }, as('approve'))).status, 400);
  // Older TJS: a director who oversees still sees and changes nothing.
  assert.equal((await call(env, '/api/pay/reminders', {}, as('oversee'))).status, 400);
  // The Administrator (finance): sets budgets, which wait for the director; billing no.
  assert.equal((await call(env, '/api/pay/departments/settings', { departments: [{ id: 'dep_slt', budget: '50000', name: 'Renamed' }] }, as('finance'))).status, 200);
  assert.equal((await call(env, '/api/pay/reminders', {}, as('finance'))).status, 400);
  let deps = await (await call(env, '/api/pay/departments', {}, as('finance'))).json();
  let slt = deps.departments.find((d) => d.id === 'dep_slt');
  assert.equal(slt.proposed, 5000000); assert.notEqual(slt.budget, 5000000, 'not yet approved');
  assert.match((await (await call(env, '/api/pay/departments/approve', {}, as('finance'))).json()).error, /director approves/);
  assert.equal((await call(env, '/api/pay/departments/approve', { ids: ['dep_slt'] }, as('approve'))).status, 200);
  // A department: its own budget and requests, no patients' bills.
  const dst = await (await call(env, '/api/pay/state', undefined, as('dep_slt'))).json();
  assert.equal(dst.patients.length, 0); assert.equal(dst.invoices.length, 0);
  const asked = await (await call(env, '/api/pay/requests', { dept_id: 'dep_slt', amount: '500', purpose: 'Test forms', pay_to: 'supplier', payee_name: 'Forms Ltd', payee_email: 'sales@forms.example' }, as('dep_slt'))).json();
  assert.equal((await call(env, '/api/pay/requests', { dept_id: 'dep_aud', amount: '500', purpose: 'Not ours' }, as('dep_slt'))).status, 400);
  const rq = asked.budgets.requests.find((r) => r.purpose === 'Test forms');
  // Money requests: the Administrator cannot approve or pay before the director approves; the director cannot pay.
  assert.match((await (await call(env, `/api/pay/requests/${rq.id}/approve`, {}, as('finance'))).json()).error, /director approves/);
  assert.match((await (await call(env, `/api/pay/requests/${rq.id}/pay`, {}, as('finance'))).json()).error, /not approved this request yet/);
  assert.equal((await call(env, `/api/pay/requests/${rq.id}/approve`, { and_pay: true }, as('approve'))).status, 400);
  const ok = await (await call(env, `/api/pay/requests/${rq.id}/approve`, {}, as('approve'))).json();
  assert.equal(ok.budgets.requests.find((r) => r.id === rq.id).status, 'approved');
  assert.equal((await call(env, `/api/pay/requests/${rq.id}/pay`, {}, as('approve'))).status, 400);
  const paid = await (await call(env, `/api/pay/requests/${rq.id}/pay`, {}, as('finance'))).json();
  assert.equal(paid.budgets.requests.find((r) => r.id === rq.id).status, 'sending');
  // Departments are managed in TJS: a budget can be set here, the name cannot.
  deps = await (await call(env, '/api/pay/departments', {}, as('finance'))).json();
  slt = deps.departments.find((d) => d.id === 'dep_slt');
  assert.equal(slt.budget, 5000000); assert.equal(slt.proposed, null); assert.notEqual(slt.name, 'Renamed');
});

test('worker: a director who also runs administration approves and pays in one step', async () => {
  const env = { DB: fakeD1(), CLINIC_MODE: 'clinic', PAYPAL_MODE: 'mock', CURRENCY: 'INR', ADMIN_PASSCODE: 'pc', TJS_KEY: 'k-123' };
  const as = (who) => ({ 'x-tjs-key': 'k-123', 'x-tjs-as': who });
  await call(env, '/api/tjs/sync', sync, { 'x-tjs-key': 'k-123' });
  assert.equal((await call(env, '/api/pay/departments/settings', { departments: [{ id: 'dep_slt', budget: '40000', payout_email: 'slt@clinic.example' }] }, as('finance+approve'))).status, 200);
  const deps = await (await call(env, '/api/pay/departments', {}, as('finance+approve'))).json();
  assert.equal(deps.departments.find((d) => d.id === 'dep_slt').budget, 4000000, 'their own budget needs no second approval');
  const asked = await (await call(env, '/api/pay/requests', { dept_id: 'dep_slt', amount: '300', purpose: 'Flash cards' }, as('dep_slt'))).json();
  const rq = asked.budgets.requests.find((r) => r.purpose === 'Flash cards');
  const done = await (await call(env, `/api/pay/requests/${rq.id}/approve`, { and_pay: true }, as('finance+approve'))).json();
  assert.equal(done.budgets.requests.find((r) => r.id === rq.id).status, 'sending');
});
