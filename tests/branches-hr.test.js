// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
// Branches (one organisation, several sites), HR (staff files, leave balances, payroll hours) and each person's own menu.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../js/logic.js');
const Sync = require('../js/sync.js');

function clinic() {
  const s = {
    settings: { nextCaseNo: 1 },
    branches: [
      { id: 'br_a', name: 'Anna Nagar', active: true },
      { id: 'br_v', name: 'Velachery', active: true },
      { id: 'br_x', name: 'Closed site', active: false }
    ],
    departments: [
      { id: 'dep_slt', name: 'Speech therapy', code: 'SLT', discipline: 'slp', active: true, branchIds: [] },
      { id: 'dep_aud', name: 'Audiology', code: 'AUD', discipline: 'audiology', active: true, branchIds: ['br_v'] },
      { id: 'dep_avt', name: 'AVT', code: 'AVT', discipline: 'avt', active: true, branchIds: ['br_a'] }
    ],
    users: [
      { id: 'u_lead', name: 'Priya', role: 'supervisor', deptId: '' },
      { id: 'u_desk', name: 'Rina', role: 'admin', deptId: '', branchId: 'br_a' },
      { id: 'u_hr', name: 'Pooja', role: 'hr', deptId: '' },
      { id: 'u_admin', name: 'Geeta', role: 'manager', deptId: '' },
      { id: 'u_audhead', name: 'Anjali', role: 'supervisor', deptId: 'dep_aud', branchId: 'br_v' },
      { id: 'u_aud', name: 'Kiran', role: 'therapist', deptId: 'dep_aud', branchId: 'br_v' },
      { id: 'u_avthead', name: 'Sunita', role: 'supervisor', deptId: 'dep_avt', branchId: 'br_a' },
      { id: 'u_pt', name: 'Arjun', role: 'therapist', deptId: 'dep_slt', branchId: 'br_v', branchIds: ['br_a'] }
    ],
    patients: [{ id: 'p1', name: 'Kavya', caseCode: 'AUD-26-001', status: 'registered', homeBranchId: 'br_a', consent: { therapy: true } }],
    episodes: [], referrals: [], appointments: [], leave: [], timeclock: [], hr: [], prefs: [],
    goals: [], logs: [], assessments: [], documents: [], consents: [], messages: [], evaluations: []
  };
  return s;
}
const U = (s, id) => s.users.find((u) => u.id === id);

test('branches: which departments run where; inactive branches drop out', () => {
  const s = clinic();
  assert.ok(L.multiBranch(s));
  assert.deepStrictEqual(L.deptBranches(s, 'dep_slt').map((b) => b.id), ['br_a', 'br_v'], 'none ticked = every open branch');
  assert.deepStrictEqual(L.deptBranches(s, 'dep_aud').map((b) => b.id), ['br_v']);
  assert.ok(L.runsAt(s, 'dep_avt', 'br_a') && !L.runsAt(s, 'dep_avt', 'br_v'));
  assert.ok(!L.multiBranch({ branches: [{ id: 'b', active: true }] }), 'one branch: nothing about branches shows');
  assert.deepStrictEqual(L.userBranchIds(U(s, 'u_pt')), ['br_v', 'br_a']);
  assert.ok(L.worksAt(U(s, 'u_pt'), 'br_a') && !L.worksAt(U(s, 'u_aud'), 'br_a') && L.worksAt(U(s, 'u_lead'), 'br_a'));
  assert.strictEqual(L.defaultBranchFor(s, 'dep_slt', ['', 'br_v']), 'br_v', 'first preference that runs it');
  assert.strictEqual(L.defaultBranchFor(s, 'dep_aud', ['br_a']), 'br_v', 'falls back to where it runs');
});

test('branches: therapy at one branch, audiology at another, and a referral across branches', () => {
  const s = clinic();
  // Walk-in at Anna Nagar for audiology: audiology runs only at Velachery, so the episode is there.
  const a = L.admitToDept(s, { patientId: 'p1', deptId: 'dep_aud', source: 'intake' }, U(s, 'u_desk'));
  assert.strictEqual(a.episode.branchId, 'br_v');
  L.allotEpisode(s, a.episode.id, U(s, 'u_aud'), U(s, 'u_audhead'));
  // The audiologist refers to AVT, which runs only at Anna Nagar: a cross-branch referral, flagged in the message.
  const r = L.referToDept(s, { patientId: 'p1', toDeptId: 'dep_avt', reason: 'Listening programme' }, U(s, 'u_aud'));
  assert.strictEqual(r.referral.fromBranchId, 'br_v');
  assert.strictEqual(r.referral.toBranchId, 'br_a');
  assert.ok(L.crossBranch(r.referral));
  assert.match(r.notes[0].subject, /another branch/);
  assert.strictEqual(r.episode.branchId, 'br_a');
  // Asking for a branch the department does not run at is refused.
  const bad = L.referToDept(s, { patientId: 'p1', toDeptId: 'dep_slt', toBranchId: 'br_x', reason: 'x' }, U(s, 'u_aud'));
  assert.match(bad.error, /does not run at/);
  // Accepted and registered: the branch survives the front desk step.
  L.respondToReferral(s, r.referral.id, true, '', U(s, 'u_avthead'));
  const reg = L.registerAtDesk(s, r.episode.id, U(s, 'u_desk'));
  assert.strictEqual(reg.episode.branchId, 'br_a');
  assert.deepStrictEqual(L.patientBranches(s, 'p1').map((x) => x.deptId + '@' + x.branchId).sort(), ['dep_aud@br_v', 'dep_avt@br_a']);
});

test('branches: a session happens where its department sees the patient; filters never lose unplaced records', () => {
  const s = clinic();
  L.admitToDept(s, { patientId: 'p1', deptId: 'dep_aud', source: 'direct' }, U(s, 'u_audhead'));
  assert.strictEqual(L.apptBranch(s, { patientId: 'p1', deptId: 'dep_aud' }), 'br_v');
  assert.strictEqual(L.apptBranch(s, { patientId: 'p1', deptId: 'dep_aud', branchId: 'br_a' }), 'br_a', 'as booked wins');
  assert.strictEqual(L.apptBranch(s, { patientId: 'p1', deptId: 'dep_avt' }), 'br_a', 'else the usual branch');
  assert.ok(L.inBranch('br_a', '') && L.inBranch('', 'br_v') && L.inBranch('all', 'br_v') && !L.inBranch('br_a', 'br_v'));
});

test('branches: the director’s summary counts sessions, income and referrals per branch', () => {
  const s = clinic();
  const t = L.todayISO();
  L.admitToDept(s, { patientId: 'p1', deptId: 'dep_aud', source: 'direct' }, U(s, 'u_audhead')).episode.status = 'active';
  s.appointments.push({ id: 'a1', patientId: 'p1', deptId: 'dep_aud', date: t, status: 'attended', payment: { status: 'paid', amount: 500 } });
  s.appointments.push({ id: 'a2', patientId: 'p1', deptId: 'dep_aud', date: t, status: 'cancelled' });
  s.referrals.push({ id: 'r', at: t, fromBranchId: 'br_v', toBranchId: 'br_a' });
  const rows = L.branchSummary(s, t, t);
  const v = rows.find((r) => r.branch.id === 'br_v'), a = rows.find((r) => r.branch.id === 'br_a');
  assert.strictEqual(rows.length, 2, 'closed branch left out');
  assert.deepStrictEqual([v.inCare, v.sessions, v.attended, v.income, v.referralsOut], [1, 1, 1, 500, 1]);
  assert.strictEqual(a.referralsIn, 1);
  assert.strictEqual(a.depts, 2, 'speech therapy and AVT run at Anna Nagar');
});

test('HR: leave balances in working days, by kind of leave', () => {
  const s = clinic();
  s.hr.push({ id: 'hr_u_aud', userId: 'u_aud', entitlement: { annual: 10 } });
  // Mon 2 Nov – Sat 7 Nov 2026 (6 working days), approved, already taken; a sick day asked for in December.
  s.leave.push({ id: 'l1', userId: 'u_aud', from: '2026-11-02', to: '2026-11-08', reason: 'Annual leave', status: 'approved' });
  s.leave.push({ id: 'l2', userId: 'u_aud', from: '2026-12-10', to: '2026-12-10', reason: 'Sick leave', status: 'requested' });
  s.leave.push({ id: 'l3', userId: 'u_aud', from: '2026-12-14', to: '2026-12-14', reason: 'Annual leave', status: 'declined' });
  const b = L.leaveBalance(s, 'u_aud', 2026, '2026-12-03');
  assert.deepStrictEqual(b.annual, { allowed: 10, taken: 6, booked: 0, left: 4 });
  assert.deepStrictEqual(b.sick, { allowed: 12, taken: 0, booked: 1, left: 11 }, 'default entitlement, asked-for counts as booked');
  assert.strictEqual(L.leaveBucket('Conference / training'), 'study');
  assert.strictEqual(L.workdaysBetween('2026-12-28', '2027-01-03', '2026-01-01', '2026-12-31'), 4, 'clipped to the year, Sunday skipped');
});

test('HR: alerts for registrations, documents, probation and appraisals', () => {
  const t = '2026-12-03';
  const docs = Object.fromEntries(L.HR_DOCS.map((k) => [k, true]));
  const rec = { registrations: [{ body: 'RCI', expires: '2026-12-20' }, { body: 'HCPC', expires: '2026-11-01' }], docs: Object.assign({}, docs, { 'Police verification': false }),
    probationEnd: '2026-12-15', startDate: '2025-01-10', appraisals: [{ date: '2025-11-01', nextDate: '2026-11-01' }] };
  const kinds = L.hrAlerts(rec, { role: 'therapist' }, t).map((a) => a.kind + ':' + a.level);
  assert.deepStrictEqual(kinds, ['registration:warn', 'registration:bad', 'docs:warn', 'probation:warn', 'appraisal:bad']);
  assert.deepStrictEqual(L.hrAlerts(Object.assign({}, rec, { endDate: '2026-10-01' }), {}, t), [], 'people who have left raise nothing');
  assert.strictEqual(L.hrAlerts(null, { role: 'therapist' }, t)[0].kind, 'file');
  const noAppraisal = { docs, startDate: '2024-01-01', appraisals: [] };
  assert.deepStrictEqual(L.hrAlerts(noAppraisal, { role: 'student' }, t), [], 'students are supervised, not appraised');
  assert.deepStrictEqual(L.hrAlerts(Object.assign({ type: 'intern' }, noAppraisal), { role: 'therapist' }, t), []);
  assert.strictEqual(L.hrAlerts(noAppraisal, { role: 'admin' }, t)[0].kind, 'appraisal');
});

test('HR: payroll rows and CSV from time records and approved leave', () => {
  const s = clinic();
  s.hr.push({ id: 'hr_u_aud', userId: 'u_aud', employeeId: 'BS-7', type: 'full' });
  s.timeclock.push({ id: 'c1', userId: 'u_aud', date: '2026-11-02', in: '09:00', out: '17:30', breaks: [{ from: '13:00', to: '13:30' }] });
  s.timeclock.push({ id: 'c2', userId: 'u_aud', date: '2026-11-03', in: '09:00', out: '', breaks: [] });
  s.leave.push({ id: 'l', userId: 'u_aud', from: '2026-11-09', to: '2026-11-10', reason: 'Sick leave', status: 'approved' });
  const row = L.payrollRows(s, '2026-11', '2026-12-03').find((r) => r.user.id === 'u_aud');
  assert.deepStrictEqual([row.days, row.minutes, row.missing, row.leave.sick], [2, 480, 1, 2]);
  const csv = L.payrollCsv([row], s.departments).split('\n');
  assert.match(csv[0], /^Employee ID,Name,Department/);
  assert.strictEqual(csv[1], 'BS-7,Kiran,Audiology,Full-time,2,8.00,0,2,0,0,1');
});

test('server: HR sees staff files, leave and time, and never a patient', () => {
  const s = clinic();
  s.hr.push({ id: 'hr_u_aud', userId: 'u_aud', notes: 'Private to HR' });
  s.leave.push({ id: 'l1', userId: 'u_aud', from: '2026-12-10', to: '2026-12-10', reason: 'Sick leave', status: 'requested' });
  s.timeclock.push({ id: 'c1', userId: 'u_aud', date: '2026-12-01', in: '09:00' });
  s.goals.push({ id: 'g1', patientId: 'p1' });
  const hr = Sync.viewFor(U(s, 'u_hr'), s);
  assert.strictEqual(hr.patients.length, 0);
  assert.strictEqual(hr.goals.length, 0);
  assert.strictEqual(hr.hr[0].notes, 'Private to HR');
  assert.strictEqual(hr.leave[0].reason, 'Sick leave', 'full leave record, not a busy stub');
  assert.strictEqual(hr.timeclock.length, 1);
  // The person sees their own file without HR's notes; colleagues see none of it.
  const own = Sync.viewFor(U(s, 'u_aud'), s);
  assert.strictEqual(own.hr.length, 1);
  assert.ok(!('notes' in own.hr[0]));
  assert.strictEqual(Sync.viewFor(U(s, 'u_pt'), s).hr.length, 0);
  assert.strictEqual(Sync.viewFor(U(s, 'u_audhead'), s).hr.length, 0, 'a department head is not HR');
  // Writes: HR and the Administrator keep files; the director reads them; the person cannot edit theirs.
  const op = { c: 'hr', id: 'hr_u_aud', v: { id: 'hr_u_aud', userId: 'u_aud', notes: '' } };
  assert.strictEqual(Sync.checkWrite(U(s, 'u_hr'), op, s), '');
  assert.strictEqual(Sync.checkWrite(U(s, 'u_admin'), op, s), '');
  assert.match(Sync.checkWrite(U(s, 'u_lead'), op, s), /HR or the Administrator/);
  assert.strictEqual(Sync.viewFor(U(s, 'u_lead'), s).hr[0].notes, 'Private to HR', 'the director reads staff files');
  assert.match(Sync.checkWrite(U(s, 'u_aud'), op, s), /HR or the Administrator/);
  // HR can't approve leave: that stays with the department head.
  const approve = { c: 'leave', id: 'l1', v: Object.assign({}, s.leave[0], { status: 'approved' }) };
  assert.ok(Sync.checkWrite(U(s, 'u_hr'), approve, s));
  assert.strictEqual(Sync.checkWrite(U(s, 'u_audhead'), approve, s), '');
});

test('server: only the Administrator changes branches; everyone reads them', () => {
  const s = clinic();
  const op = { c: 'branches', id: 'br_a', v: Object.assign({}, s.branches[0], { name: 'Anna Nagar West' }) };
  assert.strictEqual(Sync.checkWrite(U(s, 'u_admin'), op, s), '');
  assert.match(Sync.checkWrite(U(s, 'u_lead'), op, s), /Administrator/);
  assert.match(Sync.checkWrite(U(s, 'u_audhead'), op, s), /Administrator/);
  assert.match(Sync.checkWrite(U(s, 'u_desk'), op, s), /Administrator/);
  assert.strictEqual(Sync.viewFor(U(s, 'u_desk'), s).branches.length, 3);
  assert.ok(Sync.LOCAL_SETTINGS.indexOf('branchView') >= 0, 'the branch switcher is per device');
});

test('menus: clinic modules, each person’s order and hidden items, and who may change them', () => {
  const items = [['home', 'Home'], ['schedule', 'My day'], ['patients', 'Patients'], ['goals', 'Goals'], ['privacy', 'Settings']];
  const pref = { order: ['patients', 'home', 'gone'], hidden: ['goals', 'home', 'privacy'] };
  assert.deepStrictEqual(L.arrange(items, pref, L.LOCKED_NAV).map((t) => t[0]), ['patients', 'home', 'schedule', 'privacy'], 'order first, then the rest; Home and Settings stay');
  assert.deepStrictEqual(L.arrange(items, null).map((t) => t[0]), items.map((t) => t[0]));
  const set = { modules: { billing: false, diary: false } };
  assert.ok(!L.moduleOn(set, 'billing') && L.moduleOn(set, 'hr') && L.moduleOn({}, 'billing'));
  assert.deepStrictEqual(L.modulesOff(set, 'nav'), ['billing']);
  assert.deepStrictEqual(L.modulesOff(set, 'tabs').sort(), ['billing', 'diary']);
  // Each person's menu is theirs alone, on the server too.
  const s = clinic();
  s.prefs.push({ id: 'prf_u_aud', userId: 'u_aud', nav: { hidden: ['goals'] } });
  assert.strictEqual(Sync.viewFor(U(s, 'u_aud'), s).prefs.length, 1);
  assert.strictEqual(Sync.viewFor(U(s, 'u_pt'), s).prefs.length, 0);
  const mine = { c: 'prefs', id: 'prf_u_aud', v: { id: 'prf_u_aud', userId: 'u_aud', nav: {} } };
  assert.strictEqual(Sync.checkWrite(U(s, 'u_aud'), mine, s), '');
  assert.match(Sync.checkWrite(U(s, 'u_pt'), mine, s), /your own menu/);
  // Clinic modules are a clinic setting: the Administrator's. Department heads change the reminders.
  assert.strictEqual(Sync.checkWrite(U(s, 'u_admin'), { c: 'settings', k: 'modules', v: { billing: false } }, s), '');
  assert.ok(Sync.checkWrite(U(s, 'u_lead'), { c: 'settings', k: 'modules', v: {} }, s));
  assert.ok(Sync.checkWrite(U(s, 'u_audhead'), { c: 'settings', k: 'modules', v: {} }, s));
  assert.strictEqual(Sync.checkWrite(U(s, 'u_audhead'), { c: 'settings', k: 'messaging', v: {} }, s), '');
  assert.ok(Sync.checkWrite(U(s, 'u_aud'), { c: 'settings', k: 'messaging', v: {} }, s));
});
