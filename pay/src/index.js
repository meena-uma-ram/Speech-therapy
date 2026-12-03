// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
// TJS Pay Worker: session-to-paid billing for independent therapy practices, with PayPal and AI.
import { makePractice, canDo, forRole } from './practice.js';
import { paypal } from './paypal.js';
import { claude } from './ai.js';
import qrcode from 'qrcode-generator';

const PRACTICE_ID = 'demo';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);

// ---------- loading and saving the practice ----------
// The table is created on first use, so a fresh copy deployed with the Deploy to Cloudflare button just works.
let tableReady = false;
async function ensureTable(env) {
  if (tableReady) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS practice (id TEXT PRIMARY KEY, version INTEGER NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
  tableReady = true;
}
// "demo": the public demo (the TJS demo clinic, open to all, PayPal simulated).
// Anything else (the default): a clinic's own copy (starts empty, needs ADMIN_PASSCODE, never loads demo data).
const isClinic = (env) => env.CLINIC_MODE !== 'demo';

async function load(env) {
  await ensureTable(env);
  const row = await env.DB.prepare('SELECT version, doc FROM practice WHERE id = ?').bind(PRACTICE_ID).first();
  return row ? { D: JSON.parse(row.doc), version: row.version } : { D: { patients: [] }, version: 0 };
}
async function save(env, D, version) {
  const doc = JSON.stringify(D), at = new Date().toISOString();
  if (version === 0) {
    const r = await env.DB.prepare('INSERT OR IGNORE INTO practice (id, version, doc, updated_at) VALUES (?, 1, ?, ?)').bind(PRACTICE_ID, doc, at).run();
    if (!r.meta.changes) throw new Error('Something else changed at the same moment. Please try again.');
    return;
  }
  const r = await env.DB.prepare('UPDATE practice SET doc = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').bind(doc, at, PRACTICE_ID, version).run();
  if (!r.meta.changes) throw new Error('Something else changed at the same moment. Please refresh and try again.');
}

// ---------- family links: signed, so nothing secret is stored ----------
async function sign(env, invoiceId) {
  const secret = env.LINK_SECRET || (env.PAYPAL_MODE === 'mock' ? 'local-mock-secret' : null);
  if (!secret) throw new Error('LINK_SECRET is not set.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(invoiceId)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, 24);
}
async function checkLink(env, id, token) {
  if (!id || !token || token.length !== 24) return false;
  const want = await sign(env, id);
  let diff = 0;
  for (let k = 0; k < want.length; k++) diff |= want.charCodeAt(k) ^ token.charCodeAt(k);
  return diff === 0;
}

// A cap on AI requests per day (UTC), so a public demo link can't run up the Anthropic bill.
// When it is reached, every AI job falls back to standard wording and rules.
function aiGuard(env, D) {
  const limit = parseInt(env.AI_DAILY_LIMIT || '150', 10);
  return () => {
    const day = new Date().toISOString().slice(0, 10);
    if (!D.ai_usage || D.ai_usage.day !== day) D.ai_usage = { day, requests: 0 };
    if (D.ai_usage.requests >= limit) throw new Error('daily AI limit reached');
    D.ai_usage.requests += 1;
  };
}

// The clinic's currency: what its data says, else CURRENCY for a clinic's copy. The demo is the TJS demo clinic, in rupees.
const currencyOf = (env, D) => (D.settings && D.settings.currency) || (isClinic(env) ? env.CURRENCY || 'GBP' : 'INR');
// Bump when the demo's made-up clinic changes, so the public demo reloads it.
const DEMO_VERSION = 2;

function practiceFor(env, D) {
  const origin = env.PUBLIC_URL || D.origin || '';
  return makePractice({
    currency: currencyOf(env, D),
    paypal: paypal(env, D),
    ai: claude(env, aiGuard(env, D)),
    aiLimit: parseInt(env.AI_DAILY_LIMIT || '150', 10),
    clinic: isClinic(env),
    linkFor: async (id) => `${origin}/paid#i=${id}&t=${await sign(env, id)}`,
    checkinLinkFor: async (id) => `${origin}/checkin#a=${id}&t=${await sign(env, id)}`,
  });
}
const modeOf = (env) => env.PAYPAL_MODE || 'sandbox';

/** Load, change, save. Saves only if something actually changed. */
async function withPractice(env, fn, origin) {
  const { D, version } = await load(env);
  if (origin && D.origin !== origin) D.origin = origin;
  const before = version ? JSON.stringify(D) : '';
  let P = practiceFor(env, D);
  if (!D.settings) { await P.seed(D, { empty: isClinic(env), name: env.PRACTICE_NAME }); if (!isClinic(env)) D.demo_version = DEMO_VERSION; }
  // The demo reloads its made-up clinic when it was saved by an older version; a clinic's data is only extended.
  else if (isClinic(env)) P.migrate(D);
  else if (D.demo_version !== DEMO_VERSION) { for (const k of Object.keys(D)) if (k !== 'origin') delete D[k]; P = practiceFor(env, D); await P.seed(D); D.demo_version = DEMO_VERSION; }
  P = practiceFor(env, D);
  const out = await fn(P, D);
  if (JSON.stringify(D) !== before) await save(env, D, version);
  return out;
}

// TJS calls from the browser (the single-device app) or from the clinic server. No cookies are used: the key is the credential.
const cors = (res) => { res.headers.set('Access-Control-Allow-Origin', '*'); res.headers.set('Access-Control-Allow-Headers', 'content-type, x-tjs-key'); res.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.headers.set('Access-Control-Max-Age', '86400'); return res; };
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let k = 0; k < a.length; k++) d |= a.charCodeAt(k) ^ b.charCodeAt(k); return d === 0; }

async function body(req) { try { return await req.json(); } catch { return {}; } }

async function handleApi(req, env, url) {
  const path = url.pathname, method = req.method;

  // PayPal tells us something happened to an invoice. We verify it, then ask PayPal directly.
  if (path === '/api/paypal/webhook' && method === 'POST') {
    let event;
    try { event = JSON.parse(await req.text()); } catch { return fail('Not JSON'); }
    if (modeOf(env) !== 'mock' && !(await paypal(env, {}).verifyWebhook(req.headers, event))) return fail('Signature check failed', 401);
    const ppId = event.resource?.invoice?.id || event.resource?.id;
    if (ppId && String(event.event_type || '').startsWith('INVOICING.INVOICE.')) await withPractice(env, (P, D) => P.syncAll(D, ppId));
    if (String(event.event_type || '').startsWith('PAYMENT.PAYOUTS')) await withPractice(env, (P, D) => P.refreshPayouts(D));
    return json({ ok: true });
  }

  // The family's page. No sign-in: the signed link is the key, and it shows only the period and amount.
  if (path === '/api/public/invoice' && method === 'GET') {
    const id = url.searchParams.get('i');
    if (!(await checkLink(env, id, url.searchParams.get('t')))) return fail('This link is not valid.', 404);
    const { D } = await load(env);
    const f = D.settings && practiceFor(env, D).family(D, id);
    if (!f) return fail('This link is not valid.', 404);
    // PayPal Checkout buttons: the client ID is public by design; the secret never leaves the Worker.
    if (!f.paid) f.checkout = modeOf(env) === 'mock' ? { mock: true } : env.PAYPAL_CLIENT_ID ? { client_id: env.PAYPAL_CLIENT_ID, currency: env.CURRENCY || 'GBP' } : null;
    return json(f);
  }
  // Check-in & pay: the family's signed check-in link. Only the visit, price choices and deposit are shown.
  if (path === '/api/public/checkin' && method === 'GET') {
    const id = url.searchParams.get('a');
    if (!(await checkLink(env, id, url.searchParams.get('t')))) return fail('This link is not valid.', 404);
    const { D } = await load(env);
    const v = D.settings && practiceFor(env, D).checkinView(D, id);
    if (!v) return fail('This link is not valid.', 404);
    v.paypal = modeOf(env) === 'mock' ? { mock: true } : env.PAYPAL_CLIENT_ID ? { client_id: env.PAYPAL_CLIENT_ID, currency: env.CURRENCY || 'GBP' } : null;
    return json(v);
  }
  if (path.startsWith('/api/public/checkin/') && method === 'POST') {
    const b = await body(req);
    if (!(await checkLink(env, b.a, b.t))) return fail('This link is not valid.', 404);
    const step = path.slice('/api/public/checkin/'.length);
    if (step === 'start') return json(await withPractice(env, (P, D) => P.checkinStart(D, b.a, { scale: b.scale })));
    if (step === 'hold' && typeof b.order_id === 'string') return json(await withPractice(env, (P, D) => P.checkinHold(D, b.a, b.order_id)));
    if (step === 'cancel') { await withPractice(env, (P, D) => P.cancelAppt(D, b.a, true)); return json({ ok: true }); }
    return fail('Not found', 404);
  }
  if (path === '/api/public/checkout/create' && method === 'POST') {
    const b = await body(req);
    if (!(await checkLink(env, b.i, b.t))) return fail('This link is not valid.', 404);
    return json(await withPractice(env, (P, D) => P.checkoutStart(D, b.i)));
  }
  if (path === '/api/public/checkout/capture' && method === 'POST') {
    const b = await body(req);
    if (!(await checkLink(env, b.i, b.t)) || typeof b.order_id !== 'string') return fail('This link is not valid.', 404);
    return json(await withPractice(env, (P, D) => P.checkoutFinish(D, b.i, b.order_id)));
  }
  if (path === '/api/public/claim' && method === 'POST') {
    const b = await body(req);
    if (!(await checkLink(env, b.i, b.t))) return fail('This link is not valid.', 404);
    await withPractice(env, (P, D) => P.familyClaim(D, b.i, b));
    return json({ ok: true });
  }

  // TJS sends sessions to bill and asks how they stand. Clinic copies need the shared TJS_KEY; the public demo is open.
  if (path === '/api/tjs/sync' && method === 'POST') {
    if (isClinic(env)) {
      if (!env.TJS_KEY) return cors(fail('Set a TJS_KEY secret in TJS Pay, and the same key in TJS, to connect them.', 403));
      if (!same(req.headers.get('x-tjs-key') || '', env.TJS_KEY)) return cors(fail('The TJS connection key is not right.', 401));
    }
    const b = await body(req);
    return cors(json(await withPractice(env, (P, D) => P.tjsSync(D, b), url.origin)));
  }

  // Everything else is the therapist's screen.
  if (!path.startsWith('/api/pay/')) return fail('Not found', 404);
  // From inside TJS: the clinic server vouches for the person with the shared TJS key and says what they may do ("as").
  // The public demo trusts what the TJS demo says. On its own, TJS Pay uses its passcode.
  const viaTjs = !!(env.TJS_KEY && same(req.headers.get('x-tjs-key') || '', env.TJS_KEY));
  const as = viaTjs || !isClinic(env) ? String(req.headers.get('x-tjs-as') || '').slice(0, 40) : '';
  if (viaTjs && !as) return fail('TJS did not say who this is.', 403);
  if (!viaTjs) {
    if (isClinic(env) && !env.ADMIN_PASSCODE) return fail('Set an ADMIN_PASSCODE secret before using TJS Pay with real patients (see “Use it in your clinic”).', 403);
    if (env.ADMIN_PASSCODE && req.headers.get('x-passcode') !== env.ADMIN_PASSCODE) return fail('Passcode needed', 401);
  }
  const route = path.slice('/api/pay/'.length);
  if (method === 'GET' && route !== 'state') return fail('Not found', 404);
  const b = method === 'POST' ? await body(req) : {};
  const out = forRole(as, await withPractice(env, (P, D) => {
    const why = canDo(as, route, b, D);
    if (why) throw new Error(why);
    return P.handle(D, route, b, modeOf(env), as);
  }, url.origin));
  if (out && out.checkin_url) { const q = qrcode(0, 'M'); q.addData(out.checkin_url); q.make(); out.qr_svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  return json(out);
}

// The public demo bills in rupees, which PayPal does not take inside India, so the demo simulates PayPal.
const effective = (env) => (isClinic(env) ? env : { ...env, PAYPAL_MODE: 'mock' });

export default {
  async fetch(req, env) {
    env = effective(env);
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/tjs/sync' && req.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));
      try { return await handleApi(req, env, url); }
      catch (e) {
        // A message for the person (a missing amount, an invoice already paid) is a 400; a fault in the code is a 500.
        const bug = e instanceof TypeError || e instanceof ReferenceError || e instanceof SyntaxError || e instanceof RangeError;
        if (bug) console.error(e);
        const r = fail(bug ? 'Something went wrong. Please try again.' : e.message || 'Something went wrong.', bug ? 500 : 400);
        return url.pathname === '/api/tjs/sync' ? cors(r) : r;
      }
    }
    const res = await env.ASSETS.fetch(req);
    // The family pages load PayPal's buttons, so it allows PayPal's domains. Every other page stays 'self' only.
    if (['/paid', '/paid.html', '/checkin', '/checkin.html'].includes(url.pathname)) {
      const out = new Response(res.body, res);
      out.headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self' https://*.paypal.com https://*.paypalobjects.com; connect-src 'self' https://*.paypal.com; frame-src https://*.paypal.com; img-src 'self' data: https://*.paypal.com https://*.paypalobjects.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      return out;
    }
    return res;
  },
  // Every hour: check PayPal for payments (so the webhook is optional). At 09:00 UTC: send reminders that are due.
  async scheduled(event, env, ctx) {
    env = effective(env);
    ctx.waitUntil(withPractice(env, async (P, D) => {
      await P.syncAll(D);
      await P.refreshPayouts(D);
      if (new Date(event.scheduledTime).getUTCHours() === 9) { await P.reminders(D); await P.sendDueInstalments(D); }
    }).catch((e) => console.error('scheduled run failed', e)));
  },
};
