const test = require('node:test');
const assert = require('node:assert');
const Sync = require('../js/sync.js');
const L = require('../js/logic.js');

function clinic() {
  const s = {
    settings: { nextCaseNo: 5 },
    users: [
      { id: 'u_lead', name: 'Priya', role: 'supervisor' },
      { id: 'u_desk', name: 'Ravi', role: 'admin', deptId: '' },
      { id: 'u_admin', name: 'Geeta', role: 'manager', deptId: '' },
      { id: 'u_audhead', name: 'Anu', role: 'supervisor', deptId: 'dep_aud' },
      { id: 'u_aud', name: 'Kiran', role: 'therapist', deptId: 'dep_aud' },
      { id: 'u_ther', name: 'Sam', role: 'therapist' },
      { id: 'u_diag', name: 'Dev', role: 'diagnostician' }
    ],
    departments: [],
    patients: [
      { id: 'p1', name: 'Ava', status: 'active', assignedTo: 'u_ther', assessedBy: 'u_diag', referredAt: '2026-09-01', diagnosis: 'SSD', notes: 'private' },
      { id: 'p2', name: 'Leo', status: 'waiting', assignedTo: '', registeredAt: '2026-11-01T10:00:00Z' },
      { id: 'p3', name: 'Mia', status: 'discharged', assignedTo: 'u_ther', dischargedAt: '2026-08-01' }
    ],
    goals: [{ id: 'g1', patientId: 'p1' }],
    logs: [], assessments: [], referrals: [], consents: [{ id: 'c1', patientId: 'p1' }]
  };
  Sync.migrateDepartments(s);
  s.departments.push({ id: 'dep_aud', name: 'Audiology', code: 'AUD', discipline: 'audiology', specialty: '', active: true });
  return s;
}

test('migration: default departments, clinicians placed, an episode per patient', () => {
  const s = clinic();
  assert.deepStrictEqual(s.departments.slice(0, 2).map((d) => d.id), ['dep_dx', 'dep_slt']);
  const u = Object.fromEntries(s.users.map((x) => [x.id, x]));
  assert.strictEqual(u.u_lead.deptId, '');
  assert.strictEqual(u.u_ther.deptId, 'dep_slt');
  assert.strictEqual(u.u_diag.deptId, 'dep_dx');
  assert.strictEqual(u.u_aud.deptId, 'dep_aud');
  const ep = (pid) => s.episodes.filter((e) => e.patientId === pid).map((e) => e.deptId + ':' + e.status).sort();
  assert.deepStrictEqual(ep('p1'), ['dep_dx:discharged', 'dep_slt:active']);
  assert.deepStrictEqual(ep('p2'), ['dep_dx:active']);
  assert.deepStrictEqual(ep('p3'), ['dep_slt:discharged']);
  const n = s.episodes.length;
  Sync.migrateDepartments(s);
  assert.strictEqual(s.episodes.length, n, 'running the migration again adds nothing');
});

test('job titles come from the department discipline', () => {
  const s = clinic();
  const d = s.departments;
  assert.strictEqual(L.jobTitle({ role: 'therapist', deptId: 'dep_aud' }, d), 'Audiologist');
  assert.strictEqual(L.jobTitle({ role: 'supervisor', deptId: 'dep_aud' }, d), 'Head of audiology');
  assert.strictEqual(L.jobTitle({ role: 'admin' }, d), 'Front desk');
  assert.strictEqual(L.jobTitle({ role: 'therapist', deptId: 'dep_slt' }, d), 'Speech therapist');
  d.push({ id: 'dep_neuro', discipline: 'medical', specialty: 'neuro' });
  assert.strictEqual(L.jobTitle({ role: 'therapist', deptId: 'dep_neuro' }, d), 'Neurologist');
});

test('front desk sees registration details only, never clinical records', () => {
  const s = clinic();
  const desk = s.users.find((u) => u.id === 'u_desk');
  const v = Sync.viewFor(desk, s);
  assert.strictEqual(v.patients.length, 3);
  assert.strictEqual(v.patients[0].diagnosis, undefined);
  assert.strictEqual(v.patients[0].notes, undefined);
  assert.strictEqual(v.goals.length, 0);
  assert.ok(v.episodes.length > 0, 'episodes show where the patient is');
  assert.strictEqual(v.consents.length, 1);
  // Editing contact details keeps the clinical fields the desk never saw.
  const r = Sync.applyFrom(desk, s, [{ c: 'patients', id: 'p1', v: Object.assign({}, v.patients[0], { contact: '999' }) }]);
  assert.strictEqual(r.applied, 1);
  const p1 = s.patients.find((p) => p.id === 'p1');
  assert.strictEqual(p1.contact, '999');
  assert.strictEqual(p1.diagnosis, 'SSD');
  assert.strictEqual(p1.notes, 'private');
  // No clinical writes, no deletes, no departments.
  assert.match(Sync.checkWrite(desk, { c: 'goals', id: 'g9', v: { id: 'g9', patientId: 'p1' } }, s), /access/);
  assert.match(Sync.checkWrite(desk, { c: 'patients', id: 'p1', del: true }, s), /front desk|director/);
  assert.match(Sync.checkWrite(desk, { c: 'departments', id: 'd9', v: { id: 'd9' } }, s), /Administrator/);
});

test('a department head sees only patients their department holds or was asked to take', () => {
  const s = clinic();
  const head = s.users.find((u) => u.id === 'u_audhead');
  assert.deepStrictEqual(Object.keys(Sync.visiblePatients(head, s)), []);
  s.episodes.push({ id: 'ep_a', patientId: 'p2', deptId: 'dep_aud', status: 'referred', assignedTo: '', source: 'referral' });
  assert.deepStrictEqual(Object.keys(Sync.visiblePatients(head, s)), ['p2']);
  // Their clinician sees the patient only once it is theirs.
  const aud = s.users.find((u) => u.id === 'u_aud');
  assert.deepStrictEqual(Object.keys(Sync.visiblePatients(aud, s)), []);
  s.episodes.find((e) => e.id === 'ep_a').assignedTo = 'u_aud';
  assert.deepStrictEqual(Object.keys(Sync.visiblePatients(aud, s)), ['p2']);
  // A declined referral closes the door again.
  s.episodes.find((e) => e.id === 'ep_a').status = 'declined';
  assert.deepStrictEqual(Object.keys(Sync.visiblePatients(head, s)), []);
  // A department head is not the Administrator: accounts and departments stay with the Administrator.
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_x', v: { id: 'u_x' } }, s), /own department|supervisor/);
  assert.match(Sync.checkWrite(head, { c: 'departments', id: 'd9', v: { id: 'd9' } }, s), /Administrator/);
  assert.strictEqual(Sync.checkWrite(s.users.find((u) => u.id === 'u_admin'), { c: 'departments', id: 'd9', v: { id: 'd9', pending: true } }, s), '');
});

function withPatient(status) {
  const s = clinic();
  s.departments.push({ id: 'dep_ot', name: 'Occupational therapy', discipline: 'ot', active: true });
  s.users.push({ id: 'u_ot', name: 'Ola', role: 'therapist', deptId: 'dep_ot' }, { id: 'u_stuaud', name: 'Stu', role: 'student', deptId: 'dep_aud' });
  s.patients.push({ id: 'p9', name: 'Zoe', caseCode: 'SLT-26-009', status: status || 'registered', consent: { therapy: true } });
  s.messages = [];
  return s;
}

test('front desk intake: the patient waits in the department and its head is told', () => {
  const s = withPatient();
  const desk = s.users.find((u) => u.id === 'u_desk');
  const r = L.admitToDept(s, { patientId: 'p9', deptId: 'dep_aud', source: 'intake', priority: 'Soon', reason: 'Failed screening' }, desk);
  assert.strictEqual(r.episode.status, 'waiting');
  assert.deepStrictEqual(r.notes[0].to, ['u_audhead']);
  assert.match(L.admitToDept(s, { patientId: 'p9', deptId: 'dep_aud', source: 'intake' }, desk).error, /Already open/);
  // The head allots within the department only, and never to a student without consent.
  const head = s.users.find((u) => u.id === 'u_audhead');
  assert.match(L.allotEpisode(s, r.episode.id, s.users.find((u) => u.id === 'u_ot'), head).error, /not in this department/);
  assert.match(L.allotEpisode(s, r.episode.id, s.users.find((u) => u.id === 'u_stuaud'), head).error, /consent/);
  const a = L.allotEpisode(s, r.episode.id, s.users.find((u) => u.id === 'u_aud'), head);
  assert.strictEqual(a.episode.status, 'active');
  assert.deepStrictEqual(a.notes[0].to, ['u_aud']);
  assert.strictEqual(L.closeEpisode(s, r.episode.id).episode.status, 'discharged');
  assert.strictEqual(L.closeEpisode(s, r.episode.id).episode.status, 'active');
});

test('referral between departments: accept opens the episode, decline needs a reason and closes it', () => {
  const s = withPatient();
  const aud = s.users.find((u) => u.id === 'u_aud');
  assert.match(L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_ot', reason: ' ' }, aud).error, /why/);
  const r = L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_ot', reason: 'Fine motor', priority: 'Routine' }, aud);
  assert.strictEqual(r.referral.fromDeptId, 'dep_aud');
  assert.strictEqual(r.episode.status, 'referred');
  // No head in OT: the organisation lead hears about it.
  assert.deepStrictEqual(r.notes[0].to, ['u_lead']);
  assert.match(L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_ot', reason: 'again' }, aud).error, /already/);
  const lead = { id: 'u_othead', name: 'OT head', role: 'supervisor', deptId: 'dep_ot' }; // the receiving supervisor answers
  const ok = L.respondToReferral(s, r.referral.id, true, '', lead);
  assert.strictEqual(ok.episode.status, 'desk', 'accepted: now the front desk registers them');
  assert.ok(ok.notes.some((n) => n.to.includes('u_desk')), 'the front desk is told');
  assert.match(L.registerAtDesk(s, ok.episode.id, s.users.find((u) => u.id === 'u_aud')).error, /front desk/);
  assert.strictEqual(L.registerAtDesk(s, ok.episode.id, s.users.find((u) => u.id === 'u_desk')).episode.status, 'waiting');
  assert.strictEqual(ok.episode.id, r.episode.id);
  assert.ok(ok.notes.some((n) => n.to.join() === 'u_aud'), 'the person who referred is told');
  assert.match(L.respondToReferral(s, r.referral.id, false, 'x', lead).error, /already/);

  const r2 = L.referToDept(s, { patientId: 'p1', toDeptId: 'dep_ot', reason: 'Handwriting' }, s.users.find((u) => u.id === 'u_ther'));
  assert.match(L.respondToReferral(s, r2.referral.id, false, '', lead).error, /reason/);
  const no = L.respondToReferral(s, r2.referral.id, false, 'Not our scope', lead);
  assert.strictEqual(no.referral.status, 'declined');
  assert.strictEqual(no.episode.status, 'declined');
});

test('arriving in a speech department joins its own queues; speech screens keep episodes in step', () => {
  const s = withPatient();
  const aud = s.users.find((u) => u.id === 'u_aud');
  const r = L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_slt', reason: 'Speech delay with hearing loss' }, aud);
  const acc = L.respondToReferral(s, r.referral.id, true, '', { id: 'u_slthead', name: 'SLT head', role: 'supervisor', deptId: 'dep_slt' });
  L.registerAtDesk(s, acc.episode.id, s.users.find((u) => u.id === 'u_desk'));
  const p = s.patients.find((x) => x.id === 'p9');
  assert.strictEqual(p.status, 'referred');
  const legacy = s.referrals.filter((x) => x.patientId === 'p9' && !x.toDeptId && x.status === 'pending');
  assert.strictEqual(legacy.length, 1, 'shows on the speech "To allot" list');
  // Allotted on the Cases page:
  p.status = 'active'; p.assignedTo = 'u_ther';
  L.mirrorSpeech(s, p);
  const slt = s.episodes.filter((e) => e.patientId === 'p9' && e.deptId === 'dep_slt');
  assert.strictEqual(slt.length, 1);
  assert.strictEqual(slt[0].status, 'active');
  assert.strictEqual(slt[0].assignedTo, 'u_ther');
  p.status = 'discharged';
  L.mirrorSpeech(s, p);
  assert.strictEqual(slt[0].status, 'discharged');
  // Intake straight to diagnostics puts the patient on the waiting list.
  s.patients.push({ id: 'p10', name: 'New', status: 'registered' });
  L.admitToDept(s, { patientId: 'p10', deptId: 'dep_dx', source: 'intake' }, s.users[1]);
  assert.strictEqual(s.patients.find((x) => x.id === 'p10').status, 'waiting');
});

test('audiogram: four-frequency average per ear, WHO grades, no response counts as 120', () => {
  const ag = { R: { air: { 500: 20, 1000: 30, 2000: 45, 4000: 60 }, bone: { 500: 15, 1000: 25, 2000: 40, 4000: 55 }, nr: {} },
    L: { air: { 500: 70, 1000: 80, 2000: 90 }, bone: {}, nr: { 4000: true } } };
  const s = L.audiogramSummary(ag);
  assert.deepStrictEqual(s.R, { pta: 38.8, grade: 'Moderate' });
  assert.deepStrictEqual(s.L, { pta: 90, grade: 'Profound' });
  assert.deepStrictEqual(L.audiogramSummary({ R: { air: { 500: 10 } } }).R, { pta: null, grade: '' });
  assert.deepStrictEqual(L.airBoneGaps(ag).R, [5, 5, 5, 5]);
  assert.strictEqual(L.hearingGrade(19), 'Normal');
  assert.strictEqual(L.hearingGrade(20), 'Mild');
  assert.strictEqual(L.hearingGrade(95), 'Complete or total');
  assert.match(L.evaluationSummary({ template: 'aud-pta', data: { audiogram: ag } }), /^R: Moderate \(38.8 dB HL\) · L: Profound \(90 dB HL\)$/);
});

test('each department gets its own evaluation forms', () => {
  const names = (d) => L.templatesFor(d).sort();
  assert.ok(names({ discipline: 'audiology' }).includes('aud-pta'));
  assert.deepStrictEqual(names({ discipline: 'ot' }), ['ot-eval']);
  assert.deepStrictEqual(names({ discipline: 'medical', specialty: 'ent' }), ['med-consult', 'med-ent']);
  assert.deepStrictEqual(names({ discipline: 'medical', specialty: 'neuro' }), ['med-consult', 'med-neuro']);
  assert.deepStrictEqual(names({ discipline: 'slp' }), []);
  // Every field has a key, label and known type; tables have columns.
  const TYPES = ['text', 'textarea', 'number', 'select', 'date', 'check', 'checks', 'signature', 'ears', 'table', 'audiogram'];
  Object.keys(L.TEMPLATES).forEach((k) => L.TEMPLATES[k].sections.forEach((sec) => sec.fields.forEach((f) => {
    assert.ok(f.k && f.label && TYPES.includes(f.type), k + '.' + f.k);
    if (f.type === 'table') assert.ok(f.cols.length > 1, k + '.' + f.k);
    if (f.type === 'checks' || f.type === 'select') assert.ok(f.options.length > 1, k + '.' + f.k);
  })));
});

test('a department session belongs to its clinician, not the speech therapist', () => {
  const p = { id: 'p', assignedTo: 'u_slt' };
  assert.strictEqual(L.clinicianFor({ patientId: 'p' }, p), 'u_slt');
  assert.strictEqual(L.clinicianFor({ patientId: 'p', clinicianId: 'u_aud' }, p), 'u_aud');
  assert.strictEqual(L.clinicianFor({ patientId: 'p', clinicianId: 'u_aud', coverBy: 'u_cov' }, p), 'u_cov');
});

test('leave goes to your own department supervisor; supervisors ask the director', () => {
  const s = clinic();
  s.users.push({ id: 'u_stuaud', role: 'student', deptId: 'dep_aud' }, { id: 'u_ot', role: 'therapist', deptId: 'dep_ot' });
  const U = (id) => s.users.find((u) => u.id === id);
  assert.deepStrictEqual(L.leaveApprovers(s, U('u_aud')), ['u_audhead']);
  assert.deepStrictEqual(L.leaveApprovers(s, U('u_stuaud')), ['u_audhead']);
  assert.deepStrictEqual(L.leaveApprovers(s, U('u_audhead')), ['u_lead']);
  assert.deepStrictEqual(L.leaveApprovers(s, U('u_ot')), ['u_lead'], 'no OT supervisor: the director');
  assert.ok(L.handlesLeaveOf(s, U('u_audhead'), 'u_aud'));
  assert.ok(!L.handlesLeaveOf(s, U('u_audhead'), 'u_ther'), 'not another department');
  // The server lets the supervisor read and update that leave, nobody else's.
  s.leave = [{ id: 'l1', userId: 'u_aud', from: '2026-12-01', to: '2026-12-01', status: 'requested' }, { id: 'l2', userId: 'u_ther', from: '2026-12-01', to: '2026-12-01' }];
  const v = Sync.viewFor(U('u_audhead'), s);
  assert.strictEqual(v.leave.find((l) => l.id === 'l1').busy, undefined);
  assert.strictEqual(v.leave.find((l) => l.id === 'l2').busy, true);
  assert.strictEqual(Sync.checkWrite(U('u_audhead'), { c: 'leave', id: 'l1', v: Object.assign({}, s.leave[0], { status: 'covered' }) }, s), '');
});

test('cover comes only from the same department', () => {
  const users = [{ id: 'a1', role: 'therapist', deptId: 'dep_aud' }, { id: 'a2', role: 'therapist', deptId: 'dep_aud' }, { id: 's1', role: 'therapist', deptId: 'dep_slt' }];
  const p = { id: 'p', assignedTo: 'a1', consent: {} };
  const appt = { id: 'x', patientId: 'p', date: '2026-12-01', time: '09:00', duration: 30, clinicianId: 'a1' };
  const ctx = { users, patientsById: { p }, appts: [appt], leaves: [], awayId: 'a1' };
  assert.deepStrictEqual(L.coverCandidates(appt, ctx).map((u) => u.id), ['a2']);
});

test('materials belong to a department', () => {
  const s = clinic();
  s.materials = [{ id: 'm1', name: 'Artic cards' }, { id: 'm2', name: 'Otoscope', deptId: 'dep_aud' }];
  Sync.migrateDepartments(s);
  assert.strictEqual(s.materials[0].deptId, 'dep_slt', 'older materials were speech therapy\'s');
  const U = (id) => s.users.find((u) => u.id === id);
  assert.deepStrictEqual(Sync.viewFor(U('u_aud'), s).materials.map((m) => m.id), ['m2']);
  assert.deepStrictEqual(Sync.viewFor(U('u_ther'), s).materials.map((m) => m.id), ['m1']);
  assert.deepStrictEqual(Sync.viewFor(U('u_lead'), s).materials.map((m) => m.id), ['m1', 'm2']);
  assert.match(Sync.checkWrite(U('u_aud'), { c: 'materials', id: 'm1', v: Object.assign({}, s.materials[0], { name: 'x' }) }, s), /access/);
});

test('the director oversees departments but has no supervisor controls', () => {
  const s = withPatient();
  const lead = s.users.find((u) => u.id === 'u_lead');
  const r = L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_aud', reason: 'Hearing' }, s.users.find((u) => u.id === 'u_ther'));
  assert.match(L.respondToReferral(s, r.referral.id, true, '', lead).error, /supervisor/);
  assert.strictEqual(L.respondToReferral(s, r.referral.id, true, '', s.users.find((u) => u.id === 'u_audhead')).episode.status, 'desk');
  assert.match(L.allotEpisode(s, r.episode.id, s.users.find((u) => u.id === 'u_aud'), lead).error, /supervisor/);
  // On the server too.
  const ep = Object.assign(s.episodes.find((e) => e.id === r.episode.id), { status: 'waiting' });
  assert.match(Sync.checkWrite(lead, { c: 'episodes', id: ep.id, v: Object.assign({}, ep, { status: 'active', assignedTo: 'u_aud' }) }, s), /supervisor/);
  assert.strictEqual(Sync.checkWrite(s.users.find((u) => u.id === 'u_audhead'), { c: 'episodes', id: ep.id, v: Object.assign({}, ep, { status: 'active', assignedTo: 'u_aud' }) }, s), '');
  // The director still sees everything, but the Administrator looks after departments and accounts.
  assert.strictEqual(Object.keys(Sync.visiblePatients(lead, s)).length, s.patients.length);
  assert.match(Sync.checkWrite(lead, { c: 'departments', id: 'dep_new', v: { id: 'dep_new', name: 'Psychology' } }, s), /Administrator/);
});

test('the director can refer a patient to a department, and nothing more', () => {
  const s = withPatient();
  const lead = s.users.find((u) => u.id === 'u_lead');
  const r = L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_aud', reason: 'Parents worried about hearing' }, lead);
  assert.ok(!r.error);
  assert.strictEqual(r.referral.fromDeptId, '');
  assert.deepStrictEqual(r.notes[0].to, ['u_audhead']);
  const ops = [{ c: 'referrals', id: r.referral.id, v: r.referral }, { c: 'episodes', id: r.episode.id, v: r.episode }];
  const fresh = withPatient();
  ops.forEach((op) => assert.strictEqual(Sync.checkWrite(lead, op, fresh), '', 'the server accepts the director\'s referral'));
  assert.match(L.respondToReferral(s, r.referral.id, true, '', lead).error, /supervisor/);
});

test('only the director can erase a patient record on the server, once the erasure is approved', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  const del = { c: 'patients', id: 'p1', del: true };
  assert.match(Sync.checkWrite(U('u_ther'), del, s), /director/);
  assert.match(Sync.checkWrite(U('u_audhead'), del, s), /director|access/);
  assert.match(Sync.checkWrite(U('u_admin'), del, s), /director approves/);
  assert.match(Sync.checkWrite(U('u_lead'), del, s), /approved erasure/);
  // The Administrator asks; the director approves; the director's approval erases.
  const a = L.requestApproval(s, { kind: 'erasure', refId: 'p1', summary: 'SLT-26-001', reason: 'Family asked' }, U('u_admin')).approval;
  assert.strictEqual(Sync.checkWrite(U('u_admin'), { c: 'approvals', id: a.id, v: a }, s), '');
  assert.match(Sync.checkWrite(U('u_ther'), { c: 'approvals', id: 'x', v: Object.assign({}, a, { id: 'x', requestedBy: 'u_ther' }) }, s), /Administrator or a department head/);
  s.approvals = [a];
  const yes = L.decideApproval(a, true, '', U('u_lead')).approval;
  assert.match(Sync.checkWrite(U('u_admin'), { c: 'approvals', id: a.id, v: Object.assign({}, a, { status: 'approved', decidedBy: 'u_admin' }) }, s), /Only the director/);
  assert.strictEqual(Sync.checkWrite(U('u_lead'), { c: 'approvals', id: a.id, v: yes }, s), '');
  s.approvals = [yes];
  assert.strictEqual(Sync.checkWrite(U('u_lead'), del, s), '');
  assert.strictEqual(Sync.checkWrite(U('u_lead'), { c: 'goals', id: 'g1', del: true }, s), '', 'linked records go with it');
  assert.match(Sync.checkWrite(U('u_lead'), { c: 'patients', id: 'p2', del: true }, s), /approved erasure/, 'only the approved patient');
  // A director who also runs administration erases without asking.
  assert.strictEqual(Sync.checkWrite(Object.assign({}, U('u_lead'), { alsoAdmin: true }), { c: 'patients', id: 'p2', del: true }, s), '');
});

test('the Administrator runs the clinic around the patients and never sees their records', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  const admin = U('u_admin');
  const v = Sync.viewFor(admin, s);
  assert.strictEqual(v.patients.length, s.patients.length);
  v.patients.forEach((p) => { assert.strictEqual(p.diagnosis, undefined); assert.strictEqual(p.notes, undefined); assert.strictEqual(p.contact, undefined); });
  assert.strictEqual(v.goals.length, 0);
  assert.strictEqual(v.episodes.length, 0);
  assert.strictEqual(v.consents.length, 0);
  assert.ok((v.appointments || []).every((a) => a.busy), 'sessions only as busy times');
  assert.ok(Sync.canRead(admin, 'audit', { id: 'x' }, s), 'the access log is theirs');
  assert.ok(!L.canSeePatient(admin, s.patients[0]));
  assert.match(Sync.checkWrite(admin, { c: 'goals', id: 'g9', v: { id: 'g9', patientId: 'p1' } }, s), /patients/);
  assert.match(Sync.checkWrite(admin, { c: 'patients', id: 'p1', v: Object.assign({}, s.patients[0], { name: 'x' }) }, s), /patients/);
  // Departments, branches, fees, staff files and clinic settings are theirs; a new department waits for the director.
  assert.match(Sync.checkWrite(admin, { c: 'departments', id: 'dep_new', v: { id: 'dep_new', name: 'Psychology' } }, s), /approval/);
  assert.strictEqual(Sync.checkWrite(admin, { c: 'departments', id: 'dep_new', v: { id: 'dep_new', name: 'Psychology', pending: true, active: false } }, s), '');
  assert.strictEqual(Sync.checkWrite(admin, { c: 'branches', id: 'b1', v: { id: 'b1', name: 'Velachery' } }, s), '');
  assert.strictEqual(Sync.checkWrite(admin, { c: 'settings', k: 'retentionYears', v: 8 }, s), '');
  s.departments.push({ id: 'dep_new', name: 'Psychology', pending: true, active: false });
  const approve = { c: 'departments', id: 'dep_new', v: { id: 'dep_new', name: 'Psychology', active: true } };
  assert.match(Sync.checkWrite(admin, approve, s), /director approves/);
  assert.strictEqual(Sync.checkWrite(U('u_lead'), approve, s), '');
  assert.match(Sync.checkWrite(U('u_lead'), { c: 'departments', id: 'dep_new', v: Object.assign({}, approve.v, { name: 'Renamed' }) }, s), /Administrator/);
  // New accounts wait for the director; the director's account is the director's own.
  assert.match(Sync.checkWrite(admin, { c: 'users', id: 'u_n', v: { id: 'u_n', name: 'New', role: 'therapist', deptId: 'dep_aud' } }, s), /approval/);
  assert.strictEqual(Sync.checkWrite(admin, { c: 'users', id: 'u_n', v: { id: 'u_n', name: 'New', role: 'therapist', deptId: 'dep_aud', pending: true } }, s), '');
  assert.ok(!L.canManageAccount(admin, U('u_lead')));
  assert.match(Sync.checkWrite(admin, { c: 'users', id: 'u_lead', v: Object.assign({}, U('u_lead'), { alsoAdmin: true }) }, s), /Administrator|director/);
});

test('a small clinic: the director may run administration too, and hands it over once there is an Administrator', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  const lead = U('u_lead');
  assert.ok(L.oversees(lead) && !L.runsAdmin(lead));
  assert.strictEqual(Sync.checkWrite(lead, { c: 'users', id: 'u_lead', v: Object.assign({}, lead, { alsoAdmin: true }) }, s), '');
  const both = Object.assign({}, lead, { alsoAdmin: true });
  assert.ok(L.runsAdmin(both) && !L.oversees(both) && !L.needsApproval(both));
  assert.strictEqual(Sync.checkWrite(both, { c: 'departments', id: 'dep_new', v: { id: 'dep_new', name: 'Psychology' } }, s), '', 'no approval needed');
  assert.strictEqual(Sync.checkWrite(both, { c: 'users', id: 'u_n', v: { id: 'u_n', name: 'New', role: 'therapist', deptId: 'dep_aud' } }, s), '');
  // Still no clinical changes.
  assert.match(Sync.checkWrite(both, { c: 'goals', id: 'g1', v: Object.assign({}, s.goals.find((g) => g.id === 'g1'), { title: 'x' }) }, s), /oversee/);
  // Handing over needs an Administrator who can sign in.
  s.users = s.users.filter((u) => u.role !== 'manager');
  s.users.find((u) => u.id === 'u_lead').alsoAdmin = true;
  assert.match(Sync.checkWrite(both, { c: 'users', id: 'u_lead', v: Object.assign({}, both, { alsoAdmin: false }) }, s), /Add an Administrator/);
  // Older clinics: the director keeps administration until an Administrator is added.
  const old = clinic();
  old.users = old.users.filter((u) => u.role !== 'manager');
  Sync.migrateDepartments(old);
  assert.strictEqual(old.users.find((u) => u.id === 'u_lead').alsoAdmin, true);
  const withAdmin = clinic();
  Sync.migrateDepartments(withAdmin);
  assert.strictEqual(withAdmin.users.find((u) => u.id === 'u_lead').alsoAdmin, undefined);
});

test('leave is approved by the supervisor before cover; nobody approves their own', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  s.leave = [{ id: 'l1', userId: 'u_aud', from: '2026-12-01', to: '2026-12-01', status: 'requested', apptIds: [] }];
  const self = Object.assign({}, s.leave[0], { status: 'approved' });
  assert.match(Sync.checkWrite(U('u_aud'), { c: 'leave', id: 'l1', v: self }, s), /supervisor/);
  assert.strictEqual(Sync.checkWrite(U('u_audhead'), { c: 'leave', id: 'l1', v: self }, s), '');
  // A supervisor's own approved leave: they may mark it covered once cover is arranged.
  s.leave.push({ id: 'l2', userId: 'u_audhead', from: '2026-12-02', to: '2026-12-02', status: 'approved', apptIds: [] });
  assert.strictEqual(Sync.checkWrite(U('u_audhead'), { c: 'leave', id: 'l2', v: Object.assign({}, s.leave[1], { status: 'covered' }) }, s), '');
  assert.match(Sync.checkWrite(U('u_audhead'), { c: 'leave', id: 'l2', v: Object.assign({}, s.leave[1], { status: 'declined' }) }, s), /supervisor/);
});

test('supervisors manage their own department\'s clinicians and students; the Administrator manages anyone', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  const head = U('u_audhead');
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_new', v: { id: 'u_new', name: 'New audiologist', role: 'therapist', deptId: 'dep_aud' } }, s), /approval/);
  assert.strictEqual(Sync.checkWrite(head, { c: 'users', id: 'u_new', v: { id: 'u_new', name: 'New audiologist', role: 'therapist', deptId: 'dep_aud', pending: true } }, s), '');
  assert.strictEqual(Sync.checkWrite(head, { c: 'users', id: 'u_aud', del: true }, s), '');
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_x', v: { id: 'u_x', role: 'therapist', deptId: 'dep_slt' } }, s), /own department/);
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_y', v: { id: 'u_y', role: 'supervisor', deptId: 'dep_aud' } }, s), /own department/);
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_ther', v: Object.assign({}, U('u_ther'), { name: 'x' }) }, s), /Administrator/);
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_aud', v: Object.assign({}, U('u_aud'), { deptId: 'dep_slt' }) }, s), /own department/, 'cannot move someone out');
  assert.match(Sync.checkWrite(U('u_lead'), { c: 'users', id: 'u_z', v: { id: 'u_z', role: 'supervisor', deptId: 'dep_ot' } }, s), /Administrator/, 'the director oversees accounts');
  assert.strictEqual(Sync.checkWrite(U('u_admin'), { c: 'users', id: 'u_z', v: { id: 'u_z', role: 'supervisor', deptId: 'dep_ot', pending: true } }, s), '');
  s.users.push({ id: 'u_z', role: 'supervisor', deptId: 'dep_ot', pending: true });
  assert.strictEqual(Sync.checkWrite(U('u_lead'), { c: 'users', id: 'u_z', v: { id: 'u_z', role: 'supervisor', deptId: 'dep_ot' } }, s), '', 'the director approves it');
  assert.match(Sync.checkWrite(U('u_admin'), { c: 'users', id: 'u_z', v: { id: 'u_z', role: 'supervisor', deptId: 'dep_ot' } }, s), /director approves/);
  assert.ok(L.canManageAccount(head, U('u_aud')) && !L.canManageAccount(head, U('u_lead')) && !L.canManageAccount(U('u_aud'), U('u_aud')));
});

test('a request for a new patient: supervisor accepts, front desk registers, then the waiting list', () => {
  const s = withPatient();
  const U = (id) => s.users.find((u) => u.id === id);
  // An outside referrer, entered by the front desk.
  const r = L.requestNewPatient(s, { name: 'Ira Sen', contact: 'sen@example.com', toDeptId: 'dep_aud', reason: 'School screen failed', outsideName: 'Dr. Gupta, St Mary\'s School' }, U('u_desk'));
  assert.ok(!r.error);
  assert.strictEqual(r.patient.status, 'requested');
  assert.deepStrictEqual(r.referral.origin, { kind: 'outside', label: 'Dr. Gupta, St Mary\'s School' });
  assert.deepStrictEqual(r.notes[0].to, ['u_audhead']);
  // The audiology supervisor sees the request; another department doesn't.
  assert.ok(Sync.visiblePatients(U('u_audhead'), s)[r.patient.id]);
  assert.ok(!Sync.visiblePatients(U('u_ther'), s)[r.patient.id]);
  const acc = L.respondToReferral(s, r.referral.id, true, '', U('u_audhead'));
  assert.strictEqual(acc.episode.status, 'desk');
  const reg = L.registerAtDesk(s, acc.episode.id, U('u_desk'));
  assert.strictEqual(reg.episode.status, 'waiting');
  assert.strictEqual(r.patient.status, 'registered');
  assert.deepStrictEqual(reg.episode.origin, r.referral.origin, 'the waiting list shows where they came from');
  // The director asks; a student cannot.
  const d = L.requestNewPatient(s, { name: 'Neel', toDeptId: 'dep_ot', reason: 'Handwriting' }, U('u_lead'));
  assert.strictEqual(d.referral.origin.kind, 'director');
  assert.ok(Sync.visiblePatients(U('u_lead'), s)[d.patient.id]);
  assert.match(L.requestNewPatient(s, { name: 'X', toDeptId: 'dep_ot', reason: 'y' }, { id: 's', role: 'student' }).error, /Students/);
  // A department asking another (BT asks PT to assess): origin names the department.
  s.departments.push({ id: 'dep_pt', name: 'Physiotherapy', discipline: 'pt', active: true });
  const bt = L.referToDept(s, { patientId: 'p9', toDeptId: 'dep_pt', reason: 'Gross motor assessment' }, { id: 'u_btx', name: 'Farah', role: 'therapist', deptId: 'dep_aud' });
  assert.strictEqual(bt.referral.origin.kind, 'department');
});

test('wording works for every department: notice v1.1 and letters name the department', () => {
  const C = require('../js/consent.js');
  const n = C.notice('en', null, { clinic: 'Bright Steps', services: 'audiology and occupational therapy' });
  assert.strictEqual(n.version, '1.1');
  assert.match(n.intro, /assessment and treatment in audiology and occupational therapy/);
  assert.doesNotMatch(n.purposes.treatment.text, /speech/i);
  assert.strictEqual(C.notice('ta').status, 'draft-translation', 'translations stay drafts until a translator updates them');
  assert.match(C.notice('en', '1.0').intro, /speech and language/, 'old consents keep the text they were given under');
  const d = L.letterDraft('family-report', { clinic: 'Bright Steps', patient: { name: 'Ira Sen', guardian: 'Mrs. Sen' }, assessment: { date: '2026-11-20' }, dept: 'Audiology', closed: true });
  assert.match(d.body, /an assessment in Audiology/);
  assert.match(d.body, /No further treatment/);
  assert.doesNotMatch(d.body, /therapy team|speech and language/);
});

test('coursework: each discipline has its own four documents; speech keeps its forms', () => {
  assert.strictEqual(L.docLabel('pre-assessment', 'audiology'), 'Case history & test plan');
  assert.strictEqual(L.docLabel('pre-assessment', 'bt'), 'Functional behaviour assessment');
  assert.strictEqual(L.docLabel('lesson-plan', 'slp'), 'Lesson plan');
  assert.deepStrictEqual(L.docFields('session-report', 'ot').map((f) => f[0]), ['subjective', 'objective', 'assessment', 'plan']);
  assert.ok(L.docFields('pre-assessment', 'audiology').some((f) => f[0] === 'battery'));
  assert.ok(L.docFields('lesson-plan', 'avt').some((f) => f[0] === 'coaching'));
  assert.ok(L.docFields('lesson-plan', 'pt').some((f) => f[0] === 'exercises'));
  assert.deepStrictEqual(L.docFields('conclusion', 'slp'), L.DOC_FIELDS.conclusion);
  ['audiology', 'avt', 'ot', 'pt', 'bt'].forEach((d) => ['pre-assessment', 'lesson-plan', 'session-report', 'conclusion'].forEach((t) => {
    const f = L.docFields(t, d);
    assert.ok(f.length >= 3 && f.every((x) => x[0] && x[1] && x[2] > 0), d + ' ' + t);
  }));
  assert.strictEqual(L.caseProgress([], 0, 'bt').next, 'Write functional behaviour assessment');
});

test('registers count sessions, patients and money for a person or a department', () => {
  const s = clinic();
  s.appointments = [
    { id: 'a1', patientId: 'p2', date: '2026-11-02', time: '09:00', duration: 45, status: 'attended', clinicianId: 'u_aud', deptId: 'dep_aud', payment: { status: 'paid', amount: 800 } },
    { id: 'a2', patientId: 'p2', date: '2026-11-09', time: '09:00', duration: 45, status: 'missed', clinicianId: 'u_aud', deptId: 'dep_aud' },
    { id: 'a3', patientId: 'p1', date: '2026-11-10', time: '10:00', duration: 30, status: 'attended', clinicianId: 'u_aud', deptId: 'dep_aud', payment: { status: 'due', amount: 500 } },
    { id: 'a4', patientId: 'p1', date: '2026-12-01', time: '10:00', duration: 30, status: 'attended', clinicianId: 'u_aud', deptId: 'dep_aud', payment: { status: 'paid', amount: 999 } },
    { id: 'a5', patientId: 'p1', date: '2026-11-03', time: '10:00', duration: 30, status: 'attended' }
  ];
  const m = L.periodRange('month', '2026-11-15');
  const mine = L.registerCounts(s, { userId: 'u_aud', start: m.start, end: m.end }).counts;
  assert.deepStrictEqual([mine.booked, mine.attended, mine.missed, mine.patientsSeen, mine.collected, mine.due, mine.hours], [3, 2, 1, 2, 800, 500, 1.3]);
  const dept = L.registerCounts(s, { deptId: 'dep_aud', start: m.start, end: m.end });
  assert.strictEqual(dept.counts.income, 800);
  assert.strictEqual(dept.patients.length, 2);
  const slt = L.registerCounts(s, { deptId: 'dep_slt', start: m.start, end: m.end }).counts;
  assert.strictEqual(slt.attended, 1, 'speech sessions count for speech therapy');
  const yr = L.yearReport(s, 2026);
  assert.strictEqual(yr[0].dept.id, 'dep_aud', 'the department that brings in most comes first');
  assert.strictEqual(yr[0].months[10].income, 800);
  assert.strictEqual(yr[0].months[11].income, 999);
  assert.deepStrictEqual(L.periodRange('week', '2026-11-29'), { start: '2026-11-23', end: '2026-11-29' });
});

test('registers go to the right reviewer; fees are set by each department', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  s.registers = [];
  const reg = { id: 'r1', scope: 'person', userId: 'u_aud', deptId: 'dep_aud', period: 'week', start: '2026-11-23', end: '2026-11-29', status: 'submitted' };
  assert.strictEqual(Sync.checkWrite(U('u_aud'), { c: 'registers', id: 'r1', v: reg }, s), '');
  s.registers.push(reg);
  assert.match(Sync.checkWrite(U('u_aud'), { c: 'registers', id: 'r1', v: Object.assign({}, reg, { status: 'approved' }) }, s), /reviewer/);
  assert.strictEqual(Sync.checkWrite(U('u_audhead'), { c: 'registers', id: 'r1', v: Object.assign({}, reg, { status: 'approved' }) }, s), '');
  assert.ok(!Sync.canRead(U('u_ther'), 'registers', reg, s), 'another department cannot read it');
  const dreg = { id: 'r2', scope: 'dept', deptId: 'dep_aud', period: 'month', start: '2026-11-01', end: '2026-11-30', status: 'submitted' };
  assert.strictEqual(Sync.checkWrite(U('u_audhead'), { c: 'registers', id: 'r2', v: dreg }, s), '');
  assert.deepStrictEqual(L.registerReviewers(s, dreg), ['u_lead']);
  assert.strictEqual(Sync.checkWrite(U('u_audhead'), { c: 'services', id: 'sv1', v: { id: 'sv1', deptId: 'dep_aud', name: 'Hearing test', price: 800 } }, s), '');
  assert.match(Sync.checkWrite(U('u_audhead'), { c: 'services', id: 'sv2', v: { id: 'sv2', deptId: 'dep_slt', name: 'x', price: 1 } }, s), /own fees/);
  assert.match(Sync.checkWrite(U('u_aud'), { c: 'services', id: 'sv3', v: { id: 'sv3', deptId: 'dep_aud', name: 'x', price: 1 } }, s), /own fees/);
});

test('shared care record: every department on the case reads the others\' work; only the owner changes it', () => {
  const s = clinic();
  // Ava (speech therapy, Sam) is also seen by audiology (Kiran).
  s.episodes.push({ id: 'ep_aud_p1', patientId: 'p1', deptId: 'dep_aud', status: 'active', assignedTo: 'u_aud' });
  s.evaluations = [{ id: 'ev1', patientId: 'p1', deptId: 'dep_aud', template: 'aud-pta', status: 'completed', assessorId: 'u_aud', data: {} }];
  s.goals.push({ id: 'g_aud', patientId: 'p1', deptId: 'dep_aud', area: 'Listening', title: 'Wear aids all day' });
  s.appointments = [{ id: 'a_slt', patientId: 'p1', date: '2026-12-10', time: '09:00', status: 'scheduled', observers: [] },
    { id: 'a_aud', patientId: 'p1', date: '2026-12-11', time: '09:00', status: 'scheduled', observers: [], clinicianId: 'u_aud', deptId: 'dep_aud' }];
  const u = (id) => s.users.find((x) => x.id === id);
  // Both read everything for Ava.
  const sam = Sync.viewFor(u('u_ther'), s), kiran = Sync.viewFor(u('u_aud'), s);
  assert.deepStrictEqual(sam.evaluations.map((x) => x.id), ['ev1']);
  assert.deepStrictEqual(kiran.goals.map((x) => x.id).sort(), ['g1', 'g_aud']);
  assert.ok(!kiran.appointments.find((a) => a.id === 'a_slt').busy);
  // Owners: legacy speech goal -> speech therapy; department records -> their department.
  assert.strictEqual(L.recordDept(s, 'goals', s.goals[0]), 'dep_slt');
  assert.strictEqual(L.recordDept(s, 'appointments', s.appointments[1]), 'dep_aud');
  assert.strictEqual(L.recordDept(s, 'logs', { id: 'l', appointmentId: 'a_aud' }), 'dep_aud');
  // Sam cannot change audiology's report, goal or session; Kiran cannot change speech therapy's.
  const r = Sync.applyFrom(u('u_ther'), s, [
    { c: 'evaluations', id: 'ev1', v: Object.assign({}, s.evaluations[0], { status: 'draft' }) },
    { c: 'goals', id: 'g_aud', v: Object.assign({}, s.goals[1], { title: 'Changed' }) },
    { c: 'logs', id: 'l_x', v: { id: 'l_x', patientId: 'p1', appointmentId: 'a_aud', date: '2026-12-11', entries: [] } },
    { c: 'goals', id: 'g1', v: { id: 'g1', patientId: 'p1', title: 'Mine' } },
    { c: 'goals', id: 'g_new', v: { id: 'g_new', patientId: 'p1', deptId: 'dep_slt', area: 'Articulation', title: 'New' } }
  ]);
  assert.deepStrictEqual(r.rejected.map((x) => x.i), [0, 1, 2]);
  assert.match(r.rejected[0].reason, /Read only: Audiology/);
  const k = Sync.applyFrom(u('u_aud'), s, [
    { c: 'goals', id: 'g1', v: { id: 'g1', patientId: 'p1', title: 'Theirs' } },
    { c: 'appointments', id: 'a_slt', del: true },
    { c: 'goals', id: 'g_aud', v: Object.assign({}, s.goals[1], { title: 'Wear aids 10 h a day' }) }
  ]);
  assert.deepStrictEqual(k.rejected.map((x) => x.i), [0, 1]);
  // Anyone on the case may cancel an upcoming session when consent to treatment is withdrawn, and answer an invitation.
  s.appointments[0].observers = [{ userId: 'u_aud', role: 'Co-treat', status: 'invited' }];
  const c = Sync.applyFrom(u('u_aud'), s, [
    { c: 'appointments', id: 'a_slt', v: Object.assign({}, s.appointments[0], { observers: [{ userId: 'u_aud', role: 'Co-treat', status: 'accepted' }] }) }
  ]);
  assert.strictEqual(c.applied, 1);
  const w = Sync.applyFrom(u('u_ther'), s, [
    { c: 'appointments', id: 'a_aud', v: Object.assign({}, s.appointments[1], { status: 'cancelled', cancelReason: 'Consent to treatment withdrawn' }) },
    { c: 'appointments', id: 'a_aud', v: Object.assign({}, s.appointments[1], { status: 'scheduled', time: '10:00' }) }
  ]);
  assert.deepStrictEqual(w.rejected.map((x) => x.i), [1]);
  // The front desk still books and checks in any department's sessions; the director reads everything and changes nothing.
  assert.strictEqual(L.canEditRecord(u('u_desk'), s, 'appointments', s.appointments[1]), true);
  assert.strictEqual(L.canEditRecord(u('u_desk'), s, 'goals', s.goals[1]), false);
  assert.strictEqual(L.canEditRecord(u('u_lead'), s, 'goals', s.goals[1]), false);
  assert.strictEqual(L.canEditRecord(u('u_admin'), s, 'appointments', s.appointments[1]), false);
});

test('record sharing: "whole clinic" lets every department open any patient; students keep to their cases', () => {
  const s = clinic();
  const u = (id) => s.users.find((x) => x.id === id);
  assert.ok(!Sync.visiblePatients(u('u_aud'), s).p1);
  s.settings.recordSharing = 'clinic';
  assert.ok(Sync.visiblePatients(u('u_aud'), s).p1);
  s.users.push({ id: 'u_stu', name: 'Asha', role: 'student', deptId: 'dep_aud' });
  assert.ok(!Sync.visiblePatients(u('u_stu'), s).p1);
  // Still read only for audiology.
  assert.strictEqual(L.canEditRecord(u('u_aud'), s, 'goals', s.goals[0]), false);
});

test('the director oversees the front desk but does not do its work', () => {
  const s = clinic();
  const lead = s.users.find((u) => u.id === 'u_lead'), desk = s.users.find((u) => u.id === 'u_desk');
  s.appointments = [{ id: 'a1', patientId: 'p1', date: '2026-12-10', time: '09:00', status: 'attended', observers: [] }];
  const register = { c: 'patients', id: 'p9', v: { id: 'p9', name: 'New', status: 'registered' } };
  const ask = { c: 'patients', id: 'p8', v: { id: 'p8', name: 'Asked for', status: 'requested' } };
  const book = { c: 'appointments', id: 'a2', v: { id: 'a2', patientId: 'p1', date: '2026-12-11', time: '10:00', status: 'scheduled', observers: [] } };
  const pay = { c: 'appointments', id: 'a1', v: Object.assign({}, s.appointments[0], { payment: { amount: 1200, status: 'paid' }, checkedInAt: '2026-12-10T09:01:00Z' }) };
  const consent = { c: 'consents', id: 'c9', v: { id: 'c9', patientId: 'p1', purpose: 'treatment', action: 'grant' } };
  assert.match(Sync.checkWrite(lead, register, s), /front desk registers/);
  assert.match(Sync.checkWrite(lead, book, s), /front desk books/);
  assert.match(Sync.checkWrite(lead, pay, s), /checks patients in/);
  assert.match(Sync.checkWrite(lead, consent, s), /front desk or the clinician/);
  assert.strictEqual(Sync.checkWrite(lead, ask, s), '', 'the director can ask for a patient');
  for (const op of [register, book, pay, consent]) assert.strictEqual(Sync.checkWrite(desk, op, s), '', 'the front desk does it: ' + op.c);
  // The deletion test's made-up patient is the Administrator's to create and erase.
  const admin = s.users.find((u) => u.id === 'u_admin');
  assert.strictEqual(Sync.checkWrite(admin, { c: 'patients', id: 'pt', v: { id: 'pt', name: 'Test', status: 'discharged', deletionTest: true } }, s), '');
  s.patients.push({ id: 'pt', name: 'Test', status: 'discharged', deletionTest: true });
  assert.strictEqual(Sync.checkWrite(admin, { c: 'goals', id: 'gt', v: { id: 'gt', patientId: 'pt', title: 'Test' } }, s), '');
  assert.strictEqual(Sync.checkWrite(admin, { c: 'patients', id: 'pt', del: true }, s), '');
});

test('case codes: letters of the department the patient first came to, one number across the clinic', () => {
  const s = clinic();
  assert.strictEqual(L.caseCode(2026, 7, L.deptCodeOf(s.departments, 'dep_aud')), 'AUD-26-007');
  assert.strictEqual(L.deptCodeOf(s.departments, 'dep_slt'), 'SLT');
  assert.strictEqual(L.deptCodeOf(s.departments, 'dep_dx'), 'SLT', 'speech diagnostics is lettered as speech');
  assert.strictEqual(L.deptCodeOf(s.departments, 'nope'), 'TJS');
  // Older patients: where they came first is worked out from their earliest department.
  s.episodes.push({ id: 'e_aud', patientId: 'p2', deptId: 'dep_aud', status: 'active', openedAt: '2026-01-01' });
  const p2 = s.patients.find((p) => p.id === 'p2'); delete p2.firstDeptId;
  assert.strictEqual(L.firstDeptOf(s, p2), 'dep_aud');
  assert.strictEqual(L.firstDeptOf(s, { id: 'px', firstDeptId: 'dep_ot' }), 'dep_ot');
  const r = L.requestNewPatient(s, { name: 'Asked', toDeptId: 'dep_aud', reason: 'x' }, s.users.find((u) => u.id === 'u_lead'));
  assert.strictEqual(r.patient.firstDeptId, 'dep_aud'); assert.strictEqual(r.patient.caseCode, '', 'a code only when registered');
});

test('on the clinic server the front desk, clinicians and department heads can register new patients', () => {
  const s = clinic();
  const U = (id) => s.users.find((u) => u.id === id);
  const reg = (user, pid, extra, deptId) => Sync.applyFrom(U(user), s, [
    { c: 'patients', id: pid, v: Object.assign({ id: pid, name: 'New ' + pid, status: 'registered' }, extra) },
    { c: 'episodes', id: 'e_' + pid, v: { id: 'e_' + pid, patientId: pid, deptId: deptId, status: 'waiting' } },
    { c: 'consents', id: 'c_' + pid, v: { id: 'c_' + pid, patientId: pid, purpose: 'treatment', action: 'grant' } }]);
  assert.deepStrictEqual(reg('u_desk', 'n1', {}, 'dep_aud').rejected, []);
  assert.deepStrictEqual(reg('u_audhead', 'n2', {}, 'dep_aud').rejected, []);
  assert.strictEqual(reg('u_audhead', 'n3', {}, 'dep_slt').rejected.length, 2, 'not into another department');
  assert.deepStrictEqual(reg('u_ther', 'n4', { status: 'active', assignedTo: 'u_ther' }, 'dep_slt').rejected, []);
  assert.strictEqual(reg('u_ther', 'n5', { status: 'active', assignedTo: 'u_aud' }, 'dep_slt').rejected[0].i, 0, 'a therapist registers for themselves');
});

test('audiogram: masked and no-response points keep their level and do not count as thresholds', () => {
  const ag = { R: { air: { 500: 40, 1000: 50, 2000: 60 }, bone: { 500: 20 }, nr: { 4000: 110 }, nrB: { 1000: true }, mask: { air: { 1000: true }, bone: { 500: true } } }, L: { air: {}, bone: {} } };
  assert.strictEqual(L.audiogramSummary(ag).R.pta, 67.5);
  assert.deepStrictEqual(L.airBoneGaps(ag).R, [20, null, null, null]);
});

test('speech audiometry: ratings, PTA agreement, dynamic range and WRS level', () => {
  assert.strictEqual(L.wrsRating(92), 'Excellent');
  assert.strictEqual(L.wrsRating(80), 'Good');
  assert.strictEqual(L.wrsRating(40), 'Very poor');
  const ag = { R: { air: { 500: 40, 1000: 45, 2000: 50 } }, L: { air: { 500: 20, 1000: 20, 2000: 20 } } };
  const c = L.speechChecks({ srt: { R: 45, L: 40 }, wrs: { R: 84 }, wrsLevel: { R: 65 }, ucl: { R: 60 }, mcl: { R: 70 } }, ag);
  assert.strictEqual(c.R.pta3, 45);
  assert.strictEqual(c.R.dr, 15);
  assert.strictEqual(c.R.rating, 'Good');
  assert.ok(c.flags.some((f) => /Left: SRT 40 vs PTA 20/.test(f)));
  assert.ok(!c.flags.some((f) => /Right: SRT/.test(f)));
  assert.ok(c.flags.some((f) => /Right: WRS presented 20 dB above SRT/.test(f)));
  assert.ok(c.flags.some((f) => /Right: MCL is not below UCL/.test(f)));
  assert.ok(c.flags.some((f) => /Right: dynamic range 15 dB/.test(f)));
  const m = L.speechChecks({ srt: { R: 90, L: 30 }, srtMask: { R: '', L: '' } });
  assert.ok(m.flags.some((f) => /Right: .*Masking needed/.test(f)));
  assert.strictEqual(L.evaluationSummary({ template: 'aud-speech', data: { srt: { R: 45, L: '' }, wrs: { R: 84, L: 96 } } }), 'R: SRT 45, WRS 84% · L: WRS 96%');
  assert.ok(L.TEMPLATES['aud-pta'].sections.some((s) => s.fields.some((f) => f.k === 'srt')));
});

test('audiology and doctors work in visits; therapy in sessions', function () {
  const depts = [{ id: 'a', discipline: 'audiology' }, { id: 'm', discipline: 'medical' }, { id: 's', discipline: 'slp' }, { id: 'o', discipline: 'ot' }];
  assert.equal(L.countsVisits(depts[0]), true);
  assert.equal(L.countsVisits(depts[1]), true);
  assert.equal(L.countsVisits(depts[2]), false);
  assert.equal(L.countsVisits(null), false);
  assert.equal(L.worksInVisits({ deptId: 'a' }, depts), true);
  assert.equal(L.worksInVisits({ deptId: 'o' }, depts), false);
  assert.equal(L.worksInVisits({ treatsIn: 'm' }, depts), true, 'a practising director treating in a medical department');
  assert.equal(L.worksInVisits({}, depts), false);
});
