// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
// Visit notes behind every attended visit, discharge summaries, and discharged patients staying visible.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('../js/logic.js');

function demo() {
  const mem = { 'tjs-workspace': 'demo' };
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }, key: () => null, length: 0 };
  const win = { localStorage: storage, sessionStorage: storage, document: { querySelector: () => null }, crypto: require('crypto').webcrypto, location: { reload() {} } };
  win.window = win;
  const ctx = vm.createContext(Object.assign(win, { TextEncoder, TextDecoder, btoa, atob, console, Blob }));
  ['js/logic.js', 'js/sync.js', 'js/consent.js', 'js/store.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx));
  return ctx.Store.state;
}

test('demo: attended visits have notes, except the audiologist\'s latest two left to write', () => {
  const st = demo();
  const noNote = st.appointments.filter((a) => a.status === 'attended' && !st.logs.some((l) => l.appointmentId === a.id));
  assert.ok(noNote.length <= 2, noNote.length + ' attended visits without a note');
  assert.ok(noNote.every((a) => a.deptId === 'dep_aud' && a.clinicianId === 'u_aud'));
  const arjunAud = st.logs.filter((l) => l.patientId === 'p_arjun' && l.deptId === 'dep_aud');
  assert.ok(arjunAud.length > 3 && arjunAud.every((l) => l.done && l.notes && l.plan));
  const arjun = st.episodes.find((e) => e.patientId === 'p_arjun' && e.deptId === 'dep_aud');
  assert.doesNotMatch(arjun.origin.label, /^Audiology/, 'audiology did not refer the patient to itself');
  assert.ok(st.episodes.filter((e) => e.patientId.startsWith('p_past_')).every((e) => e.closeNote));
});

test('discharge keeps a reason and summary; reopening keeps them on the record', () => {
  const s = { patients: [{ id: 'p1', name: 'A', status: 'registered' }], departments: [{ id: 'd1', name: 'Audiology', discipline: 'audiology' }],
    episodes: [{ id: 'e1', patientId: 'p1', deptId: 'd1', status: 'active', assignedTo: 'u1' }] };
  const r = L.closeEpisode(s, 'e1', { reason: 'Goals met', note: 'Fitted and confident.' });
  assert.strictEqual(r.episode.status, 'discharged');
  assert.strictEqual(r.episode.closeNote, 'Fitted and confident.');
  // The store passes the signed-in user last; a user object is not mistaken for the options.
  assert.strictEqual(L.closeEpisode(s, 'e1', { id: 'u1', role: 'therapist' }).episode.status, 'active');
  assert.strictEqual(s.episodes[0].closeReason, 'Goals met');
});

test('a department that books its own patient is not shown as referring them', () => {
  const s = { patients: [{ id: 'p1', name: 'A', status: 'registered' }], departments: [{ id: 'd1', name: 'Audiology', discipline: 'audiology', active: true }], episodes: [], referrals: [] };
  const r = L.admitToDept(s, { patientId: 'p1', deptId: 'd1', source: 'direct' }, { id: 'u1', name: 'Dr. Rao', role: 'supervisor', deptId: 'd1' });
  assert.strictEqual(r.episode.origin.label, 'Booked directly by Audiology (Dr. Rao)');
});

test('discharged patients stay visible to the clinicians who cared for them', () => {
  const eps = [{ patientId: 'p1', deptId: 'd1', status: 'discharged', assignedTo: 'u1' }];
  const p = { id: 'p1', status: 'registered' };
  assert.ok(L.canSeePatient({ id: 'u1', role: 'therapist', deptId: 'd1' }, p, {}, eps));
  assert.ok(L.canSeePatient({ id: 'u1', role: 'diagnostician', deptId: 'd1' }, p, {}, eps));
  assert.ok(!L.canSeePatient({ id: 'u2', role: 'therapist', deptId: 'd1' }, p, {}, eps), 'others still need to have been involved');
});
