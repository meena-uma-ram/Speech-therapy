// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
/*
 * Sync rules shared by the browser and the clinic server: record-level changes, who sees what, who may change what.
 * Pure functions with no DOM or storage access, so they can be unit-tested in Node.
 */
(function (root) {
  'use strict';
  const L = typeof module !== 'undefined' && module.exports ? require('./logic.js') : root.Logic;

  // Per-device display preferences: never sent to the server.
  const LOCAL_SETTINGS = ['currentUserId', 'hideNames', 'scheduleView', 'branchView'];
  // Settings anyone may change (the rest are clinic-wide and belong to supervisors).
  const SHARED_SETTINGS = ['nextCaseNo', 'lastRetentionRun'];
  const MAPS = ['settings', 'packed'];
  const SECRET = ['pwHash', 'pwSalt'];
  const LINKED = ['goals', 'logs', 'assessments', 'referrals', 'documents', 'reminders', 'consents', 'letters', 'episodes', 'devices', 'fittings', 'evaluations', 'diary'];
  // What the front desk may read for a patient: where they are in the clinic and their consent, never clinical records.
  const FRONT_DESK = ['referrals', 'episodes', 'consents'];
  const AUDIT_MAX = 5000;

  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /*
   * Changes between two states, one per record: {c, id, v} upserts, {c, id, del} deletes,
   * {c, k, v} / {c, k, del} for keyed maps (settings, packed), {c, v} for other top-level values.
   */
  function diff(base, next) {
    const ops = [];
    base = base || {};
    Object.keys(next).forEach(function (c) {
      const a = base[c], b = next[c];
      if (Array.isArray(b)) {
        const old = {}, seen = {};
        (Array.isArray(a) ? a : []).forEach(function (x) { if (x && x.id) old[x.id] = x; });
        b.forEach(function (x) {
          if (!x || !x.id) return;
          seen[x.id] = true;
          if (!old[x.id] || !same(old[x.id], x)) ops.push({ c: c, id: x.id, v: clone(x) });
        });
        Object.keys(old).forEach(function (id) { if (!seen[id]) ops.push({ c: c, id: id, del: true }); });
      } else if (MAPS.indexOf(c) >= 0) {
        const ao = a || {}, bo = b || {};
        Object.keys(Object.assign({}, ao, bo)).forEach(function (k) {
          if (c === 'settings' && LOCAL_SETTINGS.indexOf(k) >= 0) return;
          if (!(k in bo)) ops.push({ c: c, k: k, del: true });
          else if (!same(ao[k], bo[k])) ops.push({ c: c, k: k, v: clone(bo[k]) });
        });
      } else if (!same(a, b)) ops.push({ c: c, v: clone(b) });
    });
    return ops;
  }

  /* Records sync by id. Older access-log entries had none: give them one that every copy works out the same way. */
  function ensureIds(state) {
    (state.audit || []).forEach(function (e, i) { if (!e.id) e.id = 'aud_' + String(e.at || '').replace(/\D/g, '') + '_' + i; });
    return state;
  }

  /*
   * Departments arrived after the first releases. Give older data the two speech departments, put existing clinicians in
   * them (supervisors stay organisation-wide) and open an episode for every patient. Safe to run more than once.
   */
  function migrateDepartments(state) {
    ['departments', 'episodes', 'devices', 'fittings', 'evaluations', 'services', 'registers', 'timeclock', 'intakes', 'diary', 'branches', 'hr', 'prefs'].forEach(function (k) { if (!Array.isArray(state[k])) state[k] = []; });
    if (!state.departments.length) state.departments = clone(L.DEFAULT_DEPARTMENTS);
    const has = {};
    state.departments.forEach(function (d) { has[d.id] = true; });
    (state.users || []).forEach(function (u) {
      if (u.deptId !== undefined) return;
      if (u.role === 'diagnostician' && has.dep_dx) u.deptId = 'dep_dx';
      else if ((u.role === 'therapist' || u.role === 'student') && has.dep_slt) u.deptId = 'dep_slt';
      else u.deptId = '';
    });
    (state.patients || []).forEach(function (p) {
      L.legacyEpisodes(p, state.episodes).forEach(function (e) { state.episodes.push(e); });
    });
    // Where each patient first came (shown, filtered and counted; the case code letters already say it for new patients).
    (state.patients || []).forEach(function (p) { if (!p.firstDeptId) { const f = L.firstDeptOf(state, p); if (f) p.firstDeptId = f; } });
    // Materials from before departments were the speech therapy department's.
    (state.materials || []).forEach(function (m) { if (m.deptId === undefined) m.deptId = has.dep_slt ? 'dep_slt' : ''; });
    return state;
  }

  /* Apply changes in place. Last writer wins per record. */
  function apply(state, ops) {
    ops.forEach(function (op) { applyOne(state, op); });
    return state;
  }
  function applyOne(state, op) {
    if (op.id !== undefined) {
      const list = Array.isArray(state[op.c]) ? state[op.c] : (state[op.c] = []);
      const i = list.findIndex(function (x) { return x.id === op.id; });
      if (op.del) { if (i >= 0) list.splice(i, 1); }
      else if (i >= 0) list[i] = clone(op.v);
      else list.push(clone(op.v));
    } else if (op.k !== undefined) {
      const m = state[op.c] || (state[op.c] = {});
      if (op.del) delete m[op.k]; else m[op.k] = clone(op.v);
    } else state[op.c] = clone(op.v);
  }

  /* ---------- who sees what ---------- */

  // Covering or being invited to a session opens that patient (as in the app, plus pending invitations so they can be answered).
  function grantsFor(user, s) {
    const g = {};
    (s.appointments || []).forEach(function (a) {
      if (a.coverBy === user.id || (a.observers || []).some(function (o) { return o.userId === user.id && o.status !== 'declined'; })) g[a.patientId] = true;
    });
    return g;
  }

  function visiblePatients(user, s) {
    const g = grantsFor(user, s), out = {};
    const sharing = (s.settings || {}).recordSharing;
    (s.patients || []).forEach(function (p) { if (L.canSeePatient(user, p, g, s.episodes, sharing)) out[p.id] = true; });
    return out;
  }

  function clinicianOf(a, patientsById) { return a.clinicianId || L.clinicianFor(a, patientsById[a.patientId]); }

  function isAttendee(e, uid) { return e.createdBy === uid || (e.attendees || []).indexOf(uid) >= 0; }

  /* Can this user see the full record? (Some records are shown as "busy" stubs otherwise.) */
  function canRead(user, c, rec, s, vis) {
    if (L.isOrgLead(user)) return true;
    // A person's own menu and tabs: theirs alone.
    if (c === 'prefs') return rec.userId === user.id;
    // Staff files: HR, and the person themselves (HR's private notes are taken out in viewFor).
    if (c === 'hr') return user.role === 'hr' || rec.userId === user.id;
    // HR sees everyone's leave and time records (for balances and payroll), and never a patient.
    if (user.role === 'hr' && (c === 'leave' || c === 'timeclock')) return true;
    vis = vis || visiblePatients(user, s);
    if (user.role === 'admin' && LINKED.indexOf(c) >= 0 && FRONT_DESK.indexOf(c) < 0) return false;
    switch (c) {
      case 'patients': return !!vis[rec.id];
      // An invitation that was declined no longer opens the session (nor the patient): the person sees it as busy.
      case 'appointments': return !!vis[rec.patientId] || rec.coverBy === user.id || (rec.observers || []).some(function (o) { return o.userId === user.id && o.status !== 'declined'; });
      case 'messages': return rec.to === user.id || rec.from === user.id;
      case 'leave': return rec.userId === user.id || L.handlesLeaveOf(s, user, rec.userId);
      case 'events': return isAttendee(rec, user.id);
      case 'audit': case 'deletionReceipts': return false;
      // Files not yet filed under a patient: the person who added them (and supervisors).
      case 'attachments': return rec.patientId ? !!vis[rec.patientId] && user.role !== 'admin' : rec.addedBy === user.id;
      case 'users': case 'departments': case 'services': case 'branches': return true;
      // A person's register: them and their supervisor. A department's monthly register: its supervisor and the director.
      case 'registers': return rec.scope === 'dept' ? (L.isDeptHead(user) && rec.deptId === user.deptId) : rec.userId === user.id || L.registerReviewers(s, rec).indexOf(user.id) >= 0;
      case 'materials': return L.canSeeMaterial(user, rec);
      // Time in and out: the person, and whoever answers their leave (their department's supervisor; the director for supervisors).
      case 'timeclock': return rec.userId === user.id || L.handlesLeaveOf(s, user, rec.userId);
      // Online requests and pre-visit answers: the front desk handles them; once registered, everyone caring for the patient reads them.
      case 'intakes': return user.role === 'admin' || (!!rec.patientId && !!vis[rec.patientId]);
      default: return LINKED.indexOf(c) >= 0 ? !!vis[rec.patientId] : false;
    }
  }

  /* Enough for a team calendar, nothing about the patient or the reason for leave. */
  function stub(c, rec, s, pm) {
    if (c === 'appointments') {
      return { id: rec.id, date: rec.date, time: rec.time, duration: rec.duration, status: rec.status, room: rec.room || '', busy: true, deptId: L.apptDept(s, rec),
        clinicianId: clinicianOf(rec, pm), coverBy: rec.coverBy || '', coverNeeded: !!rec.coverNeeded,
        observers: (rec.observers || []).map(function (o) { return { userId: o.userId, role: o.role, status: o.status }; }) };
    }
    if (c === 'leave') return { id: rec.id, userId: rec.userId, from: rec.from, to: rec.to, status: rec.status, busy: true };
    if (c === 'events') return { id: rec.id, date: rec.date, time: rec.time, duration: rec.duration, attendees: (rec.attendees || []).slice(), createdBy: rec.createdBy, busy: true };
    return null;
  }

  function publicUser(u) {
    const x = clone(u);
    SECRET.forEach(function (k) { delete x[k]; });
    x.hasPassword = !!u.pwHash;
    return x;
  }

  /* A patient as the front desk sees it: registration details, no clinical notes. */
  function frontDeskPatient(p) {
    const x = clone(p);
    L.CLINICAL_PATIENT_FIELDS.forEach(function (k) { delete x[k]; });
    return x;
  }

  /* A person's own staff file, without HR's private notes. */
  function ownStaffFile(h) {
    const x = clone(h);
    delete x.notes;
    return x;
  }

  /* What the server sends to one signed-in person. */
  function viewFor(user, s) {
    const out = {}, vis = visiblePatients(user, s), pm = {};
    (s.patients || []).forEach(function (p) { pm[p.id] = p; });
    Object.keys(s).forEach(function (c) {
      const v = s[c];
      if (c === 'users') out.users = v.map(publicUser);
      else if (Array.isArray(v)) {
        out[c] = [];
        v.forEach(function (rec) {
          if (canRead(user, c, rec, s, vis)) out[c].push(c === 'patients' && user.role === 'admin' ? frontDeskPatient(rec) : c === 'hr' && !L.seesHr(user) ? ownStaffFile(rec) : clone(rec));
          else { const st = stub(c, rec, s, pm); if (st) out[c].push(st); }
        });
      } else out[c] = clone(v);
    });
    return out;
  }

  /* ---------- who may change what ---------- */

  function find(s, c, id) { return (s[c] || []).find(function (x) { return x.id === id; }); }

  function ownerReason(s, c, rec) {
    const d = L.deptOf(s.departments, L.recordDept(s, c, rec));
    return 'Read only: ' + (d ? d.name : 'another department') + ' keeps this record';
  }
  /* Keys that differ between two versions of a record. */
  function changedKeys(a, b) {
    return Object.keys(Object.assign({}, a, b)).filter(function (k) { return !same(a[k], b[k]); });
  }
  /*
   * Changes to another department's session that anyone involved may make: cancelling an upcoming session when
   * consent to treatment is withdrawn, and answering an invitation to observe or co-treat.
   */
  function sharedCareException(user, op, old) {
    if (op.c !== 'appointments' || !old || op.del || !op.v) return false;
    const keys = changedKeys(old, op.v);
    if (old.status === 'scheduled' && op.v.status === 'cancelled' && keys.every(function (k) { return k === 'status' || k === 'cancelReason'; })) return true;
    return keys.length === 1 && keys[0] === 'observers' && (old.observers || []).some(function (o) { return o.userId === user.id; });
  }

  /*
   * A new patient is not visible to anyone yet, so registering one is checked on its own: the front desk and clinical
   * staff register (a therapist only for themselves or unassigned; students never), and a new patient's first episode
   * goes to the person's own department (the front desk sends patients to any department).
   */
  function newRecordOk(user, op, s) {
    const v = op.v || {};
    if (op.c === 'patients') return user.role !== 'student' && (user.role !== 'therapist' || !v.assignedTo || v.assignedTo === user.id);
    if (op.c === 'episodes') return user.role === 'admin' || (!!user.deptId && v.deptId === user.deptId && user.role !== 'student');
    if (op.c === 'intakes') return user.role === 'admin';
    return false;
  }

  /*
   * The director oversees the front desk but does not do its work: registering patients (asking for one is fine), booking
   * sessions, check-in, payments and taking consent. The deletion test's made-up patient is exempt.
   */
  function directorDeskWork(op, old, s) {
    const rec = op.v || old || {};
    const pid = op.c === 'patients' ? rec.id : rec.patientId;
    const pat = find(s, 'patients', pid) || (op.c === 'patients' ? rec : null);
    if (pat && pat.deletionTest) return '';
    if (op.c === 'patients' && !op.del && rec.status !== 'requested' && (!old || old.status === 'requested')) return 'The front desk registers patients. As director you can ask for one.';
    if (op.c === 'appointments' && !op.del) {
      if (!old) return 'The front desk books sessions, and clinicians book their own.';
      if (!same(old.payment, op.v.payment) || (old.checkedInAt || '') !== (op.v.checkedInAt || '')) return 'The front desk checks patients in and records payments.';
    }
    if (op.c === 'consents' && !old && !op.del) return 'Consent is recorded with the family, by the front desk or the clinician.';
    return '';
  }

  /* Returns '' if allowed, otherwise the reason. Checked against the server's full state before each change is applied. */
  function checkWrite(user, op, s) {
    const lead = L.isOrgLead(user);
    if (op.id !== undefined) {
      const old = find(s, op.c, op.id);
      if (old && old.busy) return 'Placeholder record';
      if (!op.del && op.v && op.v.busy) return 'Placeholder record';
      if (!op.del && (!op.v || op.v.id !== op.id)) return 'Malformed change';
      // The consent ledger is append-only: entries are added, never changed. Only erasure (a supervisor) removes them.
      if (op.c === 'consents' && old && !op.del) return 'Consent records cannot be changed; record a new decision instead';
      if (op.c === 'consents' && op.del && !lead) return 'Only a supervisor can erase consent records';
      if (op.c === 'users') {
        if (op.del && op.id === user.id) return 'You cannot delete your own account';
        // Department supervisors manage their own clinicians and students; the director manages everyone.
        if (old && !L.canManageAccount(user, old)) return 'Only the director or this department\u2019s supervisor can change this account';
        if (!op.del && !L.canManageAccount(user, op.v)) return 'You can add clinicians and students to your own department only';
        return '';
      }
      // The director oversees departments but does not run them: answering referrals, allotting and reviewing are the
      // department supervisor's (the director still registers, edits accounts and departments, and erases).
      if (lead && old && !op.del && op.v) {
        if ((op.c === 'episodes' || op.c === 'referrals') && (old.status !== op.v.status || (old.assignedTo || '') !== (op.v.assignedTo || ''))) return 'The department\u2019s supervisor does this, not the director';
        if (op.c === 'documents' && old.status !== op.v.status && ['approved', 'returned'].indexOf(op.v.status) >= 0) return 'The department\u2019s supervisor reviews students\u2019 work';
      }
      if (lead) return directorDeskWork(op, old, s);
      if (op.c === 'departments') return 'Only the organisation lead can change departments';
      if (op.c === 'branches') return 'Only the director can change branches';
      if (op.c === 'hr') return user.role === 'hr' ? '' : 'Only HR or the director keeps staff files';
      if (op.c === 'prefs') return (old && old.userId !== user.id) || (!op.del && op.v.userId !== user.id) ? 'Only you change your own menu' : '';
      if (op.c === 'services') {
        const sv = op.v || old || {};
        return L.isDeptHead(user) && sv.deptId === user.deptId && (!old || old.deptId === user.deptId) ? '' : 'Each department\u2019s supervisor sets its own fees';
      }
      if (op.c === 'registers' && !op.del) {
        const reviewer = L.registerReviewers(s, op.v).indexOf(user.id) >= 0;
        const owner = op.v.scope === 'dept' ? L.isDeptHead(user) && op.v.deptId === user.deptId : op.v.userId === user.id;
        if (!owner && !reviewer) return 'Not your register';
        const from = (old && old.status) || 'draft', to = op.v.status || 'draft';
        if (['approved', 'returned'].indexOf(to) >= 0 && to !== from && !reviewer) return 'Only the reviewer approves or returns a register';
        if (owner && !reviewer && ['draft', 'submitted', 'returned'].indexOf(to) < 0) return 'Only the reviewer approves or returns a register';
      }
      if (op.c === 'deletionReceipts') return 'Only a supervisor can erase records';
      // Only the person times themselves in and out (and corrects it, with a reason kept in the record). Nobody deletes a day.
      if (op.c === 'timeclock') {
        if (op.del) return 'Time records cannot be deleted';
        if ((old && old.userId !== user.id) || op.v.userId !== user.id) return 'Only the person themselves records their time';
        return '';
      }
      if (op.c === 'intakes' && op.del) return 'Online requests are closed, not deleted';
      // Erasing a patient is the director's alone, so every erasure leaves a deletion receipt.
      if (op.c === 'patients' && op.del) return 'Only the director can erase a patient record';
      if (user.role === 'admin' && op.del && ['patients', 'consents', 'episodes', 'referrals'].indexOf(op.c) >= 0) return 'The front desk cannot delete records';
      if (op.c === 'audit') return old || op.del ? 'The access log cannot be changed' : '';
      // Changing a record needs access to it as it stands (so it can be handed on, e.g. referred); adding one needs access to the new record.
      if (old && !canRead(user, op.c, old, s)) return 'No access to this record';
      if (!old && !op.del && !canRead(user, op.c, op.v, s) && !newRecordOk(user, op, s)) return 'You would not have access to this record';
      // Shared care record: other departments read this record, but only its own department changes it.
      if (L.DEPT_OWNED.indexOf(op.c) >= 0 && !sharedCareException(user, op, old)) {
        if (old && !L.canEditRecord(user, s, op.c, old)) return ownerReason(s, op.c, old);
        if (!op.del && !L.canEditRecord(user, s, op.c, op.v)) return ownerReason(s, op.c, op.v);
      }
      if (op.c === 'messages' && !old && op.v.from !== user.id) return 'Messages must come from you';
      if (op.c === 'leave' && !op.del && op.v.userId !== user.id && !L.handlesLeaveOf(s, user, op.v.userId)) return 'You can only enter your own leave';
      // Nobody approves their own leave: only the person's supervisor (or the director for supervisors) answers it.
      if (op.c === 'leave' && !op.del && !L.handlesLeaveOf(s, user, op.v.userId)) {
        const from = (old && old.status) || 'requested', to = op.v.status || 'requested';
        if (to !== from && (from === 'requested' || from === 'declined' || to === 'declined')) return 'Only your supervisor can approve leave';
      }
      if (op.c === 'events' && ((old && old.createdBy !== user.id) || (!op.del && op.v.createdBy !== user.id))) return 'Only the organiser can change this event';
      if (op.c === 'attachments' && !old && !op.del && op.v.addedBy !== user.id) return 'Files must be added by you';
      if (['patients', 'appointments', 'messages', 'leave', 'events', 'materials', 'attachments', 'registers', 'intakes'].concat(LINKED).indexOf(op.c) < 0) return 'Unknown record type';
      return '';
    }
    if (op.c === 'settings') {
      if (LOCAL_SETTINGS.indexOf(op.k) >= 0) return 'Per-device setting';
      return lead || SHARED_SETTINGS.indexOf(op.k) >= 0 ? '' : 'Only a supervisor can change clinic settings';
    }
    if (op.c === 'packed') return '';
    return lead ? '' : 'Only a supervisor can change this';
  }

  /*
   * Apply a batch from one person to the server's full state. Allowed changes are applied in order,
   * so a new patient and its goals can arrive together. Returns { applied, rejected:[{i, c, reason}], erased:[patient ids] }.
   */
  function applyFrom(user, s, ops) {
    const rejected = [], erased = [];
    let applied = 0;
    ops.forEach(function (op, i) {
      if (!op || typeof op.c !== 'string' || op.c === '__proto__' || op.c === 'constructor' || op.k === '__proto__') { rejected.push({ i: i, c: op && op.c, reason: 'Malformed change' }); return; }
      const why = checkWrite(user, op, s);
      if (why) { rejected.push({ i: i, c: op.c, reason: why }); return; }
      op = clone(op);
      if (op.c === 'users' && !op.del) {
        const old = find(s, 'users', op.id);
        delete op.v.hasPassword;
        // Passwords change only through the password endpoint; a supervisor may bring hashes in with a new account (restore, demo data).
        SECRET.forEach(function (k) { if (old) { if (old[k]) op.v[k] = old[k]; else delete op.v[k]; } });
      }
      if (op.c === 'audit' && !op.del) { op.v.userId = user.id; op.v.user = user.name; }
      if (op.c === 'settings' && op.k === 'nextCaseNo') op.v = Math.max(Number(op.v) || 0, Number(s.settings.nextCaseNo) || 0);
      if (op.c === 'patients' && op.del) erased.push(op.id);
      // The front desk never saw the clinical fields, so keep the ones already on file.
      if (op.c === 'patients' && !op.del && user.role === 'admin') {
        const old = find(s, 'patients', op.id);
        L.CLINICAL_PATIENT_FIELDS.forEach(function (k) { if (old && old[k] !== undefined) op.v[k] = old[k]; else delete op.v[k]; });
      }
      applyOne(s, op);
      applied++;
    });
    if (s.audit && s.audit.length > AUDIT_MAX) s.audit.splice(0, s.audit.length - AUDIT_MAX);
    return { applied: applied, rejected: rejected, erased: erased };
  }

  const api = {
    LOCAL_SETTINGS: LOCAL_SETTINGS, clone: clone, migrateDepartments: migrateDepartments, diff: diff, apply: apply, ensureIds: ensureIds, viewFor: viewFor, checkWrite: checkWrite,
    applyFrom: applyFrom, canRead: canRead, frontDeskPatient: frontDeskPatient, visiblePatients: visiblePatients, clinicianOf: clinicianOf, isAttendee: isAttendee, publicUser: publicUser
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sync = api;
})(typeof window !== 'undefined' ? window : this);
