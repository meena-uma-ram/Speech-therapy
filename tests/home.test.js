// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
// Home page, time clock, pre-visit history, warning signs, the diary and the hearing aid journey.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../js/logic.js');
const Sync = require('../js/sync.js');

test('greeting by time of day, and a month laid out from Monday', () => {
  assert.strictEqual(L.greeting(8), 'Good morning');
  assert.strictEqual(L.greeting(13), 'Good afternoon');
  assert.strictEqual(L.greeting(19), 'Good evening');
  const dec = L.monthGrid(2026, 11); // December 2026 starts on a Tuesday
  assert.deepStrictEqual(dec[0].slice(0, 2), ['', '2026-12-01']);
  assert.ok(dec.every((w) => w.length === 7));
  assert.strictEqual(dec.flat().filter(Boolean).length, 31);
});

test('time clock: status, hours less breaks, and corrections kept with a reason', () => {
  const rec = { date: '2026-12-03', in: '09:00', out: '', breaks: [{ from: '13:00', to: '' }], edits: [] };
  assert.strictEqual(L.clockStatus(null, '2026-12-03'), 'none');
  assert.strictEqual(L.clockStatus(rec, '2026-12-03'), 'break');
  rec.breaks[0].to = '13:30';
  assert.strictEqual(L.clockStatus(rec, '2026-12-03'), 'in');
  assert.strictEqual(L.clockStatus(rec, '2026-12-04'), 'missing', 'an earlier day with no time out');
  assert.strictEqual(L.workedMinutes(rec), null);
  assert.match(L.correctClock(rec, 'out', '17:30', '', 'u1'), /why/);
  assert.match(L.correctClock(rec, 'out', '08:00', 'Forgot', 'u1'), /after/);
  assert.strictEqual(L.correctClock(rec, 'out', '17:30', 'Forgot to time out', 'u1'), '');
  assert.strictEqual(rec.out, '17:30');
  assert.strictEqual(rec.edits[0].from, '');
  assert.strictEqual(rec.edits[0].reason, 'Forgot to time out');
  assert.strictEqual(L.workedMinutes(rec), 8 * 60);
  assert.strictEqual(L.hoursLabel(L.workedMinutes(rec)), '8 h 00 min');
});

test('only the person records their own time; their supervisor and the director can read it', () => {
  const s = { users: [{ id: 'dir', role: 'supervisor', deptId: '' }, { id: 'head', role: 'supervisor', deptId: 'd1' }, { id: 'a', role: 'therapist', deptId: 'd1' }, { id: 'b', role: 'therapist', deptId: 'd2' }],
    patients: [], episodes: [], appointments: [], timeclock: [{ id: 'c1', userId: 'a', date: '2026-12-03', in: '09:00' }], settings: {} };
  const rec = s.timeclock[0], by = (id) => s.users.find((u) => u.id === id);
  assert.ok(Sync.canRead(by('a'), 'timeclock', rec, s));
  assert.ok(Sync.canRead(by('head'), 'timeclock', rec, s));
  assert.ok(Sync.canRead(by('dir'), 'timeclock', rec, s));
  assert.ok(!Sync.canRead(by('b'), 'timeclock', rec, s));
  assert.strictEqual(Sync.checkWrite(by('a'), { c: 'timeclock', id: 'c1', v: Object.assign({}, rec, { out: '17:00' }) }, s), '');
  assert.match(Sync.checkWrite(by('head'), { c: 'timeclock', id: 'c1', v: Object.assign({}, rec, { out: '17:00' }) }, s), /person themselves/);
  assert.match(Sync.checkWrite(by('a'), { c: 'timeclock', id: 'c1', del: true }, s), /cannot be deleted/);
});

test('online requests: the front desk handles them; clinicians read them once the patient is theirs', () => {
  const s = { users: [{ id: 'desk', role: 'admin', deptId: '' }, { id: 'aud', role: 'therapist', deptId: 'dep_aud' }, { id: 'ot', role: 'therapist', deptId: 'dep_ot' }],
    patients: [{ id: 'p1', status: 'registered' }], episodes: [{ id: 'e1', patientId: 'p1', deptId: 'dep_aud', status: 'active', assignedTo: 'aud' }], appointments: [], settings: {},
    intakes: [{ id: 'r1', status: 'new', answers: {} }, { id: 'r2', status: 'registered', patientId: 'p1', answers: {} }] };
  const by = (id) => s.users.find((u) => u.id === id);
  assert.ok(Sync.canRead(by('desk'), 'intakes', s.intakes[0], s));
  assert.ok(!Sync.canRead(by('aud'), 'intakes', s.intakes[0], s), 'not before registration');
  assert.ok(Sync.canRead(by('aud'), 'intakes', s.intakes[1], s));
  assert.ok(!Sync.canRead(by('ot'), 'intakes', s.intakes[1], s));
  assert.strictEqual(Sync.checkWrite(by('desk'), { c: 'intakes', id: 'r3', v: { id: 'r3', status: 'new' } }, s), '');
  assert.notStrictEqual(Sync.checkWrite(by('ot'), { c: 'intakes', id: 'r3', v: { id: 'r3', status: 'new' } }, s), '');
  assert.match(Sync.checkWrite(by('desk'), { c: 'intakes', id: 'r1', del: true }, s), /closed, not deleted/);
  // The diary is part of the patient's record: those caring read it, the front desk does not.
  const d = { id: 'd1', patientId: 'p1' };
  assert.ok(Sync.canRead(by('aud'), 'diary', d, s));
  assert.ok(!Sync.canRead(by('desk'), 'diary', d, s));
});

test('pre-visit history: the parts that apply, gaps, questions to ask, and filling the first form', () => {
  const a = { concern: 'Spinning when I turn in bed', areas: ['Giddiness or balance'], since: 'Weeks', bringsOn: ['Turning in bed'], withHearing: 'Yes' };
  const ids = (x) => L.historySections(x, false).map((s) => s.id);
  assert.deepStrictEqual(ids(a), ['core', 'giddiness']);
  assert.deepStrictEqual(L.historySections(a, true).map((s) => s.id), ['core', 'child', 'giddiness']);
  const gaps = L.historyGaps(a, false).map((g) => g.k);
  assert.ok(gaps.includes('course') && gaps.includes('spellLength') && !gaps.includes('concern'));
  const sugg = L.historySuggestions(a, false).join(' ');
  assert.match(sugg, /each giddy spell/);
  assert.match(sugg, /ear fullness/);
  assert.match(sugg, /head movement/);
  const pre = L.prefillFromHistory('aud-history', { concern: 'Not hearing well', ear: 'Both', onset: 'Suddenly', ringing: 'Yes', familyHistory: 'Grandfather', birthTerm: 'Early (premature)', nicu: 'Yes', nicuDetail: '5 days' });
  assert.strictEqual(pre.complaint, 'Not hearing well');
  assert.strictEqual(pre.ear, 'Both');
  assert.strictEqual(pre.tinnitus, 'Yes');
  assert.match(pre.birth, /NICU \/ jaundice: 5 days/);
  // Only answers that fit a select's options are copied.
  assert.ok(!('tinnitus' in L.prefillFromHistory('aud-history', { ringing: 'Constantly' })));
  assert.deepStrictEqual(L.prefillFromHistory('no-such-form', a), {});
});

test('warning signs are picked out of what a family writes', () => {
  assert.deepStrictEqual(L.redFlags('I suddenly lost hearing in my left ear yesterday'), ['Sudden hearing loss']);
  assert.deepStrictEqual(L.redFlags('He fainted at school'), ['Fainting or collapse']);
  assert.deepStrictEqual(L.redFlags('seizure lasted 7 minutes'), ['A long seizure']);
  assert.deepStrictEqual(L.redFlags('Felt giddy getting out of bed, the room spun for a minute'), []);
  assert.deepStrictEqual(L.redFlags('fits of laughter'), []);
});

test('hearing aid journey: the stage reached, the next one, and the handover', () => {
  const ev = (template, status, data, date) => ({ template, status: status || 'completed', data: data || {}, date: date || '2026-11-01' });
  let j = L.haJourney([ev('aud-pta')]);
  assert.strictEqual(j.started, false);
  assert.strictEqual(j.next.template, 'ha-recommend');
  j = L.haJourney([ev('ha-recommend'), ev('ha-trial'), ev('ha-order', 'draft')]);
  assert.strictEqual(j.stages[j.current].label, 'Trial');
  assert.strictEqual(j.next.label, 'Ordered');
  assert.ok(j.stages[2].draft && !j.stages[2].done);
  const hand = ev('ha-handover', 'completed', { collectedBy: 'Parent', collector: 'Lata Rao', relation: 'Mother', handedOn: '2026-11-09', handedAt: '11:30' });
  assert.strictEqual(L.handoverLine(hand), 'Lata Rao (Mother) · 2026-11-09 · 11:30');
  assert.strictEqual(L.evaluationSummary(hand), 'Collected by Lata Rao (Mother) · 2026-11-09 · 11:30');
  assert.strictEqual(L.haJourney([ev('ha-repair'), ev('ha-repair', 'completed', {}, '2026-11-20')]).repairs[0].date, '2026-11-20');
});

test('special education is a department with its own job titles and forms', () => {
  const d = { discipline: 'sped' };
  assert.strictEqual(L.jobTitle({ role: 'therapist', deptId: 'x' }, [{ id: 'x', discipline: 'sped' }]), 'Special educator');
  assert.deepStrictEqual(L.templatesFor(d).sort(), ['sped-eval', 'sped-iep', 'sped-obs']);
});

test('the summary keeps the general history; each department keeps its own case-history questions', () => {
  const a = { concern: 'Not hearing well', areas: ['Hearing', 'Speech or language'], since: 'Months', familyHistory: 'Uncle wears aids', nicu: 'Yes', ear: 'Both', ringing: 'Yes', says: 'Single words' };
  const gen = L.generalHistory(a, true).map((r) => r.k);
  assert.deepStrictEqual(gen, ['since', 'familyHistory', 'nicu']); // no concern or areas (shown as the chief complaint), no department questions
  assert.deepStrictEqual(L.generalHistory(a, false).map((r) => r.k), ['since', 'familyHistory']);
  assert.deepStrictEqual(L.deptHistory({ discipline: 'audiology' }, a).map((r) => r.k), ['ear', 'ringing']);
  assert.deepStrictEqual(L.deptHistory({ discipline: 'slp' }, a).map((r) => r.k), ['says']);
  assert.deepStrictEqual(L.deptHistory({ discipline: 'medical', specialty: 'ent' }, a).map((r) => r.k), ['ear', 'ringing']);
  assert.deepStrictEqual(L.deptHistory({ discipline: 'medical', specialty: '' }, a), []);
});

test('audiology counts visits, the therapies count sessions', () => {
  assert.strictEqual(L.visitWord('audiology', 1), 'visit');
  assert.strictEqual(L.visitWord('audiology', 3), 'visits');
  assert.strictEqual(L.visitWord('slp', 2), 'sessions');
  assert.strictEqual(L.visitWord(undefined, 1), 'session');
});

test('TJS Pay: the front desk bills, the director does finance, each department head their own budget', () => {
  assert.strictEqual(L.payRole({ role: 'admin' }), 'billing');
  assert.strictEqual(L.payRole({ role: 'supervisor', deptId: '' }), 'finance+view'); // sees billing, never asks for or follows up payments
  assert.strictEqual(L.payRole({ role: 'supervisor', deptId: 'dep_aud' }), 'dep_aud');
  assert.strictEqual(L.payRole({ role: 'therapist', deptId: 'dep_aud' }), '');
  // The old setting no longer moves billing or finance to anyone else.
  assert.strictEqual(L.payRole({ role: 'admin' }, { financeBy: 'desk' }), 'billing');
});
