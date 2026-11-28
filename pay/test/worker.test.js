// Tests for the Worker entry (index.js), the PayPal client (paypal.js) and the AI wrapper (ai.js).
// No node_modules are needed: the two npm packages they import are replaced by small stubs below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

class APIError extends Error { constructor(status, message, error) { super(message); this.status = status; this.error = error; } }
class AuthenticationError extends APIError {}
class RateLimitError extends APIError {}
class BadRequestError extends APIError {}
class APIConnectionError extends APIError {}
globalThis.__anthropicStub = { create: async () => ({ content: [], stop_reason: 'end_turn' }), errors: { APIError, AuthenticationError, RateLimitError, BadRequestError, APIConnectionError } };
const STUBS = {
  '@anthropic-ai/sdk': `const s = globalThis.__anthropicStub;
    export default class Anthropic { constructor() { this.messages = { create: (b) => s.create(b) }; this.beta = { messages: { create: (b) => s.create(b) } }; } }
    Object.assign(Anthropic, s.errors);`,
  'qrcode-generator': `export default () => ({ addData() {}, make() {}, createSvgTag: () => '<svg></svg>' });`,
};
registerHooks({
  resolve: (spec, ctx, next) => (STUBS[spec] ? { url: 'stub:' + spec, shortCircuit: true } : next(spec, ctx)),
  load: (url, ctx, next) => (url.startsWith('stub:') ? { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true } : next(url, ctx)),
});
const { default: worker } = await import('../src/index.js');
const { paypal } = await import('../src/paypal.js');
const { claude } = await import('../src/ai.js');

/** Just enough of D1 for the one-row practice table. */
function fakeDB() {
  const rows = new Map();
  return {
    prepare: (sql) => ({
      bind: (...a) => ({
        first: async () => rows.get(a[0]) || null,
        run: async () => {
          if (sql.startsWith('INSERT')) { if (rows.has(a[0])) return { meta: { changes: 0 } }; rows.set(a[0], { version: 1, doc: a[1] }); return { meta: { changes: 1 } }; }
          const r = rows.get(a[2]); if (!r || r.version !== a[3]) return { meta: { changes: 0 } };
          rows.set(a[2], { version: r.version + 1, doc: a[0] }); return { meta: { changes: 1 } };
        },
      }),
      run: async () => ({ meta: { changes: 0 } }),
    }),
  };
}
const demoEnv = (extra = {}) => ({ DB: fakeDB(), PAYPAL_MODE: 'mock', CLINIC_MODE: 'demo', ASSETS: { fetch: async () => new Response('<p>page</p>', { headers: { 'content-type': 'text/html' } }) }, ...extra });
const post = (path, body, headers = {}) => new Request('https://pay.example' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('worker: a JSON body of null or an array is refused cleanly, not a 500', async () => {
  const env = demoEnv();
  for (const b of ['null', '[]', '42']) {
    const res = await worker.fetch(post('/api/public/claim', b), env);
    assert.equal(res.status, 404, b);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  }
  const res = await worker.fetch(post('/api/public/checkin/start', { a: { x: 1 }, t: 'x'.repeat(24) }), env);
  assert.equal(res.status, 404); // a non-string id is not a valid link
});

test('worker: the staff passcode is required and checked', async () => {
  const env = demoEnv({ CLINIC_MODE: 'clinic', ADMIN_PASSCODE: 'correct horse battery staple' });
  assert.equal((await worker.fetch(new Request('https://pay.example/api/pay/state'), env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://pay.example/api/pay/state', { headers: { 'x-passcode': 'correct horse battery stapl' } }), env)).status, 401);
  const ok = await worker.fetch(new Request('https://pay.example/api/pay/state', { headers: { 'x-passcode': 'correct horse battery staple' } }), env);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).clinic, true);
});

test('worker: family pages get their own security headers', async () => {
  const res = await worker.fetch(new Request('https://pay.example/paid'), demoEnv());
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
});

test('webhook: unsigned events are refused without calling PayPal; signed ones are checked on the exact bytes PayPal sent', async () => {
  const realFetch = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), body: init.body });
    if (String(url).endsWith('/v1/oauth2/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
    if (String(url).endsWith('/verify-webhook-signature')) return new Response(JSON.stringify({ verification_status: 'FAILURE' }));
    return new Response('{}');
  };
  try {
    const env = demoEnv({ PAYPAL_MODE: 'sandbox', PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_WEBHOOK_ID: 'WH-1' });
    // Escaped slashes and spacing would change if the event were parsed and re-serialised before the check.
    const raw = '{"event_type":"INVOICING.INVOICE.PAID", "resource":{"invoice":{"id":"INV2-X","href":"https:\\/\\/x"}}}';
    let res = await worker.fetch(post('/api/paypal/webhook', raw), env);
    assert.equal(res.status, 401);
    assert.equal(seen.length, 0); // no PayPal headers: not even a sign-in
    const h = { 'paypal-auth-algo': 'SHA256withRSA', 'paypal-cert-url': 'https://api.paypal.com/cert', 'paypal-transmission-id': 't1', 'paypal-transmission-sig': 'sig', 'paypal-transmission-time': '2026-11-28T00:00:00Z' };
    res = await worker.fetch(post('/api/paypal/webhook', raw, h), env);
    assert.equal(res.status, 401);
    const check = seen.find((x) => x.url.endsWith('/verify-webhook-signature'));
    assert.ok(check.body.endsWith('"webhook_event":' + raw + '}'));
    assert.equal(JSON.parse(check.body).webhook_id, 'WH-1');
  } finally { globalThis.fetch = realFetch; }
});

test('paypal: an invoice paid in another currency is not counted as pounds', async () => {
  const realFetch = globalThis.fetch;
  let amount = { currency_code: 'USD', value: '50.00' };
  globalThis.fetch = async (url) => String(url).endsWith('/oauth2/token') ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 })) : new Response(JSON.stringify({ status: 'PAID', payments: { paid_amount: amount } }));
  try {
    const pp = paypal({ PAYPAL_MODE: 'sandbox', PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 's', CURRENCY: 'GBP' }, {});
    assert.equal((await pp.get('INV2-1')).paid_pence, 0);
    amount = { currency_code: 'GBP', value: '50.10' };
    assert.equal((await pp.get('INV2-1')).paid_pence, 5010);
  } finally { globalThis.fetch = realFetch; }
});

test('ai: errors are explained in plain words, and a cut-off reply is never used', async () => {
  const ai = claude({ ANTHROPIC_API_KEY: 'k' });
  globalThis.__anthropicStub.create = async () => { throw new AuthenticationError(401, 'bad key'); };
  await assert.rejects(ai.rewriteReminder({ text: 'Hi', style: 'warmer' }), /the AI key was not accepted/);
  globalThis.__anthropicStub.create = async () => { throw new APIConnectionError(undefined, 'timed out'); };
  await assert.rejects(ai.assistant({ system: 's', request: 'r', tools: [], run: async () => ({}) }), /could not be reached/);
  globalThis.__anthropicStub.create = async () => ({ content: [{ type: 'text', text: 'Hi Emma, a gentle rem' }], stop_reason: 'max_tokens' });
  await assert.rejects(ai.rewriteReminder({ text: 'Hi', style: 'warmer' }), /cut off/);
  globalThis.__anthropicStub.create = async (b) => { assert.equal(b.model, 'claude-haiku-5-5'); return { content: [{ type: 'text', text: 'Hi Emma, a gentle reminder.' }], stop_reason: 'end_turn' }; };
  assert.equal(await ai.rewriteReminder({ text: 'Hi', style: 'warmer' }), 'Hi Emma, a gentle reminder.');
});
