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

test('the demo shows every department: staff, referrals in every state, devices and evaluations', () => {
  const { S } = boot('demo');
  const st = S.state;
  assert.strictEqual(st.departments.length, 11);
  assert.ok(st.users.some((u) => u.role === 'admin'));
  st.departments.forEach((d) => assert.ok(st.users.some((u) => u.deptId === d.id) || d.id === 'dep_pt', d.name + ' has staff'));
  const ids = new Set(st.patients.map((p) => p.id));
  st.episodes.forEach((e) => assert.ok(ids.has(e.patientId) && st.departments.some((d) => d.id === e.deptId), e.id));
  const states = new Set(st.referrals.filter((r) => r.toDeptId).map((r) => r.status));
  assert.deepStrictEqual([...states].sort(), ['accepted', 'declined', 'pending']);
  assert.ok(st.devices.some((d) => d.type === 'ci') && st.fittings.some((f) => (f.data.electrodes || []).length === 22));
  assert.ok(st.fittings.some((f) => f.source === 'bridge'));
  assert.ok(st.evaluations.some((e) => e.template === 'aud-pta'));
  // Every speech patient still has their speech episodes, and every new patient has consent on the ledger.
  assert.ok(st.episodes.some((e) => e.patientId === 'p_ava' && e.deptId === 'dep_slt'));
  st.patients.filter((p) => p.status !== 'requested').forEach((p) => assert.ok(st.consents.some((c) => c.patientId === p.id), p.id + ' consent'));
  assert.ok(st.patients.some((p) => p.status === 'requested'), 'a new-patient request is waiting');
  assert.ok(st.episodes.some((e) => e.status === 'desk'), 'an accepted request is waiting at the front desk');
});

test('demo: a director, a front desk, and a supervisor, clinician and student per department', () => {
  const { S } = boot('demo');
  const st = S.state;
  assert.strictEqual(st.users.filter((u) => u.role === 'admin').length, 1);
  assert.strictEqual(st.users.filter((u) => u.role === 'supervisor' && !u.deptId).length, 1);
  st.departments.forEach((d) => {
    const people = st.users.filter((u) => u.deptId === d.id);
    assert.strictEqual(people.filter((u) => u.role === 'supervisor').length, 1, d.name + ' supervisor');
    assert.ok(people.some((u) => u.role === 'therapist' || u.role === 'diagnostician'), d.name + ' clinician');
    assert.strictEqual(people.some((u) => u.role === 'student'), d.discipline !== 'medical', d.name + ' students');
  });
  // Every department keeps its own materials, and leave goes inside the department.
  st.departments.forEach((d) => assert.ok(st.materials.some((m) => m.deptId === d.id), d.name + ' materials'));
  const L = { approvers: (uid) => st.users.filter((u) => u.role === 'supervisor' && u.deptId === st.users.find((x) => x.id === uid).deptId).map((u) => u.id) };
  assert.strictEqual(L.approvers('u_aud').join(), 'u_audhead');
});

test('an older saved demo is rebuilt with every department; clinic data is never touched', () => {
  const mem = {};
  mem['speech-therapy-planner-v1-demo'] = JSON.stringify({ seeded: true, users: [{ id: 'u_sup', name: 'Old', role: 'supervisor' }], patients: [] });
  const { S } = boot('demo', mem);
  assert.strictEqual(S.state.departments.length, 11, 'old demo replaced');
  assert.ok(S.state.users.some((u) => u.role === 'admin'));
  const clinicMem = { 'speech-therapy-planner-v1': JSON.stringify({ users: [{ id: 'u1', name: 'Real', role: 'supervisor' }], patients: [{ id: 'p1', name: 'Real patient', status: 'active' }] }) };
  const c = boot('clinic', clinicMem);
  assert.strictEqual(c.S.state.patients[0].name, 'Real patient', 'clinic data kept');
});

test('several clinics on one browser: each starts empty, keeps its own accounts, and is listed by name', async () => {
  const a = boot('clinic');
  await a.S.createFirstSupervisor('Asha', 'asha@a.in', 'a-long-password', 'Clinic A');
  a.S.upsert('patients', { id: 'p_a', name: 'Patient of A', status: 'waiting' });
  a.S.save(); await a.S.flush();
  const b = boot('clinic-b7k2q9', a.mem);
  assert.strictEqual(b.S.state.users.length, 0, 'a new clinic starts empty');
  assert.strictEqual(b.S.state.patients.length, 0);
  await b.S.createFirstSupervisor('Bala', 'bala@b.in', 'b-long-password', 'Clinic B');
  b.S.save(); await b.S.flush();
  assert.ok(!b.S.rawStorage().includes('Patient of A'), "clinic B's storage holds nothing of clinic A");
  const a2 = boot('clinic', b.mem);
  assert.strictEqual(a2.S.state.users.map((u) => u.name).join(), 'Asha');
  await assert.rejects(a2.S.signIn('bala@b.in', 'b-long-password'), /./, "B's account does not open A");
  assert.strictEqual(a2.S.clinics().map((c) => c.name).sort().join(), 'Clinic A,Clinic B');
  assert.strictEqual(a2.S.clinics().find((c) => c.current).name, 'Clinic A');
});
