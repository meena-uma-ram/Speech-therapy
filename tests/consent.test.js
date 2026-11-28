const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const C = require('../js/consent.js');
const Sync = require('../js/sync.js');

const giver = { name: 'Lakshmi Iyer', relationship: 'parent' };
const all = (action) => C.PURPOSES.map((p) => ({ purpose: p.id, action }));

test('sha256 matches Node for ASCII, Indian scripts and emoji', () => {
  for (const s of ['', 'abc', 'தமிழ் हिन्दी മലയാളം ಕನ್ನಡ', '😀'.repeat(40), 'x'.repeat(1000)]) {
    assert.strictEqual(C.sha256(s), crypto.createHash('sha256').update(s).digest('hex'));
  }
});

test('ledger: entries chain, current status folds in order, flags follow it', () => {
  const L = [];
  L.push(C.makeEntry(L, { patientId: 'p', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature', evidence: { signature: 'data:image/png;base64,AAAA' } }));
  L.push(C.makeEntry(L, { patientId: 'p', decisions: [{ purpose: 'students', action: 'withdraw' }], giver, recordedBy: 'u', method: 'phone' }));
  assert.strictEqual(L[1].prev, L[0].hash);
  assert.strictEqual(L[1].seq, 2);
  assert.deepStrictEqual(C.verify(L, 'p'), { ok: true, problems: [], count: 2 });
  const f = C.flags(L, 'p');
  assert.strictEqual(f.therapy, true);
  assert.strictEqual(f.students, false);
  assert.strictEqual(C.current(L, 'p').students.action, 'withdraw');
});

test('ledger: any later change to an entry or its evidence shows up', () => {
  const L = [];
  L.push(C.makeEntry(L, { patientId: 'p', decisions: all('refuse'), giver, recordedBy: 'u', method: 'paper', evidence: { scan: 'data:image/jpeg;base64,BBBB' } }));
  L.push(C.makeEntry(L, { patientId: 'p', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature' }));
  const a = JSON.parse(JSON.stringify(L)); a[0].decisions[0].action = 'grant';
  assert.match(C.verify(a, 'p').problems[0], /changed after it was sealed/);
  const b = JSON.parse(JSON.stringify(L)); b[0].evidence.scan = 'data:image/jpeg;base64,CCCC';
  assert.match(C.verify(b, 'p').problems.join(), /Evidence "scan"/);
  const c = JSON.parse(JSON.stringify(L)); c.splice(0, 1);
  assert.ok(!C.verify(c, 'p').ok);
});

test('re-consent triggers: none, turned 18, guardian changed, new purpose, legacy', () => {
  const p = { id: 'p', dob: '2008-01-01', guardian: 'Lakshmi Iyer' };
  assert.deepStrictEqual(C.reviewNeeded(p, [], '2026-01-01').map((r) => r.code), ['none']);
  const L = [C.makeEntry([], { patientId: 'p', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature' })];
  assert.deepStrictEqual(C.reviewNeeded(p, L, '2025-12-31'), []);
  assert.deepStrictEqual(C.reviewNeeded(p, L, '2026-01-01').map((r) => r.code), ['adult']);
  assert.deepStrictEqual(C.reviewNeeded(Object.assign({}, p, { guardian: 'Ravi Iyer' }), L, '2025-06-01').map((r) => r.code), ['guardian']);
  const partial = [C.makeEntry([], { patientId: 'p', decisions: [{ purpose: 'treatment', action: 'grant' }], giver, recordedBy: '', method: 'legacy' })];
  const codes = C.reviewNeeded(p, partial, '2025-06-01').map((r) => r.code);
  assert.ok(codes.includes('legacy') && codes.filter((c) => c === 'purpose').length === C.PURPOSES.length - 1);
});

test('notices: every language covers every purpose; missing text falls back to English', () => {
  Object.keys(C.LANGUAGES).forEach((lang) => {
    const n = C.notice(lang, null, { clinic: 'Bright Steps', years: 8, contact: 'x' });
    assert.strictEqual(n.lang, lang);
    C.PURPOSES.forEach((p) => { assert.ok(n.purposes[p.id].label && n.purposes[p.id].text && n.purposes[p.id].simple, lang + ' ' + p.id); });
    assert.ok(!/\{(clinic|years)\}/.test(n.intro + n.purposes.records.text));
  });
  assert.strictEqual(C.notice('fr').lang, 'en');
  assert.strictEqual(C.notice('ta').status, 'draft-translation');
});

test('server rules: the consent ledger is append-only', () => {
  const s = { settings: {}, users: [{ id: 't', role: 'therapist' }, { id: 's', role: 'supervisor' }], patients: [{ id: 'p', assignedTo: 't' }], appointments: [], consents: [] };
  const e = C.makeEntry([], { patientId: 'p', decisions: all('grant'), giver, recordedBy: 't', method: 'signature' });
  assert.strictEqual(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: e.id, v: e }]).applied, 1);
  const changed = Object.assign({}, e, { decisions: all('refuse') });
  assert.strictEqual(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: e.id, v: changed }]).rejected.length, 1);
  assert.strictEqual(Sync.applyFrom(s.users[1], s, [{ c: 'consents', id: e.id, v: changed }]).rejected.length, 1);
  assert.strictEqual(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: e.id, del: true }]).rejected.length, 1);
  assert.strictEqual(Sync.applyFrom(s.users[1], s, [{ c: 'consents', id: e.id, del: true }]).applied, 1);
});

test('countries: complete entries, offered languages exist, the notice names the right authority', () => {
  const R = require('../js/regions.js');
  Object.keys(R.REGIONS).forEach((k) => {
    const r = R.REGIONS[k];
    ['name', 'law', 'authority', 'hosting', 'sms', 'breach'].forEach((f) => assert.ok(r[f], k + ' ' + f));
    assert.ok(r.adultAge >= 16 && r.guardianBasis.length && r.duties.length && r.languages.length, k);
    r.languages.forEach((l) => assert.ok(C.LANGUAGES[l] && C.notice(l).lang === l, k + ' ' + l));
    const n = C.notice(r.languages[0], null, { clinic: 'X', years: 8, contact: 'c', authority: r.authority });
    if (r.languages[0] === 'en' || r.languages[0] === 'sv') assert.ok(n.rights.includes(r.authority), k);
  });
  Object.keys(R.REGIONS).forEach((k) => assert.ok(Array.isArray(R.REGIONS[k].ai) && R.REGIONS[k].ai.length && Array.isArray(R.REGIONS[k].upcoming), k + ' ai/upcoming'));
  assert.ok(R.REGIONS.SE.ai.some((x) => /Art\. 4/.test(x)) && R.REGIONS.EU.ai === R.REGIONS.SE.ai, 'EU AI Act covers Sweden and the EU');
  assert.strictEqual(R.REGIONS.SE.minRetentionYears, 10);
  assert.ok(R.CHECKED);
  assert.strictEqual(R.region('nowhere').name, 'India');
  assert.ok(C.notice('sv', null, { authority: 'Integritetsskyddsmyndigheten (IMY)' }).rights.includes('IMY'));
  const p = { id: 'p', dob: '2009-06-01', guardian: 'Anna' };
  const L1 = [C.makeEntry([], { patientId: 'p', decisions: C.PURPOSES.map((x) => ({ purpose: x.id, action: 'grant' })), giver: { name: 'Anna', relationship: 'parent' }, recordedBy: 'u', method: 'signature' })];
  assert.deepStrictEqual(C.reviewNeeded(p, L1, '2025-07-01', 16).map((r) => r.code), ['adult']);
  assert.deepStrictEqual(C.reviewNeeded(p, L1, '2025-07-01', 18), []);
});

test('a one-time code is never consent: code-only entries must be asked again; identity is shown separately', () => {
  const p = { id: 'p', dob: '2018-01-01', guardian: 'Lakshmi Iyer' };
  const all = C.PURPOSES.map((x) => ({ purpose: x.id, action: 'grant' }));
  const old = [C.makeEntry([], { patientId: 'p', decisions: all, giver: { name: 'Lakshmi Iyer', relationship: 'parent' }, recordedBy: 'u', method: 'otp' })];
  assert.ok(C.reviewNeeded(p, old, '2026-01-01').some((r) => r.code === 'otp-only'));
  const good = [C.makeEntry([], { patientId: 'p', decisions: all, giver: { name: 'Lakshmi Iyer', relationship: 'parent' }, recordedBy: 'u', method: 'signature', evidence: { identity: { method: 'otp', phone: '+91••••2345' } } })];
  assert.deepStrictEqual(C.reviewNeeded(p, good, '2026-01-01'), []);
  const text = C.receiptText(good[0], C.notice('en'), { clinic: 'X', patient: 'SLT-26-001 (L.I.)' });
  assert.match(text, /How: Signed on screen/);
  assert.match(text, /Identity: One-time code to their registered phone/);
});

test('sha256 encodes lone surrogates as U+FFFD, like Node and TextEncoder', () => {
  for (const s of ['a\uD800b', '\uDC00', 'x\uD83D']) assert.strictEqual(C.sha256(s), crypto.createHash('sha256').update(s).digest('hex'));
});

test('seals are canonical: reordered keys inside an entry (e.g. after Postgres jsonb) still verify; old seals still verify', () => {
  const L = [C.makeEntry([], { patientId: 'p', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature', evidence: { identity: { method: 'otp', phone: 'x' } } })];
  const reorder = (o) => Array.isArray(o) ? o.map(reorder) : o && typeof o === 'object' ? Object.keys(o).reverse().reduce((r, k) => { r[k] = reorder(o[k]); return r; }, {}) : o;
  assert.ok(C.verify([reorder(L[0])], 'p').ok);
  // An entry sealed the old way (only the top-level keys sorted) is still accepted.
  const old = JSON.parse(JSON.stringify(L[0])); delete old.hash; const sealed = Object.assign({}, old); delete sealed.evidence;
  const o = {}; Object.keys(sealed).sort().forEach((k) => { o[k] = sealed[k]; });
  old.hash = C.sha256(JSON.stringify(o));
  assert.ok(C.verify([old], 'p').ok);
  const tampered = Object.assign({}, reorder(L[0]), { decisions: all('refuse') });
  assert.ok(!C.verify([tampered], 'p').ok);
});

test('re-consent looks at every entry still relied on, not only the latest one', () => {
  const p = { id: 'p', dob: '2008-01-01', guardian: 'Lakshmi Iyer' };
  const L = [C.makeEntry([], { patientId: 'p', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature' })];
  // At 18 the patient withdraws one purpose; the other purposes still rest on the parent's agreement.
  L.push(C.makeEntry(L, { patientId: 'p', decisions: [{ purpose: 'teaching', action: 'withdraw' }], giver: { name: 'Patient', relationship: 'self' }, recordedBy: 'u', method: 'in-person' }));
  assert.deepStrictEqual(C.reviewNeeded(p, L, '2026-02-01').map((r) => r.code), ['adult']);
  // A code-only agreement stays a problem after a later, properly signed change to a single purpose.
  const O = [C.makeEntry([], { patientId: 'q', decisions: all('grant'), giver, recordedBy: 'u', method: 'otp' })];
  O.push(C.makeEntry(O, { patientId: 'q', decisions: [{ purpose: 'teaching', action: 'refuse' }], giver, recordedBy: 'u', method: 'signature' }));
  assert.ok(C.reviewNeeded({ id: 'q', dob: '2018-01-01', guardian: 'Lakshmi Iyer' }, O, '2026-01-01').some((r) => r.code === 'otp-only'));
  // Once everything is asked again with a signature, nothing is left to do.
  O.push(C.makeEntry(O, { patientId: 'q', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature' }));
  assert.deepStrictEqual(C.reviewNeeded({ id: 'q', dob: '2018-01-01', guardian: 'Lakshmi Iyer' }, O, '2026-01-01'), []);
});

test('flags.recordedOn is the local calendar date of the entry', () => {
  const at = '2026-03-01T20:30:00.000Z';
  const L = [C.makeEntry([], { patientId: 'p', decisions: all('grant'), giver, recordedBy: 'u', method: 'signature', at })];
  const d = new Date(at), local = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  assert.strictEqual(C.flags(L, 'p').recordedOn, local);
});

test('server rules: a consent entry must be sealed and follow the chain, so two devices cannot fork it', () => {
  const s = { settings: {}, users: [{ id: 't', role: 'therapist' }, { id: 's', role: 'supervisor' }], patients: [{ id: 'p', assignedTo: 't' }], appointments: [], consents: [] };
  const first = C.makeEntry([], { patientId: 'p', decisions: all('grant'), giver, recordedBy: 't', method: 'signature' });
  // Two devices both build on the same (empty) chain; only the first one to arrive is accepted.
  const rival = C.makeEntry([], { patientId: 'p', decisions: all('refuse'), giver, recordedBy: 't', method: 'signature' });
  assert.strictEqual(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: first.id, v: first }]).applied, 1);
  assert.match(Sync.applyFrom(s.users[1], s, [{ c: 'consents', id: rival.id, v: rival }]).rejected[0].reason, /same time/);
  const forged = Object.assign(C.makeEntry(s.consents, { patientId: 'p', decisions: all('refuse'), giver, recordedBy: 't', method: 'signature' }), { method: 'paper' });
  assert.match(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: forged.id, v: forged }]).rejected[0].reason, /seal/);
  const next = C.makeEntry(s.consents, { patientId: 'p', decisions: all('withdraw'), giver, recordedBy: 't', method: 'signature', evidence: { scan: 'data:image/png;base64,AA' } });
  const swapped = Object.assign({}, next, { evidence: { scan: 'data:image/png;base64,BB' } });
  assert.match(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: next.id, v: swapped }]).rejected[0].reason, /evidence/);
  assert.strictEqual(Sync.applyFrom(s.users[0], s, [{ c: 'consents', id: next.id, v: next }]).applied, 1);
  assert.ok(C.verify(s.consents, 'p').ok);
});

test('region lookup ignores inherited property names', () => {
  const R = require('../js/regions.js');
  assert.strictEqual(R.region('constructor').name, 'India');
  assert.strictEqual(R.region('toString').name, 'India');
  assert.strictEqual(R.region('SE').name, 'Sweden');
});
