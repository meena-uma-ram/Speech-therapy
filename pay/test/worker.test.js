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
