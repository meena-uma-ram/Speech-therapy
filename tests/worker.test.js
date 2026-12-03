// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
// The site's Worker: clinic check-ins and the owner page (with a stand-in for the D1 database).
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

function fakeD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async first() {
          if (/COUNT\(\*\)/.test(sql)) return { n: rows.size };
          return rows.has(args[0]) ? { 1: 1 } : null;
        },
        async run() {
          const [id, name, users, active7, version, now] = args;
          const old = rows.get(id);
          rows.set(id, { id, name, users, active7, version, first_seen: old ? old.first_seen : now, last_seen: now, pings: old ? old.pings + 1 : 1 });
          return { success: true };
        },
        async all() { return { results: [...rows.values()] }; }
      };
      return stmt;
    }
  };
}
const load = () => import(path.join(__dirname, '..', 'worker', 'index.js')).then((m) => m.default);
const post = (body) => new Request('https://x.dev/telemetry/ping', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('check-in stores name, users and last use; one row per clinic; bad input refused', async () => {
  const w = await load(), db = fakeD1(), env = { CLINICS: db, OWNER_KEY: 'k'.repeat(32), ASSETS: { fetch: () => new Response('asset') } };
  const id = 'abc123def456ghi789jk';
  let r = await w.fetch(post({ id, name: 'Sunrise Clinic', users: 5, active7: 3, version: '2026.12.03c' }), env);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('Access-Control-Allow-Origin'), '*');
  r = await w.fetch(post({ id, name: 'Sunrise Clinic', users: 6, active7: 9, version: 'x' }), env);
  assert.strictEqual(db.rows.size, 1);
  assert.strictEqual(db.rows.get(id).users, 6);
  assert.strictEqual(db.rows.get(id).active7, 6, 'never more active than accounts');
  assert.strictEqual(db.rows.get(id).pings, 2);
  assert.strictEqual((await w.fetch(post({ id: 'short', name: 'x' }), env)).status, 400);
  assert.strictEqual((await w.fetch(post('not json'), env)).status, 400);
  assert.strictEqual((await w.fetch(post('x'.repeat(3000)), env)).status, 413);
  assert.strictEqual((await w.fetch(new Request('https://x.dev/telemetry/ping'), env)).status, 405);
  assert.strictEqual((await w.fetch(new Request('https://x.dev/telemetry/ping', { method: 'OPTIONS' }), env)).status, 204);
});

test('owner list needs the owner key; the owner page carries no data', async () => {
  const w = await load(), db = fakeD1(), key = 'owner-key-' + 'z'.repeat(30), env = { CLINICS: db, OWNER_KEY: key };
  await w.fetch(post({ id: 'abc123def456ghi789jk', name: 'Lakeside', users: 2, active7: 1 }), env);
  const get = (k) => w.fetch(new Request('https://x.dev/telemetry/clinics', { headers: k ? { Authorization: 'Bearer ' + k } : {} }), env);
  assert.strictEqual((await get('')).status, 401);
  assert.strictEqual((await get('wrong')).status, 401);
  const ok = await get(key);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual((await ok.json()).clinics[0].name, 'Lakeside');
  const page = await w.fetch(new Request('https://x.dev/owner'), env);
  const html = await page.text();
  assert.ok(!html.includes('Lakeside'));
  assert.match(page.headers.get('Content-Security-Policy'), /script-src 'nonce-/);
  // With no key configured, nothing is readable.
  assert.strictEqual((await w.fetch(new Request('https://x.dev/telemetry/clinics', { headers: { Authorization: 'Bearer ' } }), { CLINICS: db })).status, 401);
});
