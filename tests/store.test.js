// Runs the browser store in a sandbox (Node's WebCrypto, an in-memory localStorage) to check the security fixes end to end.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function boot(ws, mem) {
  mem = mem || {};
  mem['tjs-workspace'] = ws;
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }, key: () => null, length: 0 };
  const win = { localStorage: storage, sessionStorage: storage, document: { querySelector: () => null }, crypto: require('crypto').webcrypto, location: { reload() {} } };
  win.window = win;
  const ctx = vm.createContext(Object.assign(win, { TextEncoder, TextDecoder, btoa, atob, console, Blob }));
  ['js/logic.js', 'js/sync.js', 'js/consent.js', 'js/store.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx));
  return { S: ctx.Store, mem };
}

test('the clinic workspace starts empty; the demo is full and separate', () => {
  const clinic = boot('clinic');
  assert.strictEqual(clinic.S.state.users.length, 0);
  assert.strictEqual(clinic.S.isDemo(), false);
  const demo = boot('demo', clinic.mem);
  assert.ok(demo.S.state.users.length > 0 && demo.S.state.patients.length > 0);
  assert.ok(demo.S.state.consents.length > 0);
  demo.S.save();
  assert.ok(Object.keys(demo.mem).some((k) => k.endsWith('-demo')));
  assert.ok(!('speech-therapy-planner-v1' in demo.mem), 'demo data never lands in the clinic key');
});

test('no password-less sign-in; first supervisor; clean start removes every account', async () => {
  const { S } = boot('clinic');
  await S.createFirstSupervisor('Meenakshi Ramesh', 'm@clinic.in', 'a-long-password', 'Real Clinic');
  S.upsert('users', { id: 'u_np', name: 'No Password', email: 'np@clinic.in', role: 'therapist' });
  S.signOut();
  await assert.rejects(S.signIn('np@clinic.in', ''), /no password yet/);
  await S.signIn('m@clinic.in', 'a-long-password');
  await S.cleanStart();
  assert.strictEqual(S.state.users.length, 0);
  assert.strictEqual(S.currentUser(), null);
});

test('encrypted backup; erased patients never come back; old key files refused; audit keeps the case code', async () => {
  const { S } = boot('demo');
  await S.signIn('priya@clinic.example', 'demo1234');
  const p = S.patient('p_ava'), code = p.caseCode;
  S.audit('Opened patient record', 'p_ava', 'Ava Thompson notes');
  const backup = await S.exportBackup('backup-password-1');
  assert.ok(!backup.includes('Ava Thompson') && !backup.includes('Dr. Priya Nair') && !backup.includes(code));
  await assert.rejects(S.importBackup(backup), /backup password/);
  await assert.rejects(S.importBackup(backup, 'wrong-password'), /not correct/);
  const oldKeys = S.exportKeyFile();
  const receipt = S.erasePatient('p_ava', 'Erasure request');
  assert.match(receipt.keyDestroyed, /key file/);
  assert.ok(S.state.audit.some((e) => e.target === code && e.erased && !e.patientId && !/Ava Thompson/.test(e.detail)));
  await assert.rejects(S.importBackup(oldKeys), /older than the latest erasure/);
  const r = await S.importBackup(backup, 'backup-password-1');
  assert.ok(!S.patient('p_ava'));
  assert.ok(r.shredded.includes(code));
  // A plain (old-format) export with the erased patient in it doesn't bring them back either.
  const legacy = JSON.stringify(Object.assign({}, JSON.parse(S.exportJSON()), { patients: S.state.patients.concat([Object.assign({}, p)]) }));
  await S.importJSON(legacy);
  assert.ok(!S.patient('p_ava'));
});

test('fake patients only in the demo, at every stage, with consent', async () => {
  const { S } = boot('demo');
  await S.signIn('priya@clinic.example', 'demo1234');
  const made = S.generateFake(6);
  assert.deepStrictEqual([...new Set(made.map((p) => p.status))].sort(), ['active', 'discharged', 'referred', 'waiting']);
  assert.ok(made.filter((p) => p.status !== 'waiting').every((p) => p.consent.ledger));
  const clinic = boot('clinic');
  assert.throws(() => clinic.S.generateFake(1), /only be added to the demo/);
});

const nodeCrypto = require('crypto').webcrypto;
async function opens(payloadJson, pass) {
  const p = JSON.parse(payloadJson);
  const base = await nodeCrypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await nodeCrypto.subtle.deriveKey({ name: 'PBKDF2', salt: Buffer.from(p.salt, 'base64'), iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try { await nodeCrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(p.iv, 'base64') }, key, Buffer.from(p.ct, 'base64')); return true; } catch (e) { return false; }
}

test('changing the passphrase never stores data under a salt its key was not made from', async () => {
  const { S, mem } = boot('clinic');
  await S.createFirstSupervisor('Sup', 's@c.in', 'a-long-password');
  await S.setPassphrase('first-passphrase');
  await S.flush();
  const writes = [];
  const encKey = Object.keys(mem).find((k) => k.endsWith('-encrypted'));
  let last = mem[encKey];
  const changing = S.setPassphrase('second-passphrase');
  S.save(); // a save while the new key is still being derived
  await S.flush();
  if (mem[encKey] !== last) { writes.push(mem[encKey]); last = mem[encKey]; }
  await changing; await S.flush();
  writes.push(mem[encKey]);
  for (const w of writes) assert.ok((await opens(w, 'first-passphrase')) || (await opens(w, 'second-passphrase')), 'every stored copy opens with one of the passphrases');
  assert.ok(await opens(mem[encKey], 'second-passphrase'));
});

test('a subject access export includes the consent ledger, letters, reminders and files', async () => {
  const { S } = boot('demo');
  await S.signIn('priya@clinic.example', 'demo1234');
  const r = S.patientRecord('p_ava');
  assert.ok(r.consents.length > 0 && r.consents.every((e) => e.patientId === 'p_ava'));
  assert.ok(Array.isArray(r.letters) && Array.isArray(r.reminders) && Array.isArray(r.files));
});

test('restoring a file drops records whose ids are not simple tokens', async () => {
  const { S } = boot('demo');
  await S.signIn('priya@clinic.example', 'demo1234');
  const data = JSON.parse(S.exportJSON());
  data.goals.push({ id: 'g"><img src=x onerror=alert(1)>', patientId: 'p_ava', title: 'evil' });
  data.materials.push({ id: 'm_ok', name: 'fine' });
  await S.importJSON(JSON.stringify(data));
  assert.ok(!S.state.goals.some((g) => /img/.test(g.id)));
  assert.ok(S.state.materials.some((m) => m.id === 'm_ok'));
});

test('a backup opens with the work factor it was written with, within sane bounds', async () => {
  const { S } = boot('demo');
  await S.signIn('priya@clinic.example', 'demo1234');
  const backup = JSON.parse(await S.exportBackup('backup-password-1'));
  assert.strictEqual(backup.kdf.iterations, 310000);
  assert.ok((await S.openBackup(backup, 'backup-password-1')).patients.length > 0);
  await assert.rejects(S.openBackup(Object.assign({}, backup, { kdf: Object.assign({}, backup.kdf, { iterations: 1 }) }), 'backup-password-1'), /damaged/);
});

/* The store as served by a clinic server: a fake server answers the API. */
function bootRemote(serverState) {
  const sent = [];
  let version = 1;
  const respond = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  const fetch = (url, o) => {
    if (url === 'api/info') return respond({});
    if (url === 'api/state') return respond({ me: 'u_sup', version, state: JSON.parse(JSON.stringify(serverState)), keys: {} });
    if (url === 'api/changes') { const ops = JSON.parse(o.body).ops; sent.push(...ops); version++; return respond({ version, rejected: [] }); }
    return respond({});
  };
  const mem = {};
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }, key: () => null, length: 0 };
  const win = { localStorage: storage, sessionStorage: storage, document: { querySelector: (q) => (/therapy-server/.test(q) ? {} : null) }, crypto: nodeCrypto, location: { reload() {}, host: 'x' }, fetch, setTimeout, clearTimeout };
  win.window = win;
  const ctx = vm.createContext(Object.assign(win, { TextEncoder, TextDecoder, btoa, atob, console, Blob }));
  ['js/logic.js', 'js/sync.js', 'js/consent.js', 'js/store.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx));
  return { S: ctx.Store, sent };
}

test('on a clinic server, the browser never trims (and so never deletes) the server\'s access log', async () => {
  const audit = [];
  for (let i = 0; i < 2500; i++) audit.push({ id: 'aud_' + i, at: '2026-10-01T00:00:00.000Z', action: 'Opened' });
  const { S, sent } = bootRemote({ settings: {}, users: [{ id: 'u_sup', name: 'Sup', role: 'supervisor' }], patients: [], audit });
  await S.ready;
  S.audit('Opened settings');
  await S.sync();
  assert.ok(!sent.some((op) => op.c === 'audit' && op.del), 'no access-log deletions sent');
  assert.strictEqual(sent.filter((op) => op.c === 'audit').length, 1);
});
