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
  assert.match(Sync.checkWrite(desk, { c: 'patients', id: 'p1', del: true }, s), /front desk/);
  assert.match(Sync.checkWrite(desk, { c: 'departments', id: 'd9', v: { id: 'd9' } }, s), /organisation lead/);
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
  // A department head is not the organisation lead: accounts and departments stay with the lead.
  assert.match(Sync.checkWrite(head, { c: 'users', id: 'u_x', v: { id: 'u_x' } }, s), /supervisor/);
  assert.strictEqual(Sync.checkWrite(s.users[0], { c: 'departments', id: 'd9', v: { id: 'd9' } }, s), '');
});
