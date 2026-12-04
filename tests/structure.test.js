// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
// Roles for small and mid-sized clinics: the director's clinical access, extra jobs on one account, approvals on or off,
// a deputy approver, leavers, and the setup questions that decide all of it.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../js/logic.js');
const Sync = require('../js/sync.js');

function clinic(over) {
  return Object.assign({
    settings: { nextCaseNo: 1 },
    departments: [
      { id: 'dep_slt', name: 'Speech therapy', code: 'SLT', discipline: 'slp', active: true },
      { id: 'dep_aud', name: 'Audiology', code: 'AUD', discipline: 'audiology', active: true }
    ],
    users: [
      { id: 'u_lead', name: 'Priya', role: 'supervisor', deptId: '' },
      { id: 'u_aud', name: 'Kiran', role: 'therapist', deptId: 'dep_aud' },
      { id: 'u_audhead', name: 'Anjali', role: 'supervisor', deptId: 'dep_aud' },
      { id: 'u_admin', name: 'Geeta', role: 'manager', deptId: '' }
    ],
    patients: [{ id: 'p1', name: 'Kavya', caseCode: 'AUD-26-001', status: 'registered', diagnosis: 'SNHL', consent: { therapy: true } }],
    episodes: [{ id: 'ep1', patientId: 'p1', deptId: 'dep_aud', status: 'active', assignedTo: 'u_aud' }],
    referrals: [], appointments: [], leave: [], timeclock: [], hr: [], prefs: [], approvals: [],
    goals: [], logs: [], assessments: [], documents: [], consents: [], messages: [], evaluations: []
  }, over || {});
}
const U = (s, id) => s.users.find((u) => u.id === id);
const set = (s, id, v) => Object.assign(U(s, id), v);

test('director access: overseeing reads only; practising writes; business sees no clinical records', () => {
  const s = clinic();
  const ev = { id: 'ev1', patientId: 'p1', deptId: 'dep_aud', template: 'aud-pta', data: {} };
  assert.strictEqual(L.directorAccess(U(s, 'u_lead')), 'overseeing');
  assert.ok(L.canSeePatient(U(s, 'u_lead'), s.patients[0]));
  assert.ok(!L.canEditRecord(U(s, 'u_lead'), s, 'evaluations', ev));
  assert.match(Sync.checkWrite(U(s, 'u_lead'), { c: 'evaluations', id: 'ev1', v: ev }, s), /oversee/);

  set(s, 'u_lead', { directorAccess: 'practising', treatsIn: 'dep_aud' });
  assert.ok(L.canEditRecord(U(s, 'u_lead'), s, 'evaluations', ev));
  assert.strictEqual(Sync.checkWrite(U(s, 'u_lead'), { c: 'evaluations', id: 'ev1', v: ev }, s), '');
  assert.ok(L.deptClinicians(s, 'dep_aud').some((u) => u.id === 'u_lead'));

  set(s, 'u_lead', { directorAccess: 'business' });
  assert.ok(!L.canSeePatient(U(s, 'u_lead'), s.patients[0]));
  const view = Sync.viewFor(U(s, 'u_lead'), s);
  assert.strictEqual(view.patients[0].diagnosis, undefined);
  assert.strictEqual(view.episodes.length, 0);
  assert.match(Sync.checkWrite(U(s, 'u_lead'), { c: 'evaluations', id: 'ev1', v: ev }, s), /business director/);
});

test('only the director sets their own clinical access; only the Administrator gives extra jobs', () => {
  const s = clinic();
  const lead = U(s, 'u_lead');
  assert.strictEqual(Sync.checkWrite(lead, { c: 'users', id: 'u_lead', v: Object.assign({}, lead, { directorAccess: 'practising', treatsIn: 'dep_slt', registers: true }) }, s), '');
  assert.match(Sync.checkWrite(U(s, 'u_admin'), { c: 'users', id: 'u_lead', v: Object.assign({}, lead, { directorAccess: 'business' }) }, s), /own clinical access/);
  assert.strictEqual(Sync.checkWrite(U(s, 'u_admin'), { c: 'users', id: 'u_aud', v: Object.assign({}, U(s, 'u_aud'), { registers: true }) }, s), '');
  assert.match(Sync.checkWrite(U(s, 'u_audhead'), { c: 'users', id: 'u_aud', v: Object.assign({}, U(s, 'u_aud'), { hr: true }) }, s), /extra jobs/);
});

test('HR as an extra job keeps staff files; registering as an extra job does the front desk step', () => {
  const s = clinic();
  const file = { id: 'hr_u_aud', userId: 'u_aud', notes: 'private' };
  s.hr.push(file);
  assert.match(Sync.checkWrite(U(s, 'u_audhead'), { c: 'hr', id: file.id, v: file }, s), /staff files/);
  set(s, 'u_audhead', { hr: true });
  assert.ok(L.keepsHr(U(s, 'u_audhead')));
  assert.strictEqual(Sync.checkWrite(U(s, 'u_audhead'), { c: 'hr', id: file.id, v: file }, s), '');
  assert.strictEqual(Sync.viewFor(U(s, 'u_audhead'), s).hr[0].notes, 'private');

  assert.ok(!L.registersPatients(U(s, 'u_aud')));
  set(s, 'u_aud', { registers: true });
  assert.ok(L.registersPatients(U(s, 'u_aud')));
  set(s, 'u_aud', { role: 'student' });
  assert.ok(!L.registersPatients(U(s, 'u_aud')));
});

test('no front desk: an accepted referral goes straight to the waiting list', () => {
  const s = clinic();
  set(s, 'u_lead', { directorAccess: 'practising' });
  const r = L.referToDept(s, { patientId: 'p1', toDeptId: 'dep_slt', reason: 'Speech delay', priority: 'Routine' }, U(s, 'u_aud'));
  assert.ok(!r.error);
  const a = L.respondToReferral(s, r.referral.id, true, '', U(s, 'u_lead'));
  assert.ok(!a.error, a.error);
  const ep = s.episodes.find((e) => e.deptId === 'dep_slt' && e.status !== 'declined');
  assert.strictEqual(ep.status, 'waiting');

  // With a front desk, it waits for them.
  const s2 = clinic();
  s2.users.push({ id: 'u_desk', name: 'Rina', role: 'admin', deptId: '' });
  set(s2, 'u_lead', { directorAccess: 'practising' });
  const r2 = L.referToDept(s2, { patientId: 'p1', toDeptId: 'dep_slt', reason: 'Speech delay', priority: 'Routine' }, U(s2, 'u_aud'));
  const a2 = L.respondToReferral(s2, r2.referral.id, true, '', U(s2, 'u_lead'));
  assert.ok(a2.notes.some((n) => n.to.includes('u_desk') && /To register/.test(n.subject)));
  assert.strictEqual(s2.episodes.find((e) => e.deptId === 'dep_slt').status, 'desk');
  assert.ok(L.registerAtDesk(s2, s2.episodes.find((e) => e.deptId === 'dep_slt').id, U(s2, 'u_aud')).error);
});

test('an overseeing director still may not answer referrals', () => {
  const s = clinic();
  const r = L.referToDept(s, { patientId: 'p1', toDeptId: 'dep_slt', reason: 'x', priority: 'Routine' }, U(s, 'u_aud'));
  assert.match(L.respondToReferral(s, r.referral.id, true, '', U(s, 'u_lead')).error || '', /not the director/);
});

test('approvals off: no approval needed; the Administrator erases directly', () => {
  const s = clinic();
  assert.ok(L.needsApproval(U(s, 'u_admin'), s.settings));
  const nu = { id: 'u_new', name: 'New', role: 'therapist', deptId: 'dep_aud' };
  assert.match(Sync.checkWrite(U(s, 'u_admin'), { c: 'users', id: 'u_new', v: nu }, s), /waits for the director/);
  s.settings.approvals = false;
  assert.ok(!L.needsApproval(U(s, 'u_admin'), s.settings));
  assert.strictEqual(Sync.checkWrite(U(s, 'u_admin'), { c: 'users', id: 'u_new', v: nu }, s), '');
  assert.strictEqual(Sync.checkWrite(U(s, 'u_admin'), { c: 'patients', id: 'p1', del: true }, s), '');
  // Only the director switches approvals.
  assert.match(Sync.checkWrite(U(s, 'u_admin'), { c: 'settings', k: 'approvals', v: true }, s), /Only the director/);
  assert.strictEqual(Sync.checkWrite(U(s, 'u_lead'), { c: 'settings', k: 'approvals', v: true }, s), '');
});

test('deputy approver: decides staff and departments, not erasures, never their own request', () => {
  const s = clinic({ settings: { deputyApproverId: 'u_audhead' } });
  const ask = (kind, by) => L.requestApproval(s, { kind: kind, refId: 'x_' + kind + by, summary: kind }, U(s, by)).approval;
  const staff = ask('staff', 'u_admin'), own = ask('department', 'u_audhead'), er = ask('erasure', 'u_admin');
  assert.ok(!L.decideApproval(staff, true, '', U(s, 'u_audhead'), s.settings).error);
  assert.match(L.decideApproval(er, true, '', U(s, 'u_audhead'), s.settings).error, /director approves erasing/);
  assert.match(L.decideApproval(own, true, '', U(s, 'u_audhead'), s.settings).error, /your own request/);
  s.approvals.push(staff);
  assert.strictEqual(Sync.checkWrite(U(s, 'u_audhead'), { c: 'approvals', id: staff.id, v: Object.assign({}, staff, { status: 'approved', decidedBy: 'u_audhead', decidedAt: 'now', note: '' }) }, s), '');
  s.users.push({ id: 'u_p', name: 'P', role: 'therapist', deptId: 'dep_slt', pending: true });
  assert.strictEqual(Sync.checkWrite(U(s, 'u_audhead'), { c: 'users', id: 'u_p', v: { id: 'u_p', name: 'P', role: 'therapist', deptId: 'dep_slt' } }, s), '');
  assert.match(Sync.checkWrite(U(s, 'u_aud'), { c: 'users', id: 'u_p', v: { id: 'u_p', name: 'P', role: 'therapist', deptId: 'dep_slt' } }, s), /.+/);
});

test('leavers: the account closes after the leaving date', () => {
  const s = clinic();
  s.hr.push({ id: 'h1', userId: 'u_aud', endDate: '2026-03-31' });
  assert.ok(!L.accountClosed(s, U(s, 'u_aud'), '2026-03-31'));
  assert.ok(L.accountClosed(s, U(s, 'u_aud'), '2026-04-01'));
  assert.ok(!L.accountClosed(s, U(s, 'u_admin'), '2026-04-01'));
});

test('setup questions: a small clinic, a small-to-mid clinic and a mid-sized one', () => {
  const D = clinic().departments;
  const small = L.teamPlan({ sees: 'most', treatsIn: 'dep_slt', size: '1-5', reception: 'none', billing: 'me', office: 'me', hr: 'none', heads: 'me' }, D);
  assert.deepStrictEqual(small.director, { directorAccess: 'practising', treatsIn: 'dep_slt', alsoAdmin: true, registers: false, bills: true, hr: false });
  assert.deepStrictEqual(small.accounts, []);
  assert.strictEqual(small.settings.approvals, false);
  assert.strictEqual(small.modules.hr, false);

  const mid = L.teamPlan({ sees: 'some', treatsIn: 'dep_slt', size: '6-15', reception: 'other', billing: 'desk', office: 'other', hr: 'office', heads: 'me',
    people: { reception: { name: 'Rina', email: 'rina@x.in' }, office: { name: 'Geeta', email: 'geeta@x.in' } } }, D);
  assert.deepStrictEqual(mid.accounts.map((a) => [a.role, a.hr || false]), [['admin', false], ['manager', true]]);
  assert.strictEqual(mid.director.alsoAdmin, false);
  assert.strictEqual(mid.settings.approvals, false);
  assert.ok(mid.summary.some((x) => x.who === 'Geeta' && x.what === 'Administrator and HR'));

  const big = L.teamPlan({ sees: 'no', size: '16-40', reception: 'other', billing: 'desk', office: 'other', hr: 'other', heads: 'other',
    people: { reception: { name: 'R', email: 'r@x.in' }, office: { name: 'G', email: 'g@x.in' }, hr: { name: 'H', email: 'h@x.in' }, heads: { dep_aud: { name: 'A', email: 'a@x.in' }, dep_slt: { name: '', email: '' } } } }, D);
  assert.strictEqual(big.director.directorAccess, 'overseeing');
  assert.strictEqual(big.settings.approvals, true);
  assert.deepStrictEqual(big.accounts.map((a) => a.role), ['admin', 'manager', 'hr', 'supervisor']);

  assert.match(L.teamPlan({ sees: 'most', reception: 'other', billing: 'me', office: 'me', hr: 'me', heads: 'me' }, D).error, /front desk/);
  assert.match(L.teamPlan({ sees: 'most', reception: 'none', billing: 'desk', office: 'me', hr: 'me', heads: 'me' }, D).error, /front desk person/);
  assert.strictEqual(L.teamPlan({ sees: 'most', reception: 'other', billing: 'desk', office: 'me', hr: 'me', heads: 'me', existing: { reception: true } }, D).accounts.length, 0);
  // Heading the departments yourself means working in the records.
  assert.strictEqual(L.teamPlan({ sees: 'no', reception: 'none', billing: 'me', office: 'me', hr: 'me', heads: 'me' }, D).director.directorAccess, 'practising');
  assert.match(L.teamPlan({ sees: 'business', reception: 'none', billing: 'me', office: 'me', hr: 'me', heads: 'me' }, D).error, /head per department/);
});

test('growth suggestions for the director', () => {
  const s = clinic();
  set(s, 'u_lead', { alsoAdmin: true });
  assert.ok(L.structureSuggestions(s, U(s, 'u_lead')).some((t) => /Hand over/.test(t)));
  s.settings.approvals = false;
  for (let i = 0; i < 14; i++) s.users.push({ id: 'x' + i, name: 'X', role: 'therapist', deptId: 'dep_slt' });
  assert.ok(L.structureSuggestions(s, U(s, 'u_lead')).some((t) => /Turn on approvals/.test(t)));
  assert.deepStrictEqual(L.structureSuggestions(s, U(s, 'u_aud')), []);
});
