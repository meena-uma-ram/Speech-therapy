// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
/* Pure helpers with no DOM or storage access, so they can be unit-tested in Node. */
(function (root) {
  'use strict';

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function toISODate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function todayISO() { return toISODate(new Date()); }

  function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return toISODate(new Date(y, m - 1, d + n));
  }

  function formatDate(iso, opts) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, opts || {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });
  }

  function formatTime(hhmm) {
    if (!hhmm) return '';
    const [h, m] = hhmm.split(':').map(Number);
    const suffix = h >= 12 ? 'PM' : 'AM';
    return ((h + 11) % 12 + 1) + ':' + pad(m) + ' ' + suffix;
  }

  /* Accuracy as a whole percentage, or null when there were no trials. */
  function accuracy(correct, trials) {
    const t = Number(trials), c = Number(correct);
    if (!t || t <= 0 || isNaN(c)) return null;
    return Math.round(Math.min(Math.max(c, 0), t) / t * 100);
  }

  function age(dobISO, onISO) {
    if (!dobISO) return '';
    const [y, m, d] = dobISO.split('-').map(Number);
    const [ty, tm, td] = (onISO || todayISO()).split('-').map(Number);
    let years = ty - y;
    if (tm < m || (tm === m && td < d)) years--;
    return years;
  }

  /* One-line SMART goal statement assembled from its parts. */
  function smartStatement(goal) {
    const parts = [goal.specific];
    if (goal.measurable) parts.push(goal.measurable);
    if (goal.timeBound) parts.push('by ' + formatDate(goal.timeBound, { month: 'short', day: 'numeric', year: 'numeric' }));
    return parts.filter(Boolean).join(', ') + '.';
  }

  /* Accuracy history for one goal, oldest first: [{date, accuracy, trials, correct, progress}] */
  function goalSeries(goalId, logs) {
    const points = [];
    logs.forEach(function (log) {
      (log.entries || []).forEach(function (e) {
        if (e.goalId !== goalId) return;
        const acc = e.accuracy != null ? e.accuracy : accuracy(e.correct, e.trials);
        if (acc == null) return;
        points.push({ date: log.date, accuracy: acc, trials: e.trials, correct: e.correct, progress: e.progress, note: e.note });
      });
    });
    return points.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  /* Summary stats for a goal's series. Trend compares the last 3 sessions with the 3 before. */
  function goalStats(series, target) {
    if (!series.length) return { sessions: 0, latest: null, average: null, trend: 'none', metTarget: false };
    const vals = series.map(function (p) { return p.accuracy; });
    const avg = function (a) { return a.reduce(function (s, v) { return s + v; }, 0) / a.length; };
    const recent = vals.slice(-3), prior = vals.slice(-6, -3);
    let trend = 'steady';
    if (prior.length) {
      const diff = avg(recent) - avg(prior);
      trend = diff >= 5 ? 'up' : diff <= -5 ? 'down' : 'steady';
    } else if (vals.length >= 2) {
      const diff = vals[vals.length - 1] - vals[0];
      trend = diff >= 5 ? 'up' : diff <= -5 ? 'down' : 'steady';
    }
    const latest = vals[vals.length - 1];
    return {
      sessions: vals.length,
      latest: latest,
      average: Math.round(avg(vals)),
      trend: trend,
      metTarget: target != null && target !== '' && latest >= Number(target)
    };
  }

  /*
   * Materials needed across a set of appointments.
   * Returns [{material, sessions:[{appointment, patient}], count}] sorted by count desc then name.
   */
  function materialsForDay(appointments, goalsById, materialsById, patientsById) {
    const map = {};
    appointments.forEach(function (appt) {
      if (appt.status === 'cancelled') return;
      const seen = {};
      (appt.goalIds || []).forEach(function (gid) {
        const goal = goalsById[gid];
        if (!goal) return;
        (goal.materialIds || []).forEach(function (mid) {
          if (seen[mid] || !materialsById[mid]) return;
          seen[mid] = true;
          if (!map[mid]) map[mid] = { material: materialsById[mid], sessions: [] };
          map[mid].sessions.push({ appointment: appt, patient: patientsById[appt.patientId] });
        });
      });
      (appt.extraMaterialIds || []).forEach(function (mid) {
        if (seen[mid] || !materialsById[mid]) return;
        seen[mid] = true;
        if (!map[mid]) map[mid] = { material: materialsById[mid], sessions: [] };
        map[mid].sessions.push({ appointment: appt, patient: patientsById[appt.patientId] });
      });
    });
    return Object.keys(map).map(function (k) {
      map[k].count = map[k].sessions.length;
      return map[k];
    }).sort(function (a, b) {
      return b.count - a.count || a.material.name.localeCompare(b.material.name);
    });
  }

  /* Material ids needed for a single appointment (goal materials + extras, de-duplicated). */
  function appointmentMaterialIds(appt, goalsById) {
    const ids = [];
    (appt.goalIds || []).forEach(function (gid) {
      const g = goalsById[gid];
      (g && g.materialIds || []).forEach(function (mid) { if (ids.indexOf(mid) < 0) ids.push(mid); });
    });
    (appt.extraMaterialIds || []).forEach(function (mid) { if (ids.indexOf(mid) < 0) ids.push(mid); });
    return ids;
  }

  function toMinutes(hhmm) {
    if (!hhmm) return 0;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + (m || 0);
  }

  function fromMinutes(mins) { return pad(Math.floor(mins / 60)) + ':' + pad(mins % 60); }

  /*
   * Timetable layout for one day. Overlapping sessions sit side by side in lanes.
   * Returns { start, end, blocks:[{appt, start, end, lane, lanes}] } with times in minutes since midnight.
   * The visible range is at least dayStart–dayEnd and stretches to whole hours around any session outside it.
   */
  function layoutDay(appointments, dayStart, dayEnd) {
    const items = appointments.map(function (a) {
      const start = toMinutes(a.time);
      return { appt: a, start: start, end: start + (Number(a.duration) || 30), lane: 0, lanes: 1 };
    }).sort(function (a, b) { return a.start - b.start || b.end - a.end; });

    let cluster = [], laneEnds = [], clusterEnd = -1;
    function closeCluster() {
      cluster.forEach(function (it) { it.lanes = laneEnds.length; });
      cluster = []; laneEnds = [];
    }
    items.forEach(function (it) {
      if (it.start >= clusterEnd) closeCluster();
      let lane = laneEnds.findIndex(function (end) { return end <= it.start; });
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(it.end); } else laneEnds[lane] = it.end;
      it.lane = lane;
      cluster.push(it);
      clusterEnd = Math.max(clusterEnd, it.end);
    });
    closeCluster();

    let start = toMinutes(dayStart || '08:00'), end = toMinutes(dayEnd || '17:00');
    items.forEach(function (it) {
      start = Math.min(start, Math.floor(it.start / 60) * 60);
      end = Math.max(end, Math.ceil(it.end / 60) * 60);
    });
    return { start: start, end: end, blocks: items };
  }

  /* Split sessions into before / after lunch by start time. */
  function splitByLunch(appointments, lunchStart) {
    const cut = toMinutes(lunchStart || '12:00');
    return {
      morning: appointments.filter(function (a) { return toMinutes(a.time) < cut; }),
      afternoon: appointments.filter(function (a) { return toMinutes(a.time) >= cut; })
    };
  }

  /* Case types: the condition picks a colour family so a day's mix is visible at a glance. */
  const CONDITIONS = {
    Child: ['DLD', 'Speech sound disorder', 'CLP', 'Childhood apraxia of speech', 'Autism', 'Stammering', 'Hearing loss', 'Feeding', 'Voice', 'Global developmental delay'],
    Adult: ['Stroke – aphasia', 'Stroke – dysarthria', 'Dysphagia', "Parkinson's", 'TBI', 'Head & neck cancer', 'Dementia', 'Voice', 'Stammering', 'MND']
  };
  const FAMILY_RULES = [
    ['swallow', /dysphag|feed|swallow/i],
    ['language', /dld|aphasia|language|dementia|tbi|developmental/i],
    ['speech', /clp|cleft|speech sound|ssd|apraxia|cas|dysarthria|parkinson|mnd|artic|phono|hearing/i],
    ['fluency', /stammer|stutter|fluen/i],
    ['social', /autis|asd|social|pragmat/i],
    ['voice', /voice|head & neck|laryn/i]
  ];
  function conditionFamily(condition) {
    for (let i = 0; i < FAMILY_RULES.length; i++) if (FAMILY_RULES[i][1].test(condition || '')) return FAMILY_RULES[i][0];
    return 'other';
  }
  function ageGroup(patient, onISO) {
    if (patient.ageGroup) return patient.ageGroup;
    if (!patient.dob) return '';
    return age(patient.dob, onISO) >= 18 ? 'Adult' : 'Child';
  }
  function caseLabel(patient) {
    return [ageGroup(patient), patient.condition].filter(Boolean).join(' · ');
  }

  /* ---------- people, privacy and workflow ---------- */

  const ROLES = {
    diagnostician: { label: 'Diagnostician', dept: 'Diagnostics' },
    therapist: { label: 'Speech therapist', dept: 'Therapy' },
    supervisor: { label: 'Clinical supervisor', dept: 'Therapy' },
    student: { label: 'Student clinician', dept: 'Therapy' },
    admin: { label: 'Front desk', dept: 'Front desk' },
    hr: { label: 'HR', dept: 'HR' },
    // Runs the clinic around the patients: accounts, departments, settings, finance, security and privacy. Never patients' records.
    manager: { label: 'Administrator', dept: 'Administration' }
  };

  /*
   * Disciplines a department can practise. A user's job title comes from their role plus their department's discipline,
   * so a "therapist" in Occupational therapy is an Occupational therapist without a new role key.
   */
  const DISCIPLINES = {
    'slp-dx': { label: 'Speech & language diagnostics', clinician: 'Diagnostician', head: 'Head of diagnostics' },
    slp: { label: 'Speech & language therapy', clinician: 'Speech therapist', head: 'Clinical supervisor' },
    audiology: { label: 'Audiology', clinician: 'Audiologist', head: 'Head of audiology' },
    ot: { label: 'Occupational therapy', clinician: 'Occupational therapist', head: 'Head of occupational therapy' },
    pt: { label: 'Physiotherapy', clinician: 'Physiotherapist', head: 'Head of physiotherapy' },
    avt: { label: 'Auditory-verbal therapy', clinician: 'Auditory-verbal therapist', head: 'Head of auditory-verbal therapy' },
    bt: { label: 'Behaviour therapy', clinician: 'Behaviour therapist', head: 'Head of behaviour therapy' },
    medical: { label: 'Medical', clinician: 'Doctor', head: 'Head of department' },
    sped: { label: 'Special education', clinician: 'Special educator', head: 'Head of special education' }
  };
  const SPECIALTIES = {
    paeds: { label: 'Paediatrics', clinician: 'Paediatrician' },
    neuro: { label: 'Neurology', clinician: 'Neurologist' },
    ent: { label: 'ENT', clinician: 'ENT surgeon' },
    devpaeds: { label: 'Developmental paediatrics', clinician: 'Developmental paediatrician' },
    psych: { label: 'Psychiatry', clinician: 'Psychiatrist' },
    psychology: { label: 'Clinical psychology', clinician: 'Clinical psychologist' },
    rehab: { label: 'Physical medicine & rehabilitation', clinician: 'Rehabilitation physician' }
  };
  // Every clinic starts with the two speech departments TJS always had. Ids match TJS Pay's departments.
  const DEFAULT_DEPARTMENTS = [
    { id: 'dep_dx', name: 'Diagnostics', code: 'DX', discipline: 'slp-dx', specialty: '', active: true },
    { id: 'dep_slt', name: 'Speech therapy', code: 'SLT', discipline: 'slp', specialty: '', active: true }
  ];
  const EPISODE_STATUS = { referred: 'Requested', desk: 'At front desk', waiting: 'Waiting list', active: 'In care', discharged: 'Discharged', declined: 'Declined' };
  const EPISODE_SOURCE = { intake: 'Walk-in at the front desk', referral: 'Request', direct: 'Came to the department' };
  // Where a patient came from, shown on every request and waiting list.
  const ORIGINS = { 'walk-in': 'Walk-in', director: 'Director', department: 'Another department', clinician: 'Clinician', outside: 'Outside referrer' };
  function originOf(by, departments, outsideName) {
    if (outsideName) return { kind: 'outside', label: String(outsideName).trim() };
    if (!by) return { kind: 'walk-in', label: 'Walk-in' };
    if (by.role === 'admin') return { kind: 'walk-in', label: 'Front desk' };
    if (isOrgLead(by)) return { kind: 'director', label: (by.name || 'Director') + ' (Director)' };
    const d = deptOf(departments, by.deptId);
    return { kind: 'department', label: (d ? d.name : 'Department') + ' · ' + (by.name || '') };
  }

  function deptOf(departments, id) { return (departments || []).find(function (d) { return d.id === id; }) || null; }

  /*
   * Audiology and doctors work in visits (a hearing test, a fitting, a consultation), not therapy sessions: no session
   * goals, trials or cueing, no materials, no session journal.
   */
  const VISIT_DISCIPLINES = ['audiology', 'medical'];
  function countsVisits(dept) { return !!dept && VISIT_DISCIPLINES.indexOf(dept.discipline) >= 0; }
  function worksInVisits(user, departments) { const id = user && (user.deptId || user.treatsIn); return !!id && countsVisits(deptOf(departments, id)); }

  /* "Audiologist", "Head of physiotherapy", "Paediatrician", "Front desk"… */
  function jobTitle(user, departments) {
    if (!user) return '';
    if (user.role === 'admin') return ROLES.admin.label;
    if (user.role === 'hr') return user.title || 'HR';
    if (user.role === 'manager') return ROLES.manager.label;
    if (isOrgLead(user)) return 'Director';
    const d = deptOf(departments, user.deptId);
    if (!d) return (ROLES[user.role] || {}).label || user.role;
    if (user.role === 'student') return 'Student · ' + (DISCIPLINES[d.discipline] || {}).label;
    if (user.role === 'supervisor') return (DISCIPLINES[d.discipline] || {}).head || ROLES.supervisor.label;
    if (d.discipline === 'medical' && SPECIALTIES[d.specialty]) return SPECIALTIES[d.specialty].clinician;
    if (user.role === 'diagnostician' && d.discipline !== 'slp-dx') return (DISCIPLINES[d.discipline] || {}).clinician || ROLES.diagnostician.label;
    return (DISCIPLINES[d.discipline] || {}).clinician || (ROLES[user.role] || {}).label;
  }

  /* A supervisor without a department leads the whole organisation; with one, they head that department. */
  function isOrgLead(user) { return !!user && user.role === 'supervisor' && !user.deptId; }
  function isDeptHead(user) { return !!user && user.role === 'supervisor' && !!user.deptId; }
  /*
   * The Administrator runs the clinic around the patients: accounts, departments, branches, clinic settings, finance,
   * security and privacy. A small clinic may let its director do this too (alsoAdmin); otherwise the director only oversees.
   */
  function runsAdmin(user) { return !!user && (user.role === 'manager' || (isOrgLead(user) && !!user.alsoAdmin)); }
  /* A director who oversees: sees everything, refers patients and approves, but changes nothing. */
  function oversees(user) { return isOrgLead(user) && !user.alsoAdmin; }
  /*
   * The director's clinical access, on their own account: practising (treats patients: reads and writes like a head of
   * every department), overseeing (reads everything, changes nothing: the default) or business (reports and approvals, no
   * clinical records).
   */
  const DIRECTOR_ACCESS = { practising: 'Practising: sees patients, reads and writes records', overseeing: 'Overseeing: reads every record, changes none', business: 'Business: reports and approvals, no clinical records' };
  function directorAccess(user) { return isOrgLead(user) ? (DIRECTOR_ACCESS[user.directorAccess] ? user.directorAccess : 'overseeing') : ''; }
  function practises(user) { return directorAccess(user) === 'practising'; }
  function businessOnly(user) { return directorAccess(user) === 'business'; }
  /* Extra jobs on one account. registers: does the front desk's registration; bills: billing in TJS Pay; hr: keeps staff files. */
  function registersPatients(user) { return !!user && !user.pending && (user.role === 'admin' || (!!user.registers && ['student', 'manager', 'hr'].indexOf(user.role) < 0 && !businessOnly(user))); }
  function anyRegistrar(state) { return (state.users || []).some(function (u) { return !u.busy && registersPatients(u); }); }
  /* Security and privacy settings (access log, keys, erasure, retention, clinic settings): the Administrator's. */
  function seesSecurity(user) { return runsAdmin(user) || isOrgLead(user); }

  /* Patient fields the front desk does not see (clinical detail). */
  const CLINICAL_PATIENT_FIELDS = ['diagnosis', 'notes', 'alerts'];

  function initials(name) {
    return (name || '').split(/\s+/).filter(Boolean).map(function (w) { return w[0].toUpperCase() + '.'; }).join('');
  }

  /*
   * Case codes: the letters are the code of the department the patient first came to (SLT for speech, diagnostics included;
   * AUD, PAED…) and never change,
   * even when they are referred on; the number runs across the whole clinic, so every code is unique.
   */
  function caseCode(year, n, prefix) { return (prefix || 'SLT') + '-' + String(year).slice(-2) + '-' + String(n).padStart(3, '0'); }
  function deptCodeOf(departments, deptId) {
    let d = deptOf(departments, deptId);
    // Speech diagnostics is the way into speech therapy: its patients are lettered as speech (SLT).
    if (d && d.discipline === 'slp-dx') d = (departments || []).find(function (x) { return x.discipline === 'slp'; }) || d;
    return d ? String(d.code || d.name || 'TJS').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'TJS' : 'TJS';
  }
  /* Where the patient first came: recorded at registration; for older records, the earliest department episode. */
  function firstDeptOf(state, p) {
    if (!p) return '';
    if (p.firstDeptId) return p.firstDeptId;
    const eps = (state.episodes || []).filter(function (e) { return e.patientId === p.id; })
      .sort(function (a, b) { return String(a.openedAt || '').localeCompare(String(b.openedAt || '')); });
    if (eps.length) return eps[0].deptId;
    const pre = String(p.caseCode || '').split('-')[0];
    const d = (state.departments || []).find(function (x) { return String(x.code || '').toUpperCase() === pre; });
    return d ? d.id : '';
  }

  /*
   * Who may open a patient's record (need-to-know). The organisation lead sees everything; the front desk sees every
   * patient's registration details (clinical records are filtered out separately). A department head sees the patients
   * their department holds or has been asked to take; clinicians see their own patients, their department episodes,
   * plus any in `grants` (sessions they cover or observe). `episodes` is optional: without it the speech-only rules apply.
   */
  function canSeePatient(user, p, grants, episodes, sharing) {
    if (!user || !p) return false;
    if (user.role === 'manager' || businessOnly(user)) return false;
    if (grants && grants[p.id]) return true;
    if (user.role === 'admin') return true;
    if (isOrgLead(user)) return true;
    // "Whole clinic" sharing: every department's clinicians and heads can open any registered patient (students still only their cases).
    if (sharing === 'clinic' && user.deptId && user.role !== 'student' && p.status !== 'requested') return true;
    if (p.status === 'requested' && p.requestedBy === user.id) return true;
    const mine = (episodes || []).filter(function (e) { return e.patientId === p.id && e.deptId === user.deptId && e.status !== 'declined'; });
    switch (user.role) {
      case 'supervisor': return !episodes || mine.length > 0;
      case 'diagnostician': return p.status === 'waiting' || p.assessedBy === user.id || mine.some(function (e) { return e.status !== 'discharged'; });
      case 'therapist':
      case 'student': return p.assignedTo === user.id || mine.some(function (e) { return e.assignedTo === user.id; });
      default: return false;
    }
  }

  /*
   * Episodes for patients registered before departments existed: one in Diagnostics while they wait or are being
   * assessed, one in Speech therapy once allotted. Returns the new episodes (none if the patient already has one).
   */
  function legacyEpisodes(p, existing) {
    if ((existing || []).some(function (e) { return e.patientId === p.id; })) return [];
    const at = p.registeredAt || p.referredAt || p.allottedAt || todayISO();
    const out = [];
    if (p.status === 'waiting' || p.assessedBy) {
      out.push({ id: 'ep_dx_' + p.id, patientId: p.id, deptId: 'dep_dx', status: p.status === 'waiting' ? 'active' : 'discharged',
        assignedTo: p.assessedBy || '', source: 'direct', referralId: '', openedAt: String(at).slice(0, 10), closedAt: p.status === 'waiting' ? '' : String(p.referredAt || at).slice(0, 10) });
    }
    if (p.status !== 'waiting') {
      const st = p.status === 'discharged' ? 'discharged' : (p.status === 'active' && p.assignedTo ? 'active' : 'waiting');
      out.push({ id: 'ep_slt_' + p.id, patientId: p.id, deptId: 'dep_slt', status: st, assignedTo: p.assignedTo || '',
        source: p.assessedBy ? 'referral' : 'direct', referralId: '', openedAt: String(p.referredAt || at).slice(0, 10), closedAt: p.dischargedAt || '' });
    }
    return out;
  }

  /* ---------- pathways between departments ----------
   * Pure functions on a state object. Each returns { ..., notes: [{ to: [userIds], subject, body, link, kind, patientId }] }
   * so the caller decides how to deliver the messages. A patient reaches a department from the front desk (intake),
   * by referral from another department, or by coming to it directly; a department head accepts or declines referrals.
   */
  const OPEN_EPISODE = ['referred', 'desk', 'waiting', 'active'];

  function openEpisodeIn(state, pid, deptId) {
    return (state.episodes || []).find(function (e) { return e.patientId === pid && e.deptId === deptId && OPEN_EPISODE.indexOf(e.status) >= 0; }) || null;
  }

  /* Who hears about a department's referrals: its heads, or the organisation lead if it has none. */
  function headsOf(state, deptId) {
    const heads = (state.users || []).filter(function (u) { return u.role === 'supervisor' && u.deptId === deptId; });
    return (heads.length ? heads : (state.users || []).filter(isOrgLead)).map(function (u) { return u.id; });
  }

  /* People a department head can allot an episode to. */
  function deptClinicians(state, deptId) {
    return (state.users || []).filter(function (u) { return (u.deptId === deptId && ['therapist', 'student', 'diagnostician'].indexOf(u.role) >= 0) || (practises(u) && u.treatsIn === deptId); });
  }

  /*
   * The speech departments keep their own queues (diagnostics waits on p.status; therapy allotment on a pending referral),
   * so a patient arriving there is put into those queues too.
   */
  function enterSpeechQueues(state, p, d, ep, by, priority, reason) {
    if (!d || !p) return;
    if (d.discipline === 'slp-dx') {
      if (p.status !== 'active') p.status = 'waiting';
    } else if (d.discipline === 'slp') {
      if (p.status !== 'active') p.status = 'referred';
      if (!(state.referrals || []).some(function (r) { return r.patientId === p.id && r.status === 'pending' && !r.toDeptId; })) {
        state.referrals.push({ id: uid('ref'), patientId: p.id, fromId: by || '', at: todayISO(), priority: priority || 'Routine',
          notes: reason || '', status: 'pending', episodeId: ep.id });
      }
    }
  }

  /* Open an episode ready for allotment (intake, direct, or an accepted referral). */
  function admitToDept(state, a, by) {
    const p = (state.patients || []).find(function (x) { return x.id === a.patientId; });
    const d = deptOf(state.departments, a.deptId);
    if (!p) return { error: 'Patient not found.' };
    if (!d || d.active === false) return { error: 'Choose an active department.' };
    let ep = openEpisodeIn(state, p.id, d.id);
    if (ep && ep.status !== 'referred' && ep.status !== 'desk') return { error: 'Already open in ' + d.name + '.' };
    if (!ep) {
      ep = { id: uid('ep'), patientId: p.id, deptId: d.id, status: 'waiting', assignedTo: '', source: a.source || 'direct',
        referralId: a.referralId || '', priority: a.priority || 'Routine', reason: a.reason || '', openedAt: todayISO(), closedAt: '',
        origin: a.origin || (a.source === 'intake' ? { kind: 'walk-in', label: 'Walk-in' } : originOf(by, state.departments)),
        branchId: a.branchId || defaultBranchFor(state, d.id, [p.homeBranchId, by && by.branchId]) };
      state.episodes.push(ep);
    } else { ep.status = 'waiting'; if (a.branchId) ep.branchId = a.branchId; else if (!ep.branchId) ep.branchId = defaultBranchFor(state, d.id, [p.homeBranchId, by && by.branchId]); }
    enterSpeechQueues(state, p, d, ep, by && by.id, a.priority, a.reason);
    const notes = [];
    if (a.source === 'intake') {
      notes.push({ to: headsOf(state, d.id), kind: 'referral', patientId: p.id, link: '#/dept?dept=' + d.id + '&tab=allot',
        subject: 'New patient from the front desk – ' + (p.caseCode || ''), body: [d.name, a.priority, a.reason].filter(Boolean).join(' · ') });
    }
    return { episode: ep, notes: notes };
  }

  /* Refer a patient to another department. The receiving head accepts or declines. */
  function referToDept(state, a, by) {
    const p = (state.patients || []).find(function (x) { return x.id === a.patientId; });
    const d = deptOf(state.departments, a.toDeptId);
    if (!p) return { error: 'Patient not found.' };
    if (!d || d.active === false) return { error: 'Choose an active department.' };
    if (openEpisodeIn(state, p.id, d.id)) return { error: p.caseCode + ' is already with ' + d.name + '.' };
    if (!String(a.reason || '').trim()) return { error: 'Say why you are referring.' };
    if (a.toBranchId && !runsAt(state, d.id, a.toBranchId)) return { error: d.name + ' does not run at ' + ((branchOf(state, a.toBranchId) || {}).name || 'that branch') + '.' };
    const fromDeptId = a.fromDeptId != null ? a.fromDeptId : (by && by.deptId) || '';
    const fromEp = fromDeptId ? (state.episodes || []).find(function (e) { return e.patientId === p.id && e.deptId === fromDeptId && e.branchId && e.status !== 'declined'; }) : null;
    const fromBranchId = (fromEp && fromEp.branchId) || (by && by.branchId) || '';
    const toBranchId = a.toBranchId || defaultBranchFor(state, d.id, [fromBranchId, p.homeBranchId]);
    const ref = { id: uid('ref'), patientId: p.id, fromId: by ? by.id : '', fromDeptId: fromDeptId,
      toDeptId: d.id, source: 'referral', reason: String(a.reason).trim(), priority: a.priority || 'Routine', status: 'pending', at: todayISO(),
      shareDocs: a.shareDocs || [], origin: originOf(by, state.departments, a.outsideName), fromBranchId: fromBranchId, toBranchId: toBranchId };
    state.referrals.push(ref);
    const ep = { id: uid('ep'), patientId: p.id, deptId: d.id, status: 'referred', assignedTo: '', source: 'referral', referralId: ref.id,
      priority: ref.priority, reason: ref.reason, openedAt: todayISO(), closedAt: '', origin: ref.origin, branchId: toBranchId };
    state.episodes.push(ep);
    const from = deptOf(state.departments, ref.fromDeptId);
    const other = crossBranch(ref) ? ' · at ' + ((branchOf(state, toBranchId) || {}).name || '') + ' (another branch)' : '';
    return { referral: ref, episode: ep, notes: [{ to: headsOf(state, d.id), kind: 'referral', patientId: p.id, link: '#/dept?dept=' + d.id + '&tab=in',
      subject: 'Referral (' + ref.priority + ') to ' + d.name + other + ' – ' + (p.caseCode || ''),
      body: 'From ' + (by ? by.name : '') + (from ? ', ' + from.name : '') + (fromBranchId && multiBranch(state) ? ' at ' + ((branchOf(state, fromBranchId) || {}).name || '') : '') + '.\n' + ref.reason }] };
  }

  /* Only the receiving department's own staff run it; the director oversees but does not answer or allot. */
  function directorBlocked(by) { return by && isOrgLead(by) && !practises(by) ? { error: 'The department\u2019s supervisor does this, not the director.' } : null; }

  function respondToReferral(state, refId, accept, note, by) {
    const ref = (state.referrals || []).find(function (r) { return r.id === refId; });
    if (!ref || !ref.toDeptId) return { error: 'Referral not found.' };
    if (directorBlocked(by)) return directorBlocked(by);
    if (ref.status !== 'pending') return { error: 'This referral has already been answered.' };
    if (!accept && !String(note || '').trim()) return { error: 'Give a reason for declining.' };
    const p = (state.patients || []).find(function (x) { return x.id === ref.patientId; }) || {};
    const d = deptOf(state.departments, ref.toDeptId) || { name: '' };
    ref.status = accept ? 'accepted' : 'declined';
    ref.respondedBy = by ? by.id : ''; ref.respondedAt = todayISO(); ref.response = String(note || '').trim();
    const ep = (state.episodes || []).find(function (e) { return e.referralId === ref.id; });
    let out = { referral: ref, episode: ep, notes: [] };
    if (accept) {
      // Accepted: the front desk registers the patient for this department, then they join its waiting list.
      if (ep) { ep.status = 'desk'; ep.acceptedBy = by ? by.id : ''; ep.acceptedAt = todayISO(); }
      if (ep && !anyRegistrar(state) && p.status !== 'requested') {
        // Nobody does the front desk's registration (a small clinic): the patient goes straight onto the waiting list.
        const r2 = registerEpisode(state, ep, by);
        if (r2.error) return r2;
        out.episode = r2.episode || ep;
        out.notes = out.notes.concat(r2.notes || []);
      } else out.notes.push({ to: (state.users || []).filter(registersPatients).map(function (u) { return u.id; }), kind: 'referral', patientId: ref.patientId,
        link: '#/intake', subject: 'To register for ' + d.name + ' – ' + (p.caseCode || p.name || ''), body: (ref.origin ? 'From ' + ref.origin.label + '. ' : '') + ref.reason });
    } else if (ep) { ep.status = 'declined'; ep.closedAt = todayISO(); }
    if (ref.fromId) out.notes.push({ to: [ref.fromId], kind: 'referral', patientId: ref.patientId, link: '#/patients/' + ref.patientId,
      subject: d.name + (accept ? ' accepted' : ' declined') + ' your request – ' + (p.caseCode || ''), body: ref.response || (accept ? 'The front desk will register them for ' + d.name + '.' : '') });
    return out;
  }

  /*
   * A request for someone not yet registered (from the director, a department, or an outside referrer entered by the
   * front desk). A provisional record holds just enough to contact them; the front desk completes the registration
   * once the department's supervisor accepts.
   */
  function requestNewPatient(state, a, by) {
    if (!String(a.name || '').trim()) return { error: 'Give the patient\u2019s name.' };
    if (by && by.role === 'student') return { error: 'Students cannot request patients.' };
    const p = { id: uid('pat'), name: String(a.name).trim(), ageGroup: a.ageGroup || 'Child', dob: a.dob || '', guardian: a.guardian || '', contact: a.contact || '',
      condition: a.condition || '', caseCode: a.caseCode || '', firstDeptId: a.toDeptId || '', status: 'requested', requestedBy: by ? by.id : '', requestedAt: new Date().toISOString(), consent: {},
      reminders: { channel: 'default', phone: '', optIn: false, optInAt: '', optInBy: '' }, sessionsAllotted: 0 };
    state.patients.push(p);
    if (a.homeBranchId) p.homeBranchId = a.homeBranchId;
    const r = referToDept(state, { patientId: p.id, toDeptId: a.toDeptId, toBranchId: a.toBranchId, reason: a.reason, priority: a.priority, outsideName: a.outsideName, fromDeptId: by && by.role === 'admin' ? '' : undefined }, by);
    if (r.error) { state.patients.splice(state.patients.indexOf(p), 1); return r; }
    r.patient = p;
    return r;
  }

  /* The front desk registers an accepted patient for the department: they join its waiting list. */
  function registerAtDesk(state, epId, by) {
    const ep = (state.episodes || []).find(function (e) { return e.id === epId; });
    if (!ep || ep.status !== 'desk') return { error: 'Nothing to register.' };
    // With nobody doing the front desk's work, the department's own staff register.
    if (!registersPatients(by) && !(by && !anyRegistrar(state) && ['student', 'manager', 'hr'].indexOf(by.role) < 0 && !businessOnly(by))) return { error: 'The front desk registers patients.' };
    return registerEpisode(state, ep, by);
  }
  function registerEpisode(state, ep, by) {
    const p = (state.patients || []).find(function (x) { return x.id === ep.patientId; });
    if (p && p.status === 'requested') { p.status = 'registered'; p.registeredAt = new Date().toISOString(); p.registeredBy = by.id; }
    const r = admitToDept(state, { patientId: ep.patientId, deptId: ep.deptId, source: ep.source, referralId: ep.referralId, priority: ep.priority, reason: ep.reason, origin: ep.origin, branchId: ep.branchId }, by);
    if (r.error) return r;
    r.episode.registeredBy = by.id; r.episode.registeredAt = todayISO();
    const d = deptOf(state.departments, ep.deptId) || { name: '' };
    r.notes = (r.notes || []).concat([{ to: headsOf(state, ep.deptId), kind: 'referral', patientId: ep.patientId, link: '#/dept?dept=' + ep.deptId + '&tab=waiting',
      subject: 'Registered for ' + d.name + ' – ' + (p ? p.caseCode : ''), body: 'Now on the waiting list.' }]);
    return r;
  }

  function allotEpisode(state, epId, assignee, by) {
    const ep = (state.episodes || []).find(function (e) { return e.id === epId; });
    if (!ep) return { error: 'Not found.' };
    if (directorBlocked(by)) return directorBlocked(by);
    if (!assignee) return { error: 'Choose who will take the patient.' };
    if (assignee.deptId !== ep.deptId && !(practises(assignee) && assignee.treatsIn === ep.deptId)) return { error: assignee.name + ' is not in this department.' };
    const p = (state.patients || []).find(function (x) { return x.id === ep.patientId; }) || {};
    const c = p.consent || {};
    if (assignee.role === 'student' && !c.students) return { error: 'No consent for student clinicians.' };
    ep.status = 'active'; ep.assignedTo = assignee.id; ep.allottedBy = by ? by.id : ''; ep.allottedAt = todayISO();
    const d = deptOf(state.departments, ep.deptId) || { name: '' };
    return { episode: ep, notes: assignee.id === (by && by.id) ? [] : [{ to: [assignee.id], kind: 'allotted', patientId: p.id, link: '#/patients/' + p.id,
      subject: 'New patient – ' + (p.caseCode || '') + ' (' + d.name + ')', body: ep.reason || '' }] };
  }

  function closeEpisode(state, epId) {
    const ep = (state.episodes || []).find(function (e) { return e.id === epId; });
    if (!ep) return { error: 'Not found.' };
    if (ep.status === 'discharged') { ep.status = ep.assignedTo ? 'active' : 'waiting'; ep.closedAt = ''; }
    else { ep.status = 'discharged'; ep.closedAt = todayISO(); }
    return { episode: ep, notes: [] };
  }

  /*
   * Keep the speech departments' episodes in step with the patient's speech status (p.status / p.assignedTo), which the
   * diagnostics and therapy screens still drive. Call after those screens change a patient. Returns the episodes touched.
   */
  function mirrorSpeech(state, p) {
    if (!p || p.status === 'registered') return [];
    const pick = function (disc, fallback) {
      return (state.departments || []).find(function (d) { return d.discipline === disc && d.active !== false; }) || deptOf(state.departments, fallback);
    };
    const dx = pick('slp-dx', 'dep_dx'), slt = pick('slp', 'dep_slt');
    const touched = [];
    const open = function (d, status, assignedTo) {
      if (!d) return;
      let ep = openEpisodeIn(state, p.id, d.id);
      if (!ep && status === 'discharged') return;
      if (!ep) {
        ep = { id: uid('ep'), patientId: p.id, deptId: d.id, status: status, assignedTo: assignedTo || '', source: 'referral', referralId: '',
          priority: 'Routine', reason: '', openedAt: todayISO(), closedAt: '' };
        state.episodes.push(ep);
      } else {
        ep.status = status;
        if (assignedTo !== undefined) ep.assignedTo = assignedTo;
      }
      if (status === 'discharged') ep.closedAt = todayISO();
      touched.push(ep);
    };
    if (p.status === 'waiting') open(dx, 'active', p.assessedBy || '');
    else open(dx, 'discharged');
    if (p.status === 'referred') open(slt, 'waiting', '');
    else if (p.status === 'active') open(slt, p.assignedTo ? 'active' : 'waiting', p.assignedTo || '');
    else if (p.status === 'discharged') open(slt, 'discharged');
    return touched;
  }

  /* ---------- evaluations for every discipline ----------
   * A template is data: sections of fields, rendered and read back by one form engine in the app.
   * Field types: text, textarea, number, select, date, check, ears (one value per ear), table (rows × columns), audiogram.
   */
  const EARS = ['R', 'L'];
  const AG_FREQS = [250, 500, 1000, 2000, 3000, 4000, 6000, 8000];
  const AG_BONE = [500, 1000, 2000, 4000];
  const ADL = ['Independent', 'Supervision', 'Some help', 'Full help', 'Not assessed'];
  const T = function (k, label, type, more) { return Object.assign({ k: k, label: label, type: type || 'text' }, more || {}); };

  /*
   * Speech audiometry. The same keys (srt, wrs, wrsLevel, mcl, ucl…) are used on the PTA form's speech section and on the
   * full speech audiometry form, so speechChecks reads either.
   */
  const SPEECH_BASIC = { title: 'Speech audiometry (dB HL)', fields: [T('srt', 'SRT', 'ears', { input: 'number' }), T('wrs', 'WRS (%)', 'ears', { input: 'number' }),
    T('wrsLevel', 'WRS at (dB HL)', 'ears', { input: 'number' }), T('mcl', 'MCL', 'ears', { input: 'number' }), T('ucl', 'UCL', 'ears', { input: 'number' })] };
  const SPEECH_SECTIONS = [
    { title: 'Conditions', fields: [T('transducer', 'Transducer', 'select', { options: ['Insert earphones', 'Supra-aural headphones', 'Sound field'] }),
      T('presentation', 'Presentation', 'select', { options: ['Recorded', 'Monitored live voice'] }), T('material', 'Language & material', 'text', { placeholder: 'e.g. Tamil bisyllables; PB word list 2' }),
      T('reliability', 'Reliability', 'select', { options: ['Good', 'Fair', 'Poor'] })] },
    { title: 'Thresholds (dB HL)', fields: [T('sdt', 'SDT / SAT', 'ears', { input: 'number' }), T('srt', 'SRT', 'ears', { input: 'number' }), T('srtMask', 'SRT masking, other ear (dB EM)', 'ears', { input: 'number' })] },
    { title: 'Word recognition', fields: [T('wrs', 'WRS (%)', 'ears', { input: 'number' }), T('wrsLevel', 'Presented at (dB HL)', 'ears', { input: 'number' }),
      T('wrsMask', 'WRS masking, other ear (dB EM)', 'ears', { input: 'number' }), T('wrsList', 'List', 'ears')] },
    { title: 'Comfort & tolerance (dB HL)', fields: [T('mcl', 'MCL', 'ears', { input: 'number' }), T('ucl', 'UCL', 'ears', { input: 'number' })] },
    { title: 'Speech in noise', fields: [T('sinTest', 'Test', 'select', { options: ['QuickSIN', 'HINT', 'BKB-SIN', 'SPIN', 'Other'] }), T('sin', 'SNR loss (dB) or score (%)', 'ears')] },
    { title: 'Aided, sound field', fields: [T('aided', 'Aided WRS in quiet (%)', 'ears', { input: 'number' }), T('aidedNoise', 'Aided WRS in noise (%)', 'ears', { input: 'number' })] },
    { title: 'Result', fields: [T('notes', 'Interpretation', 'textarea', { rows: 3 })] }
  ];

  const TEMPLATES = {
    'aud-pta': { discipline: 'audiology', label: 'Pure-tone audiometry', sections: [
      { title: 'Test conditions', fields: [T('reliability', 'Reliability', 'select', { options: ['Good', 'Fair', 'Poor'] }), T('method', 'Method', 'select', { options: ['Conventional', 'Play audiometry', 'Visual reinforcement (VRA)', 'Sound field'] }), T('transducer', 'Transducer', 'select', { options: ['Insert earphones', 'Supra-aural headphones', 'Sound field'] }), T('masking', 'Masking used', 'check')] },
      { title: 'Audiogram (dB HL)', fields: [T('audiogram', 'Thresholds', 'audiogram')] },
      SPEECH_BASIC,
      { title: 'Result', fields: [T('lossType', 'Type of loss', 'ears', { options: ['Normal', 'Conductive', 'Sensorineural', 'Mixed', 'Auditory neuropathy', 'Not tested'] }), T('impression', 'Impression', 'textarea', { rows: 3 }), T('plan', 'Plan', 'textarea', { rows: 2 })] }] },
    'aud-tymp': { discipline: 'audiology', label: 'Tympanometry & reflexes', sections: [
      { title: 'Tympanometry (226 Hz unless stated)', fields: [T('probe', 'Probe tone', 'select', { options: ['226 Hz', '1000 Hz'] }), T('type', 'Type', 'ears', { options: ['A', 'As', 'Ad', 'B', 'C'] }), T('ecv', 'Ear canal volume (ml)', 'ears', { input: 'number', step: 0.01 }),
        T('pressure', 'Peak pressure (daPa)', 'ears', { input: 'number' }), T('compliance', 'Compliance (ml)', 'ears', { input: 'number', step: 0.01 })] },
      { title: 'Acoustic reflexes', fields: [T('reflexes', 'Ipsilateral reflexes', 'ears', { options: ['Present', 'Elevated', 'Absent', 'Not tested'] }), T('notes', 'Notes', 'textarea', { rows: 2 })] }] },
    'aud-oae': { discipline: 'audiology', label: 'Otoacoustic emissions (OAE)', sections: [
      { title: 'OAE', fields: [T('kind', 'Test', 'select', { options: ['TEOAE', 'DPOAE'] }), T('result', 'Result', 'ears', { options: ['Pass', 'Refer', 'Could not test'] }), T('noise', 'Test conditions / noise', 'text'), T('notes', 'Notes', 'textarea', { rows: 2 })] }] },
    'aud-abr': { discipline: 'audiology', label: 'Auditory brainstem response (ABR)', sections: [
      { title: 'ABR', fields: [T('stimulus', 'Stimulus', 'select', { options: ['Click', 'Tone burst 500 Hz', 'Tone burst 1 kHz', 'Tone burst 2 kHz', 'Tone burst 4 kHz', 'CE-Chirp'] }), T('state', 'State', 'select', { options: ['Natural sleep', 'Sedated', 'Awake'] }),
        T('threshold', 'Threshold (dB nHL)', 'ears', { input: 'number' }), T('waveV', 'Wave V latency at 80 dB (ms)', 'ears', { input: 'number', step: 0.01 }), T('cm', 'Cochlear microphonic', 'ears', { options: ['Absent', 'Present', 'Not assessed'] }),
        T('interpretation', 'Interpretation', 'textarea', { rows: 3 })] }] },
    'aud-speech': { discipline: 'audiology', label: 'Speech audiometry', sections: SPEECH_SECTIONS },
    'aud-hae': { discipline: 'audiology', label: 'Hearing aid evaluation', sections: [
      { title: 'Candidacy', fields: [T('candidate', 'Candidate for amplification', 'ears', { options: ['Yes', 'No', 'Trial'] }), T('style', 'Recommended style', 'select', { options: ['BTE', 'RIC / RITE', 'ITE', 'ITC / CIC', 'Bone conduction / BAHA', 'CROS / BiCROS'] }),
        T('coupling', 'Coupling', 'select', { options: ['Custom earmould', 'Open dome', 'Closed dome', 'Power dome', 'Headband / softband'] }), T('features', 'Features needed', 'text', { placeholder: 'e.g. Bluetooth, telecoil, remote microphone' }),
        T('targets', 'Prescription', 'select', { options: ['NAL-NL2', 'DSL v5 child', 'DSL v5 adult', 'Manufacturer first fit'] }), T('counselling', 'Counselling & expectations', 'textarea', { rows: 3 })] }] },
    'aud-ci': { discipline: 'audiology', label: 'Cochlear / brainstem implant candidacy', sections: [
      { title: 'Hearing', fields: [T('device', 'Being considered for', 'select', { options: ['Cochlear implant', 'Auditory brainstem implant', 'Hybrid / EAS', 'Bone-anchored'] }), T('aidedPta', 'Best aided thresholds, average (dB HL)', 'ears', { input: 'number' }),
        T('aidedSpeech', 'Best aided speech score (%)', 'ears', { input: 'number' }), T('trial', 'Hearing aid trial (months)', 'number')] },
      { title: 'Medical & imaging', fields: [T('mri', 'MRI', 'text', { placeholder: 'e.g. cochlear nerves present bilaterally' }), T('ct', 'CT', 'text'), T('nerve', 'Cochlear nerve', 'ears', { options: ['Present', 'Hypoplastic', 'Absent', 'Unknown'] }), T('aetiology', 'Aetiology', 'text')] },
      { title: 'Decision', fields: [T('team', 'Team (ENT, audiology, AVT, psychology)', 'text'), T('ear', 'Ear to implant', 'select', { options: ['Right', 'Left', 'Bilateral', 'Not yet decided'] }), T('decision', 'Recommendation', 'textarea', { rows: 3 })] }] },
    'ot-eval': { discipline: 'ot', label: 'Occupational therapy evaluation', sections: [
      { title: 'Background', fields: [T('concern', 'Main concerns (patient / family / school)', 'textarea', { rows: 3 }), T('history', 'Relevant history', 'textarea', { rows: 2 })] },
      { title: 'Standardised assessments', fields: [T('tests', 'Results', 'table', { cols: ['Test', 'Subtest / area', 'Score', 'Percentile / SS', 'Interpretation'], rows: 4 })] },
      { title: 'Daily living', fields: [T('feeding', 'Feeding', 'select', { options: ADL }), T('dressing', 'Dressing', 'select', { options: ADL }), T('toileting', 'Toileting', 'select', { options: ADL }), T('grooming', 'Grooming', 'select', { options: ADL })] },
      { title: 'Performance', fields: [T('fineMotor', 'Fine motor & handwriting', 'textarea', { rows: 2 }), T('sensory', 'Sensory processing', 'textarea', { rows: 2 }), T('visual', 'Visual perception', 'textarea', { rows: 2 }), T('impression', 'Impression & recommendations', 'textarea', { rows: 3 })] }] },
    'pt-eval': { discipline: 'pt', label: 'Physiotherapy evaluation', sections: [
      { title: 'Background', fields: [T('concern', 'Presenting problem', 'textarea', { rows: 2 }), T('pain', 'Pain (0–10)', 'number'), T('gmfcs', 'GMFCS level (if CP)', 'select', { options: ['', 'I', 'II', 'III', 'IV', 'V'] })] },
      { title: 'Range of motion & strength', fields: [T('rom', 'Range of motion (degrees)', 'table', { cols: ['Joint / movement', 'Right', 'Left', 'Normal'], rows: 4 }), T('mmt', 'Muscle strength (MMT 0–5)', 'table', { cols: ['Muscle group', 'Right', 'Left'], rows: 4 }), T('tone', 'Tone (e.g. Modified Ashworth)', 'text')] },
      { title: 'Function', fields: [T('balance', 'Balance', 'textarea', { rows: 2 }), T('gait', 'Gait & mobility aids', 'textarea', { rows: 2 }), T('outcome', 'Outcome measure (e.g. GMFM-66, Berg, TUG)', 'table', { cols: ['Measure', 'Score'], rows: 2 }), T('plan', 'Plan', 'textarea', { rows: 3 })] }] },
    'avt-eval': { discipline: 'avt', label: 'Auditory-verbal evaluation', sections: [
      { title: 'Hearing technology', fields: [T('devices', 'Devices worn', 'ears', { options: ['Hearing aid', 'Cochlear implant', 'ABI', 'Bone conduction', 'None'] }), T('wearTime', 'Wear time (hours a day)', 'number'), T('hearingAge', 'Hearing age (months since fitting / switch-on)', 'number')] },
      { title: 'Ling six-sound check', fields: [T('ling', 'Response', 'table', { cols: ['Sound', 'Detects', 'Identifies', 'Distance'], rows: 6, rowLabels: ['m', 'oo', 'ee', 'ah', 'sh', 's'] })] },
      { title: 'Listening & language', fields: [T('auditory', 'Auditory skill level', 'select', { options: ['Detection', 'Discrimination', 'Identification', 'Comprehension'] }), T('listening', 'Listening observations', 'textarea', { rows: 2 }),
        T('language', 'Receptive / expressive language', 'textarea', { rows: 2 }), T('parent', 'Parent coaching focus', 'textarea', { rows: 2 })] }] },
    'bt-eval': { discipline: 'bt', label: 'Behaviour assessment (FBA)', sections: [
      { title: 'Target behaviours', fields: [T('targets', 'Behaviours', 'table', { cols: ['Behaviour', 'Operational definition', 'Frequency / day', 'Duration', 'Intensity'], rows: 3 })] },
      { title: 'Observation', fields: [T('abc', 'Antecedent – Behaviour – Consequence notes', 'textarea', { rows: 4 }), T('settings', 'Settings observed', 'text'), T('function', 'Likely function', 'select', { options: ['Attention', 'Escape / avoidance', 'Access to tangibles', 'Sensory / automatic', 'Unclear'] })] },
      { title: 'Plan', fields: [T('replacement', 'Replacement behaviours', 'textarea', { rows: 2 }), T('strategies', 'Strategies (prevention, teaching, response)', 'textarea', { rows: 3 }), T('measure', 'How progress is measured', 'text')] }] },
    'med-consult': { discipline: 'medical', label: 'Consultation', sections: [
      { title: 'History', fields: [T('complaint', 'Presenting complaint', 'textarea', { rows: 2 }), T('history', 'History of presenting illness', 'textarea', { rows: 3 }), T('past', 'Past, birth & developmental history', 'textarea', { rows: 2 }),
        T('meds', 'Medications', 'text'), T('allergies', 'Allergies', 'text'), T('family', 'Family history', 'text')] },
      { title: 'Examination', fields: [T('weight', 'Weight (kg)', 'number', { step: 0.1 }), T('height', 'Height (cm)', 'number', { step: 0.1 }), T('hc', 'Head circumference (cm)', 'number', { step: 0.1 }), T('exam', 'Findings', 'textarea', { rows: 4 })] },
      { title: 'Assessment & plan', fields: [T('impression', 'Impression / diagnosis', 'textarea', { rows: 2 }), T('investigations', 'Investigations', 'table', { cols: ['Test', 'Reason', 'Result'], rows: 3 }), T('plan', 'Plan & prescriptions', 'textarea', { rows: 3 }), T('review', 'Review on', 'date')] }] },
    'med-neuro': { discipline: 'medical', specialty: 'neuro', label: 'Neurological examination', sections: [
      { title: 'Neurology', fields: [T('cranial', 'Cranial nerves', 'textarea', { rows: 2 }), T('motor', 'Motor (tone, power, reflexes)', 'textarea', { rows: 3 }), T('sensory', 'Sensory', 'text'), T('coordination', 'Coordination & gait', 'text'),
        T('seizures', 'Seizures', 'select', { options: ['None', 'Controlled', 'Uncontrolled', 'Under evaluation'] }), T('eeg', 'EEG / imaging', 'textarea', { rows: 2 }), T('impression', 'Impression & plan', 'textarea', { rows: 3 })] }] },
    'med-ent': { discipline: 'medical', specialty: 'ent', label: 'ENT examination', sections: [
      { title: 'Ears, nose and throat', fields: [T('otoscopy', 'Otoscopy', 'ears', { options: ['Normal', 'Wax', 'Effusion', 'Perforation', 'Retraction', 'Discharge', 'Grommet in place'] }), T('tuning', 'Tuning fork (Rinne / Weber)', 'text'),
        T('nose', 'Nose & sinuses', 'text'), T('throat', 'Oral cavity & throat (tonsils, palate)', 'text'), T('airway', 'Airway / sleep concerns', 'text'), T('impression', 'Impression & plan', 'textarea', { rows: 3 }),
        T('surgery', 'Surgery advised', 'select', { options: ['None', 'Grommets', 'Adenotonsillectomy', 'Cochlear implant', 'Other'] })] }] },
    'med-paeds': { discipline: 'medical', specialty: 'paeds', label: 'Developmental screen', sections: [
      { title: 'Milestones', fields: [T('milestones', 'Domains', 'table', { cols: ['Domain', 'Age level (months)', 'Concern'], rows: 5, rowLabels: ['Gross motor', 'Fine motor', 'Language', 'Social', 'Self-care'] }),
        T('screen', 'Screening tool & result', 'text'), T('impression', 'Impression & referrals', 'textarea', { rows: 3 })] }] }
  };
  TEMPLATES['med-devpaeds'] = Object.assign({}, TEMPLATES['med-paeds'], { specialty: 'devpaeds' });

  /* ---------- audiology: first visit, more tests, and the hearing aid journey (one form per stage) ---------- */
  const REFERRED_BY = ['Walk-in / self', 'Paediatrician', 'ENT', 'Another department here', 'Outside doctor', 'School', 'Newborn screening', 'Online request', 'Other'];
  const YNU = ['Yes', 'No', 'Not sure'];
  const FREQ4 = ['500 Hz', '1 kHz', '2 kHz', '4 kHz'];
  const FREQ6 = ['250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '6 kHz'];
  const HA_ITEMS = ['Carry case', 'Charger', 'Batteries', 'Cleaning kit', 'Wax guards', 'Spare domes', 'Earmoulds', 'Warranty card', 'User guide', 'Remote / app set up', 'Remote microphone'];
  const HA_COUNSEL = ['Putting in and taking out', 'Cleaning and wax guards', 'Battery or charging', 'Wearing schedule', 'Phone, TV and app', 'Whistling (feedback): what to do', 'Not working: what to check first', 'Keeping dry and safe', 'When to come back'];
  Object.assign(TEMPLATES, {
    'aud-history': { discipline: 'audiology', label: 'First visit & case history', first: true, sections: [
      { title: 'First visit', fields: [T('referredBy', 'Referred by', 'select', { options: REFERRED_BY }), T('referrer', 'Referrer’s name', 'text'), T('firstVisit', 'First date in audiology', 'date'),
        T('complaint', 'Chief complaint (in the family’s words)', 'textarea', { rows: 3 })] },
      { title: 'Hearing history', fields: [T('ear', 'Which ear', 'select', { options: ['Right', 'Left', 'Both', 'Not sure'] }), T('onset', 'Onset', 'select', { options: ['Suddenly', 'Slowly', 'Since birth', 'Not sure'] }),
        T('duration', 'How long', 'text', { placeholder: 'e.g. 6 months' }), T('tinnitus', 'Tinnitus (ringing)', 'select', { options: ['Yes', 'No', 'Sometimes'] }), T('vertigo', 'Giddiness / vertigo', 'select', { options: YNU }),
        T('discharge', 'Ear pain or discharge', 'select', { options: YNU }), T('noise', 'Noise exposure', 'select', { options: YNU }), T('previous', 'Earlier hearing tests or hearing aids', 'textarea', { rows: 2 })] },
      { title: 'Background', fields: [T('birth', 'Birth history (term, NICU, jaundice, newborn screen)', 'textarea', { rows: 2 }), T('development', 'Speech and development', 'textarea', { rows: 2 }),
        T('medical', 'Medical history and medicines', 'textarea', { rows: 2 }), T('family', 'Family history of hearing loss', 'text')] },
      { title: 'Plan', fields: [T('tests', 'Tests planned', 'checks', { options: ['Pure-tone audiometry', 'Tympanometry & reflexes', 'OAE', 'ABR', 'ASSR', 'Speech audiometry', 'Behavioural tests (child)'] }), T('plan', 'Plan', 'textarea', { rows: 2 })] }] },
    'aud-assr': { discipline: 'audiology', label: 'Auditory steady-state response (ASSR)', sections: [
      { title: 'ASSR', fields: [T('state', 'State', 'select', { options: ['Natural sleep', 'Sedated', 'Awake'] }), T('transducer', 'Transducer', 'select', { options: ['Insert earphones', 'Bone conductor'] }),
        T('thresholds', 'Thresholds (dB eHL)', 'table', { cols: ['Frequency', 'Right', 'Left'], rows: 4, rowLabels: FREQ4 }), T('interpretation', 'Interpretation', 'textarea', { rows: 3 })] }] },
    'aud-paeds': { discipline: 'audiology', label: 'Behavioural tests for young children (BOA, VRA, play)', sections: [
      { title: 'Test', fields: [T('method', 'Method', 'select', { options: ['Behavioural observation (BOA)', 'Visual reinforcement (VRA)', 'Conditioned play (CPA)'] }), T('condition', 'Condition', 'select', { options: ['Sound field', 'Insert earphones', 'Headphones', 'Bone conduction'] }),
        T('responses', 'Minimum response levels (dB HL)', 'table', { cols: ['Frequency / stimulus', 'Right', 'Left', 'Sound field'], rows: 6, rowLabels: ['500 Hz', '1 kHz', '2 kHz', '4 kHz', 'Speech', 'Ling sounds'] }),
        T('reliability', 'Reliability', 'select', { options: ['Good', 'Fair', 'Poor'] }), T('interpretation', 'Interpretation', 'textarea', { rows: 3 })] }] },
    'aud-aided': { discipline: 'audiology', label: 'Aided testing', sections: [
      { title: 'Aided', fields: [T('devices', 'Devices worn', 'ears', { options: ['Hearing aid', 'Cochlear implant', 'Bone conduction', 'None'] }),
        T('thresholds', 'Aided thresholds, sound field (dB HL)', 'table', { cols: ['Frequency', 'Right aided', 'Left aided', 'Both'], rows: 6, rowLabels: FREQ6 }),
        T('quiet', 'Aided speech in quiet (%)', 'ears', { input: 'number' }), T('noiseScore', 'Aided speech in noise (%)', 'ears', { input: 'number' }), T('ling', 'Ling six sounds detected', 'text', { placeholder: 'e.g. all six at 1 m' }),
        T('interpretation', 'Interpretation', 'textarea', { rows: 3 })] }] },
    'ha-recommend': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: recommendation', sections: [
      { title: 'Recommendation', fields: [T('ears', 'Which ear', 'select', { options: ['Right', 'Left', 'Both'] }), T('style', 'Type of aid suggested', 'select', { options: ['BTE', 'RIC / RITE', 'ITE', 'ITC / CIC', 'Bone conduction / BAHA', 'CROS / BiCROS'] }),
        T('why', 'Based on (tests and findings)', 'textarea', { rows: 2 }), T('told', 'What the family was told, and what they agreed', 'textarea', { rows: 3 })] }] },
    'ha-trial': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: trial', sections: [
      { title: 'Aids tried', fields: [T('aids', 'Aids', 'table', { cols: ['Maker & model', 'Style', 'Ear', 'From', 'To'], rows: 3 }), T('programs', 'Programs set', 'text')] },
      { title: 'How it went', fields: [T('aided', 'Aided results', 'textarea', { rows: 2 }), T('feedback', 'Patient / family feedback', 'textarea', { rows: 3 }),
        T('decision', 'Decision', 'select', { options: ['Go ahead', 'Try another aid', 'Not now'] }), T('reason', 'Why', 'textarea', { rows: 2 })] }] },
    'ha-order': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: order', sections: [
      { title: 'Order', fields: [T('model', 'Maker & model', 'text'), T('ears', 'Ear', 'select', { options: ['Right', 'Left', 'Both'] }), T('colour', 'Colour', 'text'), T('receiver', 'Receiver / tube size', 'text'),
        T('impressions', 'Earmould impressions taken on', 'date'), T('impressionsBy', 'Impressions taken by', 'text'), T('orderedOn', 'Ordered on', 'date'), T('supplier', 'Supplier', 'text'),
        T('expected', 'Expected on', 'date'), T('quote', 'Quote', 'text'), T('payment', 'Payment', 'select', { options: ['Paid in full', 'Advance paid', 'Insurance / scheme', 'Due', 'Waived'] })] }] },
    'ha-fit': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: fitting', sections: [
      { title: 'Fitting', fields: [T('serial', 'Serial numbers', 'ears'), T('software', 'Fitting software', 'text', { placeholder: 'e.g. Phonak Target 9' }),
        T('target', 'Prescription target', 'select', { options: ['NAL-NL2', 'DSL v5 child', 'DSL v5 adult', 'Manufacturer first fit'] }), T('programs', 'Programs', 'text'), T('notes', 'Notes', 'textarea', { rows: 2 })] }] },
    'ha-rem': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: real-ear measurements (REM)', sections: [
      { title: 'Measurement', fields: [T('kind', 'Measured', 'checks', { options: ['REUR', 'REOR', 'REAR', 'REIG', 'RECD (children)', 'Feedback test'] }), T('equipment', 'Equipment', 'text', { placeholder: 'e.g. Affinity, Aurical, Verifit' }),
        T('match', 'Difference from target (dB, + above / − below)', 'table', { cols: ['Frequency', 'Right 55 dB', 'Right 65 dB', 'Left 55 dB', 'Left 65 dB'], rows: 6, rowLabels: FREQ6 }),
        T('within', 'Within ±5 dB of target up to 4 kHz', 'select', { options: ['Yes', 'Mostly', 'No'] }), T('changes', 'Changes made after REM', 'textarea', { rows: 2 })] }] },
    'ha-handover': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: handover', sections: [
      { title: 'Who collected it', fields: [T('handedOn', 'Handed over on', 'date'), T('handedAt', 'Time', 'text', { placeholder: 'e.g. 11:30' }),
        T('collectedBy', 'Collected by', 'select', { options: ['The patient', 'Parent', 'Guardian', 'Spouse', 'Other family member', 'Carer', 'Someone else'] }), T('collector', 'Their name', 'text'),
        T('relation', 'Relationship to the patient', 'text'), T('idSeen', 'Identity', 'select', { options: ['Known to the clinic', 'ID document seen', 'Not checked'] }), T('signature', 'Signature of the person collecting', 'signature')] },
      { title: 'What went home', fields: [T('serial', 'Serial numbers handed over', 'ears'), T('serialsMatch', 'Serial numbers match the order', 'check'), T('items', 'Items', 'checks', { options: HA_ITEMS }),
        T('warrantyFrom', 'Warranty from', 'date'), T('warrantyTo', 'Warranty to', 'date'), T('payment', 'Payment', 'select', { options: ['Paid in full', 'Balance paid today', 'Insurance / scheme', 'Due', 'Waived'] })] },
      { title: 'Counselling given', fields: [T('counselling', 'Covered', 'checks', { options: HA_COUNSEL }), T('nextVisit', 'Next visit', 'date'), T('notes', 'Notes', 'textarea', { rows: 2 })] }] },
    'ha-followup': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: follow-up', sections: [
      { title: 'Follow-up', fields: [T('when', 'Which visit', 'select', { options: ['2 weeks', '3 months', '6 months', 'Yearly', 'Unplanned'] }), T('wear', 'Wear time from datalogging (hours a day)', 'number', { step: 0.1 }),
        T('concerns', 'Concerns raised', 'textarea', { rows: 2 }), T('adjust', 'Adjustments made', 'textarea', { rows: 2 }), T('aided', 'Aided results', 'text'), T('next', 'Next follow-up', 'date')] }] },
    'ha-repair': { discipline: 'audiology', journey: 'ha', label: 'Hearing aid: repair, remould or replacement', sections: [
      { title: 'Repair', fields: [T('what', 'What', 'select', { options: ['Repair', 'New earmould', 'Loaner given', 'Replacement'] }), T('ear', 'Ear', 'select', { options: ['Right', 'Left', 'Both'] }),
        T('problem', 'Problem', 'textarea', { rows: 2 }), T('sentOn', 'Sent on', 'date'), T('backOn', 'Back on', 'date'), T('loaner', 'Loaner serial', 'text'), T('dueReplace', 'Replacement due', 'date')] }] },
    'sped-eval': { discipline: 'sped', label: 'Educational assessment', first: true, sections: [
      { title: 'School', fields: [T('school', 'School and class', 'text'), T('board', 'Board and medium of instruction', 'text'), T('concern', 'Concerns (family and teachers)', 'textarea', { rows: 3 })] },
      { title: 'Current levels', fields: [T('levels', 'Working at', 'table', { cols: ['Area', 'Level (class)', 'Notes'], rows: 6, rowLabels: ['Reading', 'Writing', 'Spelling', 'Maths', 'Comprehension', 'Attention & organisation'] }),
        T('tests', 'Tests used and scores', 'table', { cols: ['Test', 'Score', 'Interpretation'], rows: 3 })] },
      { title: 'Summary', fields: [T('strengths', 'Strengths and how they learn best', 'textarea', { rows: 2 }), T('impression', 'Impression', 'textarea', { rows: 2 }), T('recommendations', 'Recommendations (school and home)', 'textarea', { rows: 3 })] }] },
    'sped-iep': { discipline: 'sped', label: 'Individual education plan (IEP)', sections: [
      { title: 'Goals', fields: [T('goals', 'Goals', 'table', { cols: ['Area', 'Goal', 'How measured', 'By when'], rows: 4 })] },
      { title: 'Support', fields: [T('accommodations', 'Accommodations (seating, extra time, reader, scribe…)', 'textarea', { rows: 3 }), T('support', 'Support in class and at home', 'textarea', { rows: 2 }),
        T('school', 'Agreed with the school (name, date)', 'text'), T('review', 'Review on', 'date'), T('plan', 'Plan', 'textarea', { rows: 2 })] }] },
    'sped-obs': { discipline: 'sped', label: 'Classroom observation', sections: [
      { title: 'Observation', fields: [T('setting', 'Setting and lesson', 'text'), T('observed', 'What was observed', 'textarea', { rows: 4 }), T('peers', 'With peers', 'textarea', { rows: 2 }),
        T('teacher', 'What the teacher does that helps', 'textarea', { rows: 2 }), T('recommendations', 'Recommendations', 'textarea', { rows: 3 })] }] }
  });
  /* The hearing aid journey, in order. Each stage is a form; a stage is done when one of its forms is completed. */
  const HA_STAGES = [['ha-recommend', 'Recommended'], ['ha-trial', 'Trial'], ['ha-order', 'Ordered'], ['ha-fit', 'Fitted'], ['ha-rem', 'Real-ear check'], ['ha-handover', 'Handed over'], ['ha-followup', 'Follow-ups']];
  function haJourney(evaluations) {
    const list = (evaluations || []).filter(function (e) { return (TEMPLATES[e.template] || {}).journey === 'ha'; });
    const stages = HA_STAGES.map(function (st) {
      const mine = list.filter(function (e) { return e.template === st[0]; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      const done = mine.filter(function (e) { return e.status === 'completed'; });
      return { template: st[0], label: st[1], done: done.length > 0, count: done.length, draft: mine.some(function (e) { return e.status !== 'completed'; }), last: mine[0] || null };
    });
    let current = -1;
    stages.forEach(function (s2, i) { if (s2.done) current = i; });
    return { started: list.length > 0, stages: stages, current: current, next: stages[current + 1] || null,
      repairs: list.filter(function (e) { return e.template === 'ha-repair'; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }) };
  }
  /* One line for the handover: who collected the aid and when. */
  function handoverLine(ev) {
    const d = (ev && ev.data) || {};
    if (!ev) return '';
    return [d.collector ? d.collector + (d.relation ? ' (' + d.relation + ')' : '') : d.collectedBy, d.handedOn, d.handedAt].filter(Boolean).join(' · ');
  }

  /* Templates a department uses: its discipline's own, plus the medical ones for its specialty. */
  function templatesFor(dept) {
    if (!dept) return [];
    return Object.keys(TEMPLATES).filter(function (k) {
      const t = TEMPLATES[k];
      return t.discipline === dept.discipline && (!t.specialty || t.specialty === dept.specialty);
    });
  }

  /* Goal areas per discipline (speech keeps its own list in the app). */
  const DISCIPLINE_AREAS = {
    audiology: ['Device use', 'Listening', 'Tinnitus', 'Communication strategies', 'Other'],
    ot: ['Fine motor', 'Handwriting', 'Sensory regulation', 'Self-care', 'Visual perception', 'Play', 'Other'],
    pt: ['Gross motor', 'Strength', 'Balance', 'Gait', 'Range of motion', 'Endurance', 'Other'],
    avt: ['Auditory skills', 'Listening & spoken language', 'Speech', 'Parent coaching', 'Other'],
    bt: ['Reduce behaviour', 'Replacement skill', 'Communication', 'Social skills', 'Daily routines', 'Other'],
    medical: ['Medical management', 'Medication', 'Monitoring', 'Other'],
    sped: ['Reading', 'Writing', 'Maths', 'Attention & organisation', 'Social & classroom skills', 'Life skills', 'Other']
  };

  /* WHO 2021 grades of hearing loss from a four-frequency average (500, 1000, 2000, 4000 Hz). */
  function hearingGrade(db) {
    if (db == null || isNaN(db)) return '';
    if (db < 20) return 'Normal';
    if (db < 35) return 'Mild';
    if (db < 50) return 'Moderate';
    if (db < 65) return 'Moderately severe';
    if (db < 80) return 'Severe';
    if (db < 95) return 'Profound';
    return 'Complete or total';
  }
  function num(v) { return v === '' || v == null || isNaN(Number(v)) ? null : Number(v); }
  /* Four-frequency average for each ear (air conduction), with its grade. No-response points count as 120 dB. */
  function audiogramSummary(ag) {
    const out = {};
    EARS.forEach(function (e) {
      const air = (((ag || {})[e] || {}).air) || {};
      const nr = (((ag || {})[e] || {}).nr) || {};
      const v = [500, 1000, 2000, 4000].map(function (f) { return nr[f] ? 120 : num(air[f]); });
      if (v.some(function (x) { return x == null; })) { out[e] = { pta: null, grade: '' }; return; }
      const pta = Math.round(v.reduce(function (a, b) { return a + b; }, 0) / 4 * 10) / 10;
      out[e] = { pta: pta, grade: hearingGrade(pta) };
    });
    return out;
  }
  /* Air–bone gap at each bone frequency, for spotting a conductive component (gap ≥ 15 dB). */
  function airBoneGaps(ag) {
    const out = {};
    EARS.forEach(function (e) {
      const x = (ag || {})[e] || {};
      out[e] = AG_BONE.map(function (f) { const a = num((x.air || {})[f]), b = num((x.bone || {})[f]); return a == null || b == null ? null : a - b; });
    });
    return out;
  }

  /* Word recognition rating (Goetzinger): 90–100 excellent, 78–88 good, 66–76 fair, 54–64 poor, below that very poor. */
  function wrsRating(pct) {
    if (pct == null) return '';
    return pct >= 90 ? 'Excellent' : pct >= 78 ? 'Good' : pct >= 66 ? 'Fair' : pct >= 54 ? 'Poor' : 'Very poor';
  }
  /* Three-frequency PTA (500, 1k, 2k) for SRT agreement. */
  function pta3(ag, e) {
    const x = (ag || {})[e] || {};
    const v = [500, 1000, 2000].map(function (f) { return (x.nr || {})[f] ? null : num((x.air || {})[f]); });
    return v.some(function (y) { return y == null; }) ? null : Math.round(v.reduce(function (a, b) { return a + b; }, 0) / 3 * 10) / 10;
  }
  /*
   * Speech audiometry per ear, cross-checked: SRT against the three-frequency PTA (agree within 10 dB), dynamic range
   * (UCL − SRT), WRS rating, WRS level at least 30 dB above SRT, and masking when the ears differ by 40 dB or more.
   * ag: the patient's audiogram, if any. Returns { R, L, flags }.
   */
  function speechChecks(d, ag) {
    d = d || {};
    const g = function (k, e) { return num((d[k] || {})[e]); };
    const out = { flags: [] };
    EARS.forEach(function (e) {
      const side = e === 'R' ? 'Right' : 'Left', o = e === 'R' ? 'L' : 'R';
      const r = { srt: g('srt', e), wrs: g('wrs', e), wrsLevel: g('wrsLevel', e), mcl: g('mcl', e), ucl: g('ucl', e), pta3: pta3(ag, e) };
      r.dr = r.srt != null && r.ucl != null ? r.ucl - r.srt : null;
      r.rating = wrsRating(r.wrs);
      if (r.srt != null && r.pta3 != null && Math.abs(r.srt - r.pta3) > 10) out.flags.push(side + ': SRT ' + r.srt + ' vs PTA ' + r.pta3 + ' dB HL, differ by more than 10 dB. Recheck reliability.');
      if (r.srt != null && r.wrsLevel != null && r.wrsLevel - r.srt < 30) out.flags.push(side + ': WRS presented ' + (r.wrsLevel - r.srt) + ' dB above SRT. Under 30 dB may underestimate the score.');
      if (r.mcl != null && r.ucl != null && r.mcl >= r.ucl) out.flags.push(side + ': MCL is not below UCL.');
      if (r.dr != null && r.dr < 20) out.flags.push(side + ': dynamic range ' + r.dr + ' dB. Narrow: limit output when fitting.');
      const oSrt = g('srt', o);
      if (r.srt != null && oSrt != null && r.srt - oSrt >= 40 && g('srtMask', e) == null && d.srtMask) out.flags.push(side + ': SRT is 40 dB or more worse than the other ear. Masking needed; none recorded.');
      out[e] = r;
    });
    return out;
  }
  function speechLine(d) {
    const c = speechChecks(d);
    return EARS.map(function (e) {
      const r = c[e], bits = [];
      if (r.srt != null) bits.push('SRT ' + r.srt);
      if (r.wrs != null) bits.push('WRS ' + r.wrs + '%');
      return bits.length ? e + ': ' + bits.join(', ') : '';
    }).filter(Boolean).join(' · ');
  }

  /* One line for lists and letters, e.g. "R: Moderate (42 dB HL) · L: Mild (28 dB HL)". */
  function evaluationSummary(ev) {
    const d = ev.data || {};
    if (ev.template === 'aud-pta') {
      const s = audiogramSummary(d.audiogram);
      return EARS.map(function (e) { return s[e].pta == null ? '' : e + ': ' + s[e].grade + ' (' + s[e].pta + ' dB HL)'; }).filter(Boolean).join(' · ');
    }
    if (ev.template === 'aud-speech') return speechLine(d);
    if (ev.template === 'ha-handover') { const h = handoverLine(ev); return h ? 'Collected by ' + h : ''; }
    if (ev.template === 'ha-order') return [d.model, d.ears, d.expected ? 'expected ' + d.expected : ''].filter(Boolean).join(' · ');
    if (ev.template === 'aud-history' && d.complaint) return String(d.complaint).split('\n')[0].slice(0, 140);
    const keys = ['impression', 'interpretation', 'decision', 'plan', 'told', 'changes', 'adjust', 'recommendations'];
    for (let i = 0; i < keys.length; i++) if (d[keys[i]]) return String(d[keys[i]]).split('\n')[0].slice(0, 140);
    return '';
  }

  /* ---------- hearing devices ---------- */
  const DEVICE_TYPES = { 'hearing-aid': 'Hearing aid', ci: 'Cochlear implant', abi: 'Auditory brainstem implant', 'bone-anchored': 'Bone-anchored / bone conduction', 'remote-mic': 'Remote microphone' };
  const MAKERS = {
    'hearing-aid': ['Phonak', 'Oticon', 'Signia', 'ReSound', 'Widex', 'Starkey', 'Bernafon', 'Unitron', 'Rexton', 'Other'],
    ci: ['Cochlear', 'MED-EL', 'Advanced Bionics', 'Oticon Medical', 'Other'],
    abi: ['Cochlear', 'MED-EL', 'Other'],
    'bone-anchored': ['Cochlear', 'Oticon Medical', 'MED-EL', 'Other'],
    'remote-mic': ['Phonak', 'Oticon', 'Cochlear', 'Other']
  };
  const FITTING_KINDS = { fit: 'First fit', 'fine-tune': 'Fine-tuning', rem: 'Real-ear verification', activation: 'Switch-on (activation)', mapping: 'Mapping', check: 'Device check', repair: 'Repair / replacement' };
  /* Electrode count on the array, for the mapping table (CI and ABI). */
  function electrodeCount(device) {
    if (!device || (device.type !== 'ci' && device.type !== 'abi')) return 0;
    if (device.type === 'abi') return device.maker === 'MED-EL' ? 12 : 21;
    return { Cochlear: 22, 'MED-EL': 12, 'Advanced Bionics': 16, 'Oticon Medical': 20 }[device.maker] || 22;
  }
  /* Devices due a check: warranty ending within 60 days, or no fitting/check for 6 months. */
  function deviceAlerts(device, fittings, today) {
    today = today || todayISO();
    const out = [];
    if (device.status && device.status !== 'active') return out;
    if (device.warrantyTo && device.warrantyTo >= today && device.warrantyTo <= addDays(today, 60)) out.push('Warranty ends ' + device.warrantyTo);
    if (device.warrantyTo && device.warrantyTo < today) out.push('Out of warranty');
    const last = (fittings || []).filter(function (f) { return f.deviceId === device.id; }).map(function (f) { return f.at; }).sort().pop() || device.fittedAt;
    if (last && last < addDays(today, -183)) out.push('No review for 6 months');
    return out;
  }

  /*
   * A fitting session from the fitting PC bridge, matched to a patient and device. The bridge reports the patient's
   * number as the fitting software holds it (TJS case code, entered as the Noah patient number) and each device's serial.
   */
  function matchBridgeSession(state, sess) {
    const ref = String((sess.patient || {}).number || '').trim().toUpperCase();
    const p = ref && (state.patients || []).find(function (x) { return String(x.caseCode || '').toUpperCase() === ref; });
    const devices = (sess.devices || []).map(function (d) {
      const serial = String(d.serial || '').trim();
      const existing = p && serial && (state.devices || []).find(function (x) { return x.patientId === p.id && x.serial === serial; });
      return { incoming: d, existing: existing || null };
    });
    return { patient: p || null, devices: devices, already: (state.fittings || []).some(function (f) { return f.bridgeRef && f.bridgeRef === sess.id; }) };
  }

  /* ---------- department rules: leave, materials, team ---------- */

  /*
   * Who handles someone's leave. Clinicians and students: their own department's supervisor. Supervisors, and anyone
   * in a department without one: the director (organisation lead).
   */
  function leaveApprovers(state, user) {
    const users = state.users || [];
    const leads = users.filter(isOrgLead).map(function (u) { return u.id; });
    if (!user || user.role === 'supervisor' || !user.deptId) return leads.filter(function (id) { return id !== (user && user.id); });
    const heads = users.filter(function (u) { return u.role === 'supervisor' && u.deptId === user.deptId && u.id !== user.id; }).map(function (u) { return u.id; });
    return heads.length ? heads : leads;
  }
  function handlesLeaveOf(state, viewer, userId) {
    const who = (state.users || []).find(function (u) { return u.id === userId; });
    return !!viewer && leaveApprovers(state, who).indexOf(viewer.id) >= 0;
  }

  /*
   * Accounts: the Administrator manages anyone (new accounts wait for the director's approval); a department supervisor manages the clinicians and students of their own
   * department (not supervisors, the front desk or other departments).
   */
  function canManageAccount(manager, target) {
    if (!manager || !target) return false;
    // The director's own account is theirs (and another director's): the Administrator manages everyone else.
    if (runsAdmin(manager)) return !isOrgLead(target) || isOrgLead(manager);
    return isDeptHead(manager) && target.deptId === manager.deptId && ['therapist', 'student', 'diagnostician'].indexOf(target.role) >= 0;
  }

  /* Materials belong to a department. The director sees them all; nobody lends between departments. */
  function canSeeMaterial(user, m) {
    if (!user || !m) return false;
    if (isOrgLead(user)) return true;
    if (user.role === 'admin' || user.role === 'manager') return false;
    return (m.deptId || '') === (user.deptId || '');
  }

  /* Colleagues in the same department (the director's colleagues are everyone). */
  function sameDepartment(viewer, other) {
    if (!viewer || !other) return false;
    if (isOrgLead(viewer)) return true;
    return (viewer.deptId || '') === (other.deptId || '');
  }

  /* Can this patient be allotted to this clinician? */
  function canAllot(p, assignee) {
    if (!assignee) return { ok: false, reason: 'Choose who will take the case.' };
    const c = p.consent || {};
    if (!c.therapy) return { ok: false, reason: 'Consent for therapy has not been recorded.' };
    if (assignee.role === 'student' && !c.students) return { ok: false, reason: 'No consent for student clinicians. Allot to a qualified therapist, or record consent first.' };
    return { ok: true };
  }

  function addYears(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return toISODate(new Date(y + n, m - 1, d));
  }

  /* Discharged records whose retention period has run out. */
  function isPastRetention(p, years, today) {
    return p.status === 'discharged' && !!p.dischargedAt && addYears(p.dischargedAt, Number(years) || 0) <= (today || todayISO());
  }

  const DOC_TYPES = {
    'pre-assessment': { label: 'Pre-assessment', perSession: false },
    'lesson-plan': { label: 'Lesson plan', perSession: true },
    'session-report': { label: 'Session report', perSession: true },
    'conclusion': { label: 'Conclusion report', perSession: false }
  };
  const DOC_FIELDS = {
    'pre-assessment': [
      ['background', 'Background & case history', 4], ['assessments', 'Assessments used', 3], ['findings', 'Findings & baseline', 4],
      ['impressions', 'Clinical impressions', 3], ['goals', 'Proposed long- and short-term goals', 4], ['plan', 'Intervention plan', 3]],
    'lesson-plan': [
      ['objectives', 'Objectives (SMART)', 4], ['procedure', 'Activities & procedure', 5], ['materials', 'Materials', 2],
      ['cueing', 'Cueing hierarchy & reinforcement', 3], ['carryover', 'Home practice / carry-over', 2], ['backup', 'Back-up plan', 2]],
    'session-report': [
      ['subjective', 'S – Subjective', 3], ['objective', 'O – Objective (data)', 5], ['assessment', 'A – Assessment', 3], ['plan', 'P – Plan', 3]],
    'conclusion': [
      ['summary', 'Summary of intervention', 4], ['outcomes', 'Goal outcomes', 5], ['recommendations', 'Recommendations', 3], ['discharge', 'Discharge or continuation plan', 2]]
  };
  const DOC_STATUS = { draft: 'Draft', submitted: 'Awaiting review', approved: 'Approved', returned: 'Changes requested' };

  /*
   * Coursework for each discipline: the same four documents (first assessment, plan before a session, report after it,
   * conclusion at discharge), with each discipline's own sections. Speech therapy keeps DOC_TYPES / DOC_FIELDS above.
   * [key, label, rows, hint]
   */
  const SOAP = [['subjective', 'S – what the person or family reported', 3], ['objective', 'O – what was observed and measured', 4], ['assessment', 'A – analysis', 3], ['plan', 'P – plan', 3]];
  const COURSEWORK = {
    audiology: {
      labels: { 'pre-assessment': 'Case history & test plan', 'lesson-plan': 'Session plan', 'session-report': 'Session report', conclusion: 'Case conclusion' },
      fields: {
        'pre-assessment': [['reason', 'Reason for referral', 2], ['history', 'Case history', 4, 'Hearing, ears, development, family, noise, tinnitus'], ['otoscopy', 'Otoscopy findings', 2],
          ['battery', 'Test battery planned', 3, 'PTA, tympanometry, OAE, ABR, speech'], ['expected', 'Expected findings and why', 3], ['signoff', 'Supervisor sign-off before testing', 1, 'Name and date']],
        'lesson-plan': [['aim', 'Aim of the session', 2], ['procedure', 'Procedure and test order', 4], ['equipment', 'Equipment and calibration check', 2], ['infection', 'Infection control', 2],
          ['counselling', 'Counselling points for the family', 3], ['backup', 'Back-up plan', 2, 'e.g. if the child will not condition']],
        'session-report': [['tests', 'Tests done and results', 4], ['interpretation', 'Interpretation', 3], ['devices', 'Device actions', 3, 'Fit, adjust, real-ear check'],
          ['counselling', 'Counselling given', 2], ['plan', 'Plan and next appointment', 2]],
        conclusion: [['summary', 'Summary of findings', 4], ['management', 'Management', 3, 'Devices, referrals'], ['outcomes', 'Outcome measures', 3, 'COSI, APHAB, PEACH or LittlEARS'], ['followup', 'Follow-up plan', 2]]
      }
    },
    avt: {
      labels: { 'pre-assessment': 'Initial assessment', 'lesson-plan': 'Lesson plan', 'session-report': 'Session report', conclusion: 'Conclusion' },
      fields: {
        'pre-assessment': [['hearing', 'Hearing history and technology', 3], ['auditory', 'Auditory skills baseline', 3, 'Ling six sounds; detection to comprehension'], ['language', 'Language and speech level', 3],
          ['family', 'Family’s goals', 2], ['targets', 'Proposed targets', 4, 'Audition, language, speech, cognition, communication']],
        'lesson-plan': [['targets', 'Targets for each area', 4], ['activities', 'Activities and listening strategies', 4, 'Acoustic highlighting, wait time'], ['coaching', 'Parent coaching focus', 2],
          ['materials', 'Materials', 2], ['carryover', 'Carry-over at home', 2]],
        'session-report': [['device', 'Device check', 1, 'Ling six result'], ['performance', 'Performance on each target', 4], ['parent', 'Parent participation', 2], ['plan', 'Plan', 2]],
        conclusion: [['progress', 'Progress in each area', 4], ['listeningAge', 'Listening age compared with actual age', 2], ['recommendations', 'Recommendations', 3, 'School, devices, follow-up']]
      }
    },
    ot: {
      labels: { 'pre-assessment': 'Initial assessment', 'lesson-plan': 'Session plan', 'session-report': 'Session report', conclusion: 'Conclusion' },
      fields: {
        'pre-assessment': [['profile', 'Occupational profile', 3, 'What the person needs and wants to do'], ['assessments', 'Assessments used and scores', 3], ['performance', 'Performance areas', 3, 'Self-care, play, school or work'],
          ['factors', 'Client factors', 3, 'Sensory, motor, visual perception'], ['goals', 'Goals agreed with the family', 3, 'COPM style']],
        'lesson-plan': [['goals', 'Goals for the session', 3], ['activities', 'Graded activities', 4], ['sensory', 'Sensory strategy', 2], ['equipment', 'Equipment', 2], ['home', 'Home programme', 2]],
        'session-report': SOAP,
        conclusion: [['outcomes', 'Outcomes', 4, 'COPM performance and satisfaction scored again'], ['recommendations', 'Recommendations', 3], ['strategies', 'Strategies for home and school', 3]]
      }
    },
    pt: {
      labels: { 'pre-assessment': 'Initial assessment', 'lesson-plan': 'Session plan', 'session-report': 'Session report', conclusion: 'Conclusion' },
      fields: {
        'pre-assessment': [['subjective', 'Subjective', 3, 'History, pain, function, what matters to them'], ['objective', 'Objective', 4, 'Range of motion, strength, tone, balance, gait'],
          ['measures', 'Baseline outcome measures', 2, 'e.g. GMFM, Berg, timed up and go'], ['problems', 'Problem list', 3], ['goals', 'Goals', 3]],
        'lesson-plan': [['goals', 'Goals', 2], ['exercises', 'Exercises', 4, 'Sets, repetitions, how to progress'], ['precautions', 'Precautions', 2], ['equipment', 'Equipment', 2], ['home', 'Home exercise programme', 2]],
        'session-report': [['subjective', 'S – pain and how they have been', 3], ['objective', 'O – what was done and measured', 4], ['assessment', 'A – response', 3], ['plan', 'P – plan', 3]],
        conclusion: [['measures', 'Outcome measures scored again', 3], ['function', 'Functional status now', 3], ['advice', 'Discharge advice and home exercises', 3]]
      }
    },
    bt: {
      labels: { 'pre-assessment': 'Functional behaviour assessment', 'lesson-plan': 'Session plan', 'session-report': 'Session report', conclusion: 'Conclusion' },
      fields: {
        'pre-assessment': [['targets', 'Target behaviours and their definitions', 4], ['baseline', 'Baseline data', 3, 'How often, how long'], ['abc', 'ABC observations', 4], ['function', 'Likely function', 2],
          ['plan', 'Proposed behaviour plan', 4]],
        'lesson-plan': [['targets', 'Skills and behaviours to target', 3], ['method', 'Teaching method', 4, 'Structured or natural teaching, prompts, reinforcement'], ['data', 'Data to collect', 2], ['materials', 'Materials', 2]],
        'session-report': [['data', 'Data', 4, 'Trials, % correct, behaviour counts'], ['observations', 'Observations', 3], ['plan', 'Plan', 2]],
        conclusion: [['progress', 'Progress against baseline', 4], ['generalisation', 'Maintenance and use in other settings', 3], ['recommendations', 'Recommendations', 3]]
      }
    }
  };
  /* A coursework document's name and sections for a discipline (speech, and anything without its own forms, uses the defaults). */
  function docLabel(type, discipline) { const c = COURSEWORK[discipline]; return (c && c.labels[type]) || (DOC_TYPES[type] || {}).label || type; }
  function docFields(type, discipline) { const c = COURSEWORK[discipline]; return (c && c.fields[type]) || DOC_FIELDS[type] || []; }

  /* Pre-filled starting text for each document, built from what the app already knows. */
  function prefillDoc(type, ctx) {
    const p = ctx.patient || {}, a = ctx.assessment || {};
    const goals = ctx.goals || [];
    const numbered = function (list) { return list.map(function (g, i) { return (i + 1) + '. ' + smartStatement(g); }).join('\n'); };
    if (type === 'pre-assessment') {
      return {
        background: [caseLabel(p), p.diagnosis, a.source ? 'Referred by ' + a.source + (a.reason ? ' for ' + a.reason : '') + '.' : '', a.history].filter(Boolean).join('. ').replace(/\.\./g, '.'),
        assessments: a.tests || '',
        findings: a.findings || '',
        impressions: [a.diagnosis, a.severity ? a.severity + ' severity' : ''].filter(Boolean).join(', '),
        goals: numbered(goals),
        plan: [a.recommendations, a.frequency ? 'Frequency: ' + a.frequency : ''].filter(Boolean).join('\n')
      };
    }
    if (type === 'lesson-plan') {
      return { objectives: numbered(goals), procedure: '', materials: (ctx.materials || []).map(function (m) { return m.name; }).join(', '), cueing: '', carryover: '', backup: '' };
    }
    if (type === 'session-report') {
      const log = ctx.log;
      const byId = {};
      goals.forEach(function (g) { byId[g.id] = g; });
      const objective = log ? (log.entries || []).map(function (e) {
        const g = byId[e.goalId];
        if (!g) return '';
        const acc = e.accuracy != null ? e.accuracy : accuracy(e.correct, e.trials);
        if (acc == null && !e.note) return '';
        return '• ' + g.title + ': ' + (e.trials ? e.correct + '/' + e.trials + ' ' : '') + (acc != null ? '(' + acc + '%)' : 'no score') + (e.cueing ? ', ' + e.cueing.toLowerCase() + ' cues' : '') + (e.note ? ' – ' + e.note : '');
      }).filter(Boolean).join('\n') : '';
      const assess = log ? (log.entries || []).filter(function (e) { return e.progress && byId[e.goalId]; })
        .map(function (e) { return byId[e.goalId].title + ': ' + PROGRESS_LABELS[e.progress].toLowerCase(); }).join('; ') : '';
      return { subjective: log ? log.notes || '' : '', objective: objective, assessment: assess, plan: log && log.homework ? 'Home practice: ' + log.homework : '' };
    }
    if (type === 'conclusion') {
      const logs = (ctx.logs || []).slice().sort(function (x, y) { return x.date < y.date ? -1 : 1; });
      const summary = logs.length ? logs.length + ' sessions between ' + formatDate(logs[0].date, { day: 'numeric', month: 'short', year: 'numeric' }) +
        ' and ' + formatDate(logs[logs.length - 1].date, { day: 'numeric', month: 'short', year: 'numeric' }) + '.' : 'No sessions logged.';
      const outcomes = goals.map(function (g) {
        const series = goalSeries(g.id, logs);
        const st = goalStats(series, g.targetAccuracy);
        if (!series.length) return '• ' + g.title + ': no data';
        return '• ' + g.title + ': ' + series[0].accuracy + '% → ' + st.latest + '% (target ' + g.targetAccuracy + '%) – ' + (st.metTarget ? 'met' : 'not yet met');
      }).join('\n');
      return { summary: summary, outcomes: outcomes, recommendations: '', discharge: '' };
    }
    return {};
  }

  /* Coursework progress for one case: counts by document type and status, plus the next thing to do. */
  function caseProgress(docs, sessionsLogged, discipline) {
    const name = function (t) { return docLabel(t, discipline); };
    const out = {};
    Object.keys(DOC_TYPES).forEach(function (t) { out[t] = { total: 0, approved: 0, submitted: 0, returned: 0, draft: 0 }; });
    docs.forEach(function (d) { if (out[d.type]) { out[d.type].total++; out[d.type][d.status]++; } });
    let next = 'Up to date';
    const returned = docs.filter(function (d) { return d.status === 'returned'; });
    if (returned.length) next = 'Revise ' + name(returned[0].type).toLowerCase();
    else if (!out['pre-assessment'].approved) next = out['pre-assessment'].submitted ? name('pre-assessment') + ' awaiting review' : 'Write ' + name('pre-assessment').toLowerCase();
    else if (out['session-report'].total < (sessionsLogged || 0)) next = 'Write ' + name('session-report').toLowerCase();
    out.next = next;
    return out;
  }

  /* ---------- sessions, attendance, leave and cover ---------- */

  const RESCHEDULED_BY = ['Patient / family', 'Clinician', 'Supervisor', 'Other'];

  /* Session counts for one patient's appointments against the number allotted. */
  function sessionCounts(appts, allotted, today) {
    const t = today || todayISO();
    const c = { allotted: Number(allotted) || 0, attended: 0, missed: 0, cancelled: 0, upcoming: 0, rescheduled: 0 };
    appts.forEach(function (a) {
      c.rescheduled += (a.reschedules || []).length;
      if (a.status === 'attended' || a.status === 'completed') c.attended++;
      else if (a.status === 'missed') c.missed++;
      else if (a.status === 'cancelled') c.cancelled++;
      else if (a.date >= t) c.upcoming++;
    });
    c.remaining = Math.max(0, c.allotted - c.attended);
    c.attendanceRate = c.attended + c.missed ? Math.round(c.attended / (c.attended + c.missed) * 100) : null;
    return c;
  }

  function overlaps(a, b) {
    if (a.date !== b.date) return false;
    const s1 = toMinutes(a.time), e1 = s1 + (Number(a.duration) || 30);
    const s2 = toMinutes(b.time), e2 = s2 + (Number(b.duration) || 30);
    return s1 < e2 && s2 < e1;
  }

  function onLeave(userId, date, leaves) {
    return leaves.some(function (l) { return l.userId === userId && l.from <= date && date <= l.to; });
  }

  /* Who is actually seeing the patient in this session. */
  function clinicianFor(appt, patient) { return appt.coverBy || appt.clinicianId || (patient && patient.assignedTo) || ''; }

  /* A user's sessions (own patients not covered by someone else, plus sessions they cover) in a date range. */
  function sessionsFor(userId, appts, patientsById, from, to) {
    return appts.filter(function (a) {
      if (a.status === 'cancelled' || (from && a.date < from) || (to && a.date > to)) return false;
      return clinicianFor(a, patientsById[a.patientId]) === userId;
    });
  }

  /*
   * Pick a cover clinician for one session: not on leave, free at that time, allowed to see this patient
   * (students only with consent), preferring the fewest sessions that day, then the lightest caseload.
   */
  function coverCandidates(appt, ctx) {
    const p = ctx.patientsById[appt.patientId];
    const busy = function (u) {
      return ctx.appts.some(function (b) {
        return b.id !== appt.id && b.status !== 'cancelled' && overlaps(appt, b) && clinicianFor(b, ctx.patientsById[b.patientId]) === u.id;
      });
    };
    // Cover comes only from the away person's own department.
    const away = ctx.users.find(function (u) { return u.id === ctx.awayId; });
    const dept = away ? away.deptId || '' : null;
    const ranked = ctx.users.filter(function (u) {
      if (u.id === ctx.awayId || ['therapist', 'student', 'diagnostician'].indexOf(u.role) < 0) return false;
      if (dept !== null && (u.deptId || '') !== dept) return false;
      if (u.role === 'student' && !(p.consent && p.consent.students)) return false;
      return !onLeave(u.id, appt.date, ctx.leaves) && !busy(u);
    }).map(function (u) {
      return { user: u, day: sessionsFor(u.id, ctx.appts, ctx.patientsById, appt.date, appt.date).length, load: sessionsFor(u.id, ctx.appts, ctx.patientsById).length };
    }).sort(function (a, b) { return a.day - b.day || a.load - b.load || (a.user.role === 'therapist' ? -1 : 1); });
    return ranked.map(function (r) { return r.user; });
  }
  function pickCover(appt, ctx) { return coverCandidates(appt, ctx)[0] || null; }

  /* ---------- letters and emails after an assessment ---------- */

  const LETTER_KINDS = {
    'family-report': 'Assessment report to the family',
    'referrer-thanks': 'Thank you to the referrer',
    other: 'Other email'
  };

  function firstNameOf(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }

  /*
   * A first draft from what the assessment recorded. The clinician reads and edits it before sending.
   * Subjects carry no health details (they show in notifications and inbox lists).
   */
  function letterDraft(kind, c) {
    const a = c.assessment || {}, p = c.patient || {};
    const when = a.date ? formatDate(a.date, { day: 'numeric', month: 'long', year: 'numeric' }) : 'recently';
    const outcome = [a.diagnosis, a.severity ? '(' + a.severity.toLowerCase() + ')' : ''].filter(Boolean).join(' ');
    const team = c.nextDept ? 'our ' + c.nextDept + ' team' : 'the right team';
    const next = c.referred ? 'We have referred ' + (kind === 'family-report' ? firstNameOf(p.name) : 'them') + ' to ' + team + ', who will contact ' + (kind === 'family-report' ? 'you' : 'the family') + ' to arrange sessions.'
      : c.closed ? 'No further treatment is needed at present.' : 'We will be in touch about the next steps.';
    const what = c.dept ? 'an assessment in ' + c.dept : 'a speech and language assessment';
    const sign = ['', 'With best wishes,', c.assessor, c.clinic].filter(function (x, i) { return i < 2 || x; }).join('\n');
    if (kind === 'family-report') {
      const greet = p.guardian ? 'Dear ' + String(p.guardian).replace(/^.*?:\s*/, '') : 'Dear ' + (p.name || '');
      return {
        subject: 'Your assessment summary from ' + (c.clinic || 'the clinic'),
        body: [greet + ',', '',
          'Thank you for ' + (p.guardian ? 'bringing ' + firstNameOf(p.name) : 'coming') + ' for ' + what + ' on ' + when + '. Here is a short summary.', '',
          a.tests ? 'What we did: ' + a.tests : '', a.findings ? 'What we found: ' + a.findings : '', outcome ? 'Outcome: ' + outcome : '',
          a.recommendations ? 'What we recommend: ' + a.recommendations + (a.frequency ? ' (' + a.frequency + ')' : '') : '', '', next, '',
          'Please reply or call us if you have any questions.', sign].filter(function (x, i, arr) { return x !== '' || arr[i - 1] !== ''; }).join('\n')
      };
    }
    if (kind === 'referrer-thanks') {
      return {
        subject: 'Thank you for your referral – ' + (p.caseCode || ''),
        body: ['Dear ' + (c.referrerName || 'colleague') + ',', '',
          'Thank you for referring ' + initials(p.name) + ' (our case ' + (p.caseCode || '') + ') to ' + (c.dept ? 'our ' + c.dept + ' department at ' : '') + (c.clinic || 'us') + '. We assessed them on ' + when + '.', '',
          outcome ? 'Outcome: ' + outcome : '', a.recommendations ? 'Plan: ' + a.recommendations + (a.frequency ? ' (' + a.frequency + ')' : '') : '', '', next, '',
          'Thank you again for thinking of us. Please contact us if you would like to discuss the case.', sign].filter(function (x, i, arr) { return x !== '' || arr[i - 1] !== ''; }).join('\n')
      };
    }
    return { subject: 'From ' + (c.clinic || 'the clinic'), body: ['Dear ,', '', '', sign].join('\n') };
  }

  /* A mailto: link opens the person's own email program with the draft filled in. Long texts are cut short by some programs. */
  function mailtoLink(to, subject, body) {
    return 'mailto:' + encodeURIComponent(to || '').replace(/%40/g, '@') + '?subject=' + encodeURIComponent(subject || '') + '&body=' + encodeURIComponent(String(body || '').replace(/\n/g, '\r\n'));
  }

  /* ---------- online sessions and calendars ---------- */

  /*
   * Video apps a session or meeting can be held on. TJS doesn't sign in to them: the clinician makes the meeting in the
   * app (newUrl opens its "new meeting" page) and pastes the join link back. Only https links on the app's own domains are kept.
   */
  const MEETING_APPS = {
    zoom: { label: 'Zoom', newUrl: 'https://zoom.us/meeting/schedule', host: /(^|\.)zoom\.(us|com)$/ },
    meet: { label: 'Google Meet', newUrl: 'https://meet.google.com/new', host: /^meet\.google\.com$/ },
    teams: { label: 'Microsoft Teams', newUrl: 'https://teams.microsoft.com/l/meeting/new', host: /^teams\.(microsoft|live)\.com$/ }
  };

  /* { app, url } for a join link from one of MEETING_APPS, or null (wrong app, not https, not a link at all). */
  function meetingLink(text, app) {
    let u;
    try { u = new URL(String(text || '').trim()); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    const found = Object.keys(MEETING_APPS).find(function (k) { return MEETING_APPS[k].host.test(host); });
    if (!found || (app && app !== found)) return null;
    return { app: found, url: u.href };
  }

  function icsStamp(date, time) { return date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00'; }
  function icsText(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
  /* Lines longer than 75 octets are folded, as the iCalendar format requires (counted in characters: close enough for ASCII). */
  function icsFold(line) {
    const out = [];
    while (line.length > 75) { out.push(line.slice(0, 75)); line = ' ' + line.slice(75); }
    out.push(line);
    return out.join('\r\n');
  }
  function endOf(item) {
    const m = toMinutes(item.time) + (Number(item.duration) || 30);
    return { date: addDays(item.date, Math.floor(m / 1440)), time: fromMinutes(m % 1440) };
  }

  /*
   * An .ics file (Google Calendar, Outlook, Apple Calendar all import it). Items: { uid, date, time, duration, title, location, url, description }.
   * Times are "floating": the calendar shows them at the same clock time, in its own time zone.
   */
  function icsCalendar(items, now) {
    const stamp = (now || new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TJS//Speech therapy planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    (items || []).forEach(function (it) {
      const end = endOf(it);
      lines.push('BEGIN:VEVENT', 'UID:' + icsText(it.uid) + '@tjs', 'DTSTAMP:' + stamp, 'DTSTART:' + icsStamp(it.date, it.time), 'DTEND:' + icsStamp(end.date, end.time),
        'SUMMARY:' + icsText(it.title));
      if (it.location || it.url) lines.push('LOCATION:' + icsText(it.url || it.location));
      if (it.url) lines.push('URL:' + it.url);
      const desc = [it.description, it.url ? 'Join: ' + it.url : ''].filter(Boolean).join('\n');
      if (desc) lines.push('DESCRIPTION:' + icsText(desc));
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  /* "Add to calendar" links that open Google Calendar or Outlook on the web with the event filled in (nothing is sent until the person saves it). */
  function calendarLinks(it) {
    const end = endOf(it);
    const desc = [it.description, it.url ? 'Join: ' + it.url : ''].filter(Boolean).join('\n');
    const where = it.url || it.location || '';
    const q = function (o) { return Object.keys(o).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); };
    return {
      google: 'https://calendar.google.com/calendar/render?' + q({ action: 'TEMPLATE', text: it.title || '' }) + '&dates=' + icsStamp(it.date, it.time) + '/' + icsStamp(end.date, end.time) + '&' + q({ details: desc, location: where }),
      outlook: 'https://outlook.office.com/calendar/0/deeplink/compose?' + q({ path: '/calendar/action/compose', rru: 'addevent', subject: it.title || '',
        startdt: it.date + 'T' + it.time + ':00', enddt: end.date + 'T' + end.time + ':00', body: desc, location: where })
    };
  }

  /* ---------- team calendar ---------- */

  /* Monday of the week containing this date. */
  function weekStart(iso) {
    const d = new Date(iso + 'T00:00:00');
    return addDays(iso, -((d.getDay() + 6) % 7));
  }

  /*
   * Times when nobody in `busy` (intervals in minutes since midnight) is booked, within the working day,
   * leaving out lunch, keeping only gaps of at least `minMinutes`.
   */
  function freeSlots(busy, dayStart, dayEnd, minMinutes, lunch) {
    const start = toMinutes(dayStart || '08:00'), end = toMinutes(dayEnd || '17:00');
    const blocks = busy.slice();
    if (lunch && lunch.start && lunch.end) blocks.push({ start: toMinutes(lunch.start), end: toMinutes(lunch.end) });
    blocks.sort(function (a, b) { return a.start - b.start; });
    const out = [];
    let t = start;
    blocks.forEach(function (b) {
      if (b.end <= t) return;
      if (b.start > t) out.push({ start: t, end: Math.min(b.start, end) });
      t = Math.max(t, b.end);
    });
    if (t < end) out.push({ start: t, end: end });
    return out.filter(function (g) { return g.end - g.start >= (minMinutes || 30); });
  }

  /* ---------- per-patient backup bundles (for crypto-shredding) ---------- */

  const PATIENT_COLLECTIONS = ['goals', 'appointments', 'logs', 'assessments', 'referrals', 'documents', 'messages', 'audit', 'reminders', 'consents', 'attachments', 'letters', 'episodes', 'devices', 'fittings', 'evaluations', 'intakes', 'diary'];

  /*
   * Split app data into what is shared (people, materials, settings, receipts) and one bundle per patient,
   * so each patient's bundle can be encrypted with that patient's own key.
   */
  function splitForBackup(state) {
    const shared = {};
    Object.keys(state).forEach(function (k) {
      if (k === 'patients') return;
      shared[k] = PATIENT_COLLECTIONS.indexOf(k) >= 0 ? (state[k] || []).filter(function (x) { return !x.patientId; }) : state[k];
    });
    const bundles = {};
    (state.patients || []).forEach(function (p) {
      const b = { patient: p };
      PATIENT_COLLECTIONS.forEach(function (k) { b[k] = (state[k] || []).filter(function (x) { return x.patientId === p.id; }); });
      bundles[p.id] = b;
    });
    return { shared: shared, bundles: bundles };
  }

  /* Rebuild app data from the shared part and whichever patient bundles could be decrypted. */
  function mergeBundles(shared, bundles) {
    const s = JSON.parse(JSON.stringify(shared));
    s.patients = [];
    PATIENT_COLLECTIONS.forEach(function (k) { s[k] = s[k] || []; });
    bundles.forEach(function (b) {
      s.patients.push(b.patient);
      PATIENT_COLLECTIONS.forEach(function (k) { s[k] = s[k].concat(b[k] || []); });
    });
    s.audit.sort(function (x, y) { return x.at < y.at ? -1 : x.at > y.at ? 1 : 0; });
    return s;
  }

  /* ---------- appointment reminders: SMS or WhatsApp Business ---------- */

  const CHANNELS = { sms: 'SMS', whatsapp: 'WhatsApp Business' };
  // Reminder channels the server can also use on its own (history only; patients choose SMS or WhatsApp above).
  const CHANNEL_LABELS = { sms: 'SMS', whatsapp: 'WhatsApp Business', email: 'Email' };

  /*
   * Which channel to use for a patient, or null with a reason.
   * Clinic setting: 'sms', 'whatsapp' or 'both' (patient chooses). Patient preference: 'default', 'sms', 'whatsapp' or 'none'.
   */
  function reminderChannel(patient, messaging) {
    const pref = patient.reminders || {};
    if (!pref.optIn) return { channel: null, reason: 'No opt-in recorded' };
    if (!pref.phone) return { channel: null, reason: 'No mobile number' };
    if (pref.channel === 'none') return { channel: null, reason: 'Chose no reminders' };
    const clinic = (messaging && messaging.channel) || 'sms';
    let ch = pref.channel && pref.channel !== 'default' ? pref.channel : (clinic === 'both' ? (messaging.defaultChannel || 'sms') : clinic);
    if (clinic !== 'both' && ch !== clinic) ch = clinic; // the clinic only uses one channel
    return { channel: ch };
  }

  /* Fill a reminder template. Only neutral fields are available: no names, conditions or notes. */
  function fillTemplate(tpl, vars) {
    return String(tpl || '').replace(/\{(clinic|day|date|time|link|meeting)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
  }

  /* Words that suggest health details leaked into a reminder template. */
  function templateWarnings(tpl) {
    const out = [];
    if (/\{(?!(clinic|day|date|time|link|meeting)\})[^}]*\}/.test(tpl)) out.push('Unknown placeholder – use {clinic}, {day}, {date}, {time}, {link} and {meeting} only.');
    if (/therap|speech|stammer|stutter|autis|aphasia|stroke|cleft|dysphag|diagnos|disorder|delay/i.test(tpl)) out.push('Avoid health words in reminders – a lock screen or shared phone can show them.');
    return out;
  }

  /* SMS length: 160 characters per part (70 if any non-GSM character such as Hindi or emoji). */
  function smsParts(text) {
    const gsm = /^[\x0A\x0D\x20-\x7E£¥èéùìòÇØøÅå_ÆæßÉ¡ÄÖÑÜ§¿äöñüà]*$/.test(text);
    const single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
    return { chars: text.length, unicode: !gsm, parts: text.length <= single ? 1 : Math.ceil(text.length / multi) };
  }

  function maskPhone(phone) {
    const d = String(phone || '').replace(/\s+/g, '');
    return d.length > 4 ? d.slice(0, d.length - 7).replace(/./g, function (c, i) { return i < 3 ? c : '•'; }) + '•••' + d.slice(-4) : d;
  }

  const PROGRESS_LABELS = {
    improving: 'Improving',
    steady: 'Steady',
    emerging: 'Emerging',
    regressing: 'Needs more support',
    met: 'Goal criterion met'
  };

  /* Plain-language session summary to send to the client/family. */
  function clientReport(opts) {
    const p = opts.patient, log = opts.log, goalsById = opts.goalsById;
    const therapist = opts.therapist || 'Your speech therapist';
    const first = (p.name || '').split(' ')[0] || 'your child';
    const direct = ageGroup(p) === 'Adult' && !p.guardian;
    const lines = [];
    lines.push('Session summary for ' + p.name + ' — ' + formatDate(log.date));
    lines.push('');
    lines.push(('Hello ' + (direct ? first : p.guardian || '')).trim() + ',');
    lines.push('');
    lines.push('Here is a summary of ' + (direct ? 'your' : first + "'s") + ' speech therapy session today.');
    lines.push('');
    lines.push('What we worked on:');
    (log.entries || []).forEach(function (e) {
      const g = goalsById[e.goalId];
      if (!g) return;
      const acc = e.accuracy != null ? e.accuracy : accuracy(e.correct, e.trials);
      if (acc == null && !e.trials && !e.progress && !e.note) return; // not worked on this session
      let line = '• ' + (g.title || g.specific);
      const bits = [];
      if (acc != null) bits.push(acc + '% accuracy');
      if (e.trials) bits.push(e.correct + ' of ' + e.trials + ' attempts');
      if (e.cueing) bits.push(e.cueing.toLowerCase() + ' cues');
      if (bits.length) line += ': ' + bits.join(', ');
      if (e.progress && PROGRESS_LABELS[e.progress]) line += ' (' + PROGRESS_LABELS[e.progress] + ')';
      lines.push(line);
      if (e.note) lines.push('   ' + e.note);
    });
    if (log.notes) {
      lines.push('');
      lines.push('Session notes:');
      lines.push(log.notes);
    }
    if (log.homework) {
      lines.push('');
      lines.push('Practice at home:');
      lines.push(log.homework);
    }
    lines.push('');
    lines.push('Please reach out with any questions.');
    lines.push(therapist);
    return lines.join('\n');
  }

  /* ---------- fees, payments, registers and reports ---------- */

  const PAY_STATUS = { paid: 'Paid', insurance: 'Insurance', waived: 'Waived', due: 'Due' };
  const PAY_METHODS = ['Cash', 'Card', 'UPI', 'Bank transfer', 'Insurance', 'Other'];
  const CURRENCY_BY_REGION = { IN: 'INR', SE: 'SEK', UK: 'GBP', EU: 'EUR' };
  function currencyFor(settings) { return (settings && settings.currency) || CURRENCY_BY_REGION[(settings && settings.region) || 'IN'] || 'INR'; }
  function formatMoney(amount, currency) {
    const n = Number(amount) || 0;
    try { return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: currency || 'INR', maximumFractionDigits: 0 }).format(n); }
    catch (e) { return (currency || '') + ' ' + Math.round(n); }
  }

  /* A register period: day, week (Monday to Sunday) or calendar month, containing `date`. */
  function periodRange(kind, date) {
    const d = date || todayISO();
    if (kind === 'day') return { start: d, end: d };
    if (kind === 'week') { const s = weekStart(d); return { start: s, end: addDays(s, 6) }; }
    const start = d.slice(0, 7) + '-01';
    const [y, m] = start.split('-').map(Number);
    return { start: start, end: toISODate(new Date(y, m, 0)) };
  }
  function periodLabel(kind, start) {
    if (kind === 'day') return formatDate(start, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    if (kind === 'week') return 'Week of ' + formatDate(start, { day: 'numeric', month: 'short', year: 'numeric' });
    return formatDate(start, { month: 'long', year: 'numeric' });
  }

  /* A session's department (department sessions record it; speech sessions belong to speech therapy). */
  function apptDept(state, a) {
    if (a.deptId) return a.deptId;
    const slt = (state.departments || []).find(function (d) { return d.discipline === 'slp'; });
    return slt ? slt.id : '';
  }

  /*
   * Shared care record: everyone who may open a patient sees every department's work for them (reports, goals,
   * sessions, devices), but only the department a record belongs to changes it. recordDept says which one that is;
   * null means the record is not owned by one department (referrals, episodes, consent and reminders have their own rules).
   */
  const DEPT_OWNED = ['goals', 'logs', 'appointments', 'evaluations', 'assessments', 'devices', 'fittings', 'letters', 'documents'];
  function deptByDiscipline(state, discipline) { return ((state.departments || []).find(function (d) { return d.discipline === discipline; }) || {}).id || ''; }
  /* Goals made before they recorded a department: the patient's department whose areas include the goal's area, else speech therapy. */
  function goalDept(state, g) {
    if (g.deptId) return g.deptId;
    if (g.area && g.area !== 'Other') {
      const eps = (state.episodes || []).filter(function (e) { return e.patientId === g.patientId && e.status !== 'declined'; });
      for (let i = 0; i < eps.length; i++) {
        const d = deptOf(state.departments, eps[i].deptId);
        if (d && (DISCIPLINE_AREAS[d.discipline] || []).indexOf(g.area) >= 0) return d.id;
      }
    }
    return deptByDiscipline(state, 'slp');
  }
  function recordDept(state, c, rec) {
    if (!rec || DEPT_OWNED.indexOf(c) < 0) return null;
    switch (c) {
      case 'goals': return goalDept(state, rec);
      case 'appointments': return apptDept(state, rec);
      case 'logs': {
        if (rec.deptId) return rec.deptId;
        const a = rec.appointmentId && (state.appointments || []).find(function (x) { return x.id === rec.appointmentId; });
        return a ? apptDept(state, a) : deptByDiscipline(state, 'slp');
      }
      case 'assessments': return rec.deptId || deptByDiscipline(state, 'slp-dx');
      case 'letters': {
        if (rec.deptId) return rec.deptId;
        const by = (state.users || []).find(function (u) { return u.id === rec.by; });
        return by && by.deptId ? by.deptId : deptByDiscipline(state, 'slp-dx');
      }
      case 'devices': return rec.deptId || deptByDiscipline(state, 'audiology');
      case 'fittings': {
        const d = (state.devices || []).find(function (x) { return x.id === rec.deviceId; });
        return d ? recordDept(state, 'devices', d) : deptByDiscipline(state, 'audiology');
      }
      default: return rec.deptId || '';
    }
  }
  /* Covering or co-treating a session lets that person work on it, whichever department they are in. */
  function workingOnAppt(user, a) {
    return !!a && (a.coverBy === user.id || (a.observers || []).some(function (o) { return o.userId === user.id && o.status === 'accepted'; }));
  }
  /*
   * May this person change (or add) this record? The front desk books and checks in sessions; everyone else only in
   * their own department. The director reads every department's records but changes none; the Administrator has none. Records with no owning department are left to the other rules.
   */
  function canEditRecord(user, state, c, rec) {
    if (!user) return false;
    const owner = recordDept(state, c, rec);
    if (user.role === 'manager' || (isOrgLead(user) && !practises(user))) return false;
    if (practises(user)) return true;
    if (owner === null || owner === '') return true;
    if (user.role === 'admin') return c === 'appointments';
    // Someone not yet put in a department (older single-department clinics) keeps working as before.
    if (!user.deptId) return true;
    if (c === 'appointments' && workingOnAppt(user, rec)) return true;
    if (c === 'logs' && rec.appointmentId && workingOnAppt(user, (state.appointments || []).find(function (x) { return x.id === rec.appointmentId; }))) return true;
    return owner === user.deptId;
  }

  /*
   * TJS Pay: sessions the front desk marks "Due" are sent to TJS Pay, which invoices the family (PayPal, or recorded as
   * cash, UPI or bank transfer); TJS shows where each one stands. The same functions build what the browser or the clinic
   * server sends, and apply what comes back. Billing facts only: no diagnoses, notes or goals ever go to TJS Pay.
   */
  const PAY_DEMO_URL = 'https://tjs-pay.meena-uma.workers.dev';
  const PAY_STATES = { to_invoice: 'To invoice', draft: 'Invoice drafted', invoiced: 'Invoiced', part_paid: 'Part paid', overdue: 'Overdue', paid: 'Paid', cancelled: 'Invoice cancelled', withdrawn: 'Withdrawn', unknown: 'Not in TJS Pay' };
  function emailIn(text) { const m = String(text || '').match(/[^\s@,;<>()]+@[^\s@,;<>()]+\.[A-Za-z]{2,}/); return m ? m[0] : ''; }
  function payBillable(a) { return !!a && !a.busy && (a.status === 'attended' || a.status === 'completed') && !!a.payment && a.payment.status === 'due'; }
  function payLinked(a) { return !!(a && a.payment && a.payment.tjsPay); }
  function paySyncPayload(state) {
    const st = state.settings || {}, patients = {}, sessions = [];
    (state.appointments || []).forEach(function (a) {
      if (a.busy) return;
      if (payBillable(a)) {
        sessions.push({ tjs_id: a.id, patient_tjs_id: a.patientId, dept_id: apptDept(state, a), service_id: a.payment.serviceId || '', service: a.payment.service || '',
          price: Number(a.payment.amount) || 0, date: a.date, where: a.meetingUrl ? 'online' : 'in person', bill: true });
        patients[a.patientId] = true;
      } else if (payLinked(a) && a.payment.paidVia !== 'tjs-pay' && ['withdrawn', 'paid'].indexOf(a.payment.tjsPay.state) < 0) {
        // Paid, waived or cancelled in TJS after it was sent: TJS Pay withdraws it if it is not invoiced yet.
        sessions.push({ tjs_id: a.id, bill: false });
      }
    });
    return {
      clinic: { name: (st.messaging && st.messaging.clinicName) || st.therapistName || '', currency: currencyFor(st) },
      departments: (state.departments || []).filter(function (d) { return d.active !== false; }).map(function (d) { return { id: d.id, code: d.code || '', name: d.name }; }),
      services: (state.services || []).filter(function (x) { return x.active !== false; }).map(function (x) { return { id: x.id, dept_id: x.deptId, name: x.name, minutes: Number(x.minutes) || 0, price: Number(x.price) || 0 }; }),
      patients: (state.patients || []).filter(function (p) { return patients[p.id]; }).map(function (p) {
        return { tjs_id: p.id, case_code: p.caseCode || '', name: p.name, guardian: p.guardian || '', email: emailIn(p.contact) };
      }),
      sessions: sessions
    };
  }
  /*
   * What the signed-in person does in TJS Pay (see canDo in pay/src/practice.js). The front desk bills; the Administrator
   * does finance (budgets, departments' money requests, payouts); the director sees it all and approves budgets and
   * money requests (a director who is also the Administrator does both).
   */
  function payRole(user) {
    if (!user) return '';
    if (user.role === 'admin') return 'billing';
    if (user.role === 'manager') return user.bills ? 'billing+finance' : 'finance';
    if (isOrgLead(user)) return (user.alsoAdmin ? 'finance+approve' : 'approve') + (user.bills ? '+billing' : '');
    if (isDeptHead(user)) return user.deptId;
    return '';
  }

  /* Record what TJS Pay said on each session. A session paid in TJS Pay becomes "Paid" here too. Returns the sessions changed. */
  function applyPayResult(state, res, at) {
    const changed = [], when = at || new Date().toISOString();
    const st = (res && res.sessions) || {};
    (state.appointments || []).forEach(function (a) {
      const r = st[a.id];
      if (!r || !a.payment) return;
      const before = JSON.stringify(a.payment);
      a.payment.tjsPay = { state: PAY_STATES[r.state] ? r.state : 'unknown', invoice: r.invoice || '', paidAt: r.paid_at || '', checkedAt: when };
      if (r.state === 'paid' && a.payment.status === 'due') Object.assign(a.payment, { status: 'paid', method: 'TJS Pay', paidVia: 'tjs-pay', at: r.paid_at ? r.paid_at + 'T12:00:00.000Z' : when });
      // checkedAt alone is not a change worth saving.
      const after = JSON.parse(JSON.stringify(a.payment)); delete after.tjsPay.checkedAt;
      const prev = JSON.parse(before); if (prev.tjsPay) delete prev.tjsPay.checkedAt;
      if (JSON.stringify(prev) !== JSON.stringify(after)) changed.push(a);
    });
    return changed;
  }

  /*
   * What a register counts, for one person (userId) or a whole department (deptId), from start to end:
   * sessions (booked, attended, did not attend, cancelled), patients seen, new patients, discharges, assessments,
   * hours, and money recorded at the front desk. Built from what TJS already holds, so nothing is typed twice.
   */
  function registerCounts(state, scope) {
    const pm = {};
    (state.patients || []).forEach(function (p) { pm[p.id] = p; });
    const inRange = function (d) { return d && d >= scope.start && d <= scope.end; };
    const mine = function (a) {
      if (scope.userId) return clinicianFor(a, pm[a.patientId]) === scope.userId;
      return apptDept(state, a) === scope.deptId;
    };
    const appts = (state.appointments || []).filter(function (a) { return !a.busy && inRange(a.date) && mine(a); });
    const c = { booked: appts.length, attended: 0, missed: 0, cancelled: 0, minutes: 0, collected: 0, due: 0, waived: 0, insurance: 0 };
    const seen = {}, rows = {};
    appts.forEach(function (a) {
      if (a.status === 'attended' || a.status === 'completed') { c.attended++; c.minutes += Number(a.duration) || 0; seen[a.patientId] = true; }
      else if (a.status === 'missed') c.missed++;
      else if (a.status === 'cancelled') c.cancelled++;
      const pay = a.payment;
      if (pay) {
        if (pay.status === 'paid') c.collected += Number(pay.amount) || 0;
        else if (pay.status === 'insurance') c.insurance += Number(pay.amount) || 0;
        else if (pay.status === 'due') c.due += Number(pay.amount) || 0;
        else if (pay.status === 'waived') c.waived += Number(pay.amount) || 0;
      }
      const r = rows[a.patientId] || (rows[a.patientId] = { patientId: a.patientId, caseCode: (pm[a.patientId] || {}).caseCode || '', booked: 0, attended: 0, missed: 0 });
      r.booked++;
      if (a.status === 'attended' || a.status === 'completed') r.attended++;
      if (a.status === 'missed') r.missed++;
    });
    const eps = (state.episodes || []).filter(function (e) {
      return scope.userId ? e.assignedTo === scope.userId : e.deptId === scope.deptId;
    });
    c.newPatients = eps.filter(function (e) { return inRange(String(scope.userId ? e.allottedAt || e.openedAt : e.openedAt || '').slice(0, 10)) && e.status !== 'declined' && e.status !== 'referred' && e.status !== 'desk'; }).length;
    c.discharged = eps.filter(function (e) { return e.status === 'discharged' && inRange(String(e.closedAt || '').slice(0, 10)); }).length;
    c.assessments = (state.evaluations || []).filter(function (ev) { return ev.status === 'completed' && inRange(ev.date) && (scope.userId ? ev.assessorId === scope.userId : ev.deptId === scope.deptId); }).length +
      (state.assessments || []).filter(function (a) { return a.status === 'completed' && inRange(a.date) && (scope.userId ? a.assessorId === scope.userId : (deptOf(state.departments, scope.deptId) || {}).discipline === 'slp-dx'); }).length;
    c.patientsSeen = Object.keys(seen).length;
    c.hours = Math.round(c.minutes / 6) / 10;
    c.income = c.collected + c.insurance;
    return { counts: c, patients: Object.keys(rows).map(function (k) { return rows[k]; }) };
  }

  /* The year at a glance for the director: each department, month by month. */
  function yearReport(state, year, deptIds) {
    const depts = (state.departments || []).filter(function (d) { return !deptIds || deptIds.indexOf(d.id) >= 0; });
    const out = depts.map(function (d) {
      const months = [];
      for (let m = 1; m <= 12; m++) {
        const start = year + '-' + String(m).padStart(2, '0') + '-01';
        const r = periodRange('month', start);
        const c = registerCounts(state, { deptId: d.id, start: r.start, end: r.end }).counts;
        months.push({ month: m, newPatients: c.newPatients, patientsSeen: c.patientsSeen, attended: c.attended, income: c.income, due: c.due });
      }
      const total = months.reduce(function (t, m) { t.newPatients += m.newPatients; t.attended += m.attended; t.income += m.income; t.due += m.due; return t; }, { newPatients: 0, attended: 0, income: 0, due: 0 });
      return { dept: d, months: months, total: total };
    });
    return out.sort(function (a, b) { return b.total.income - a.total.income; });
  }

  /* Who checks a register: a person's goes to their department supervisor; a department's goes to the director. */
  function registerReviewers(state, reg) {
    if (reg.scope === 'dept') return (state.users || []).filter(isOrgLead).map(function (u) { return u.id; });
    const owner = (state.users || []).find(function (u) { return u.id === reg.userId; });
    return leaveApprovers(state, owner);
  }

  // Bump when the demo data changes shape, so saved demos are rebuilt (demo only; real clinic data is never touched).

  /* ---------- home page and time clock ---------- */

  function greeting(hour) { return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'; }
  /* A month as weeks (Monday first) of ISO dates; days outside the month are ''. */
  function monthGrid(year, month) {
    const first = new Date(Date.UTC(year, month, 1)), days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7, cells = [];
    for (let i = 0; i < lead; i++) cells.push('');
    for (let d = 1; d <= days; d++) cells.push(year + '-' + String(month + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'));
    while (cells.length % 7) cells.push('');
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }
  function toMin(hhmm) { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  /*
   * One person's day on the time clock: { id, userId, deptId, date, in, out, breaks:[{from,to}], edits:[{at, field, from, to, reason}] }.
   * Times are the clinic's local 'HH:MM'. Status: none, in, break, done, or missing (an earlier day with no time out).
   */
  function clockStatus(rec, today) {
    if (!rec || !rec.in) return 'none';
    if (rec.out) return 'done';
    if (rec.date < (today || todayISO())) return 'missing';
    const b = (rec.breaks || [])[(rec.breaks || []).length - 1];
    return b && !b.to ? 'break' : 'in';
  }
  /* Minutes worked: time in to time out, less breaks. Null until there is a time out. */
  function workedMinutes(rec) {
    if (!rec || !rec.in || !rec.out) return null;
    const a = toMin(rec.in), b = toMin(rec.out);
    if (a == null || b == null || b < a) return null;
    const br = (rec.breaks || []).reduce(function (n, x) { const f = toMin(x.from), t = toMin(x.to); return n + (f != null && t != null && t > f ? t - f : 0); }, 0);
    return Math.max(0, b - a - br);
  }
  function hoursLabel(min) { return min == null ? '' : Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0') + ' min'; }
  /* A correction is kept with who, when and why; times are never changed silently. Returns an error, or ''. */
  function correctClock(rec, field, value, reason, byId, at) {
    if (['in', 'out'].indexOf(field) < 0) return 'Only the time in or time out can be corrected.';
    if (!/^\d{1,2}:\d{2}$/.test(value || '')) return 'Enter the time as HH:MM.';
    if (!String(reason || '').trim()) return 'Say why the time is being corrected.';
    const other = field === 'in' ? rec.out : rec.in;
    if (other && (field === 'in' ? toMin(value) > toMin(other) : toMin(value) < toMin(other))) return 'Time out must be after time in.';
    rec.edits = (rec.edits || []).concat([{ at: at || new Date().toISOString(), by: byId || '', field: field, from: rec[field] || '', to: value, reason: String(reason).trim() }]);
    rec[field] = value;
    return '';
  }

  /* ---------- before the first visit: history questions, voice answers and the symptom diary ---------- */

  const AREAS_ASKED = ['Hearing', 'Giddiness or balance', 'Speech or language', 'Behaviour', 'Movement or walking', 'Feeding or swallowing', 'Learning or school', 'Development', 'Other'];
  const Q = function (k, q, label, type, more) { return Object.assign({ k: k, q: q, label: label, type: type || 'text' }, more || {}); };
  /* Everyone answers the core; each other part appears only when it applies (the areas they chose, or a child's age). */
  const HISTORY = [
    { id: 'core', title: 'About the concern', questions: [
      Q('concern', 'In your own words, what is the main concern?', 'Main concern', 'textarea', { core: true }),
      Q('areas', 'Which of these would you like help with?', 'Areas', 'multi', { options: AREAS_ASKED, core: true }),
      Q('since', 'Since when?', 'Since', 'select', { options: ['Days', 'Weeks', 'Months', 'Years', 'Since birth', 'Not sure'], core: true }),
      Q('sinceDetail', 'Roughly when did you first notice it?', 'First noticed'),
      Q('course', 'Is it getting better, worse or staying the same?', 'Course', 'select', { options: ['Better', 'Worse', 'Same', 'Comes and goes', 'Not sure'], core: true }),
      Q('triggers', 'Does anything make it better or worse?', 'Better / worse with', 'textarea'),
      Q('seenBefore', 'Has a doctor, therapist or school looked at this before? What did they say?', 'Seen before', 'textarea', { core: true }),
      Q('treatment', 'Any treatment, therapy, medicines or hearing aids for it so far?', 'Treatment so far', 'textarea'),
      Q('medicines', 'Medicines taken regularly', 'Medicines'), Q('allergies', 'Allergies', 'Allergies'),
      Q('familyHistory', 'Does anyone in the family have similar difficulties?', 'Family history', 'textarea', { core: true }),
      Q('languages', 'Languages spoken at home', 'Languages at home'),
      Q('hopes', 'What would you most like to change?', 'Hopes', 'textarea')] },
    { id: 'child', title: 'Pregnancy, birth and growing up', when: 'child', questions: [
      Q('pregnancy', 'Any problems during the pregnancy?', 'Pregnancy', 'textarea'),
      Q('birthTerm', 'Was the baby born on time?', 'Born', 'select', { options: ['On time', 'Early (premature)', 'Late', 'Not sure'], core: true }),
      Q('birthWeight', 'Birth weight, if you know it', 'Birth weight'),
      Q('nicu', 'After birth, did the baby need special care (NICU), treatment for jaundice, or oxygen?', 'NICU / jaundice', 'select', { options: YNU, core: true }),
      Q('nicuDetail', 'If yes, for how long and what for?', 'NICU detail'),
      Q('newbornScreen', 'Newborn hearing screen', 'Newborn screen', 'select', { options: ['Passed', 'Referred (did not pass)', 'Not done', 'Not sure'] }),
      Q('milestones', 'At what age did your child sit, walk, and say first words?', 'Milestones', 'textarea', { core: true }),
      Q('schoolNow', 'School and class; any concerns from teachers?', 'School', 'textarea')] },
    { id: 'hearing', title: 'Hearing', when: 'Hearing', questions: [
      Q('ear', 'Which ear?', 'Ear', 'select', { options: ['Right', 'Left', 'Both', 'Not sure'], core: true }),
      Q('onset', 'Did it start suddenly or slowly?', 'Onset', 'select', { options: ['Suddenly', 'Slowly', 'Since birth', 'Not sure'], core: true }),
      Q('ringing', 'Ringing or other noises in the ears?', 'Tinnitus', 'select', { options: ['Yes', 'No', 'Sometimes'] }),
      Q('discharge', 'Ear pain or discharge?', 'Pain / discharge', 'select', { options: YNU }),
      Q('noise', 'Exposure to loud noise (work, music)?', 'Noise exposure', 'select', { options: YNU }),
      Q('aids', 'Has hearing been tested before, or hearing aids used?', 'Earlier tests / aids', 'textarea')] },
    { id: 'giddiness', title: 'Giddiness or balance', when: 'Giddiness or balance', questions: [
      Q('feel', 'What does it feel like?', 'Feels like', 'select', { options: ['The room spins', 'Light-headed or faint', 'Unsteady on my feet', 'Not sure'], core: true }),
      Q('spellLength', 'How long does each spell last?', 'Spell length', 'select', { options: ['Seconds', 'Minutes', 'Hours', 'Days', 'All the time'], core: true }),
      Q('howOften', 'How often does it happen?', 'How often'),
      Q('bringsOn', 'What brings it on?', 'Brought on by', 'multi', { options: ['Turning in bed', 'Getting up', 'Moving the head', 'Loud sounds', 'Nothing in particular'] }),
      Q('withHearing', 'During a spell, does hearing change or do the ears ring or feel full?', 'Hearing during spells', 'select', { options: YNU, core: true }),
      Q('nausea', 'Nausea or vomiting with it?', 'Nausea', 'select', { options: YNU }),
      Q('falls', 'Any falls?', 'Falls', 'select', { options: YNU })] },
    { id: 'speech', title: 'Speech and language', when: 'Speech or language', questions: [
      Q('understands', 'What does the person understand?', 'Understands', 'textarea'),
      Q('says', 'How do they communicate now (words, sentences, gestures)?', 'Communicates by', 'textarea', { core: true }),
      Q('stammer', 'Any stammering or getting stuck on words?', 'Stammering', 'select', { options: ['Yes', 'No', 'Sometimes'] }),
      Q('voice', 'Any change in the voice?', 'Voice change', 'select', { options: YNU })] },
    { id: 'behaviour', title: 'Behaviour', when: 'Behaviour', questions: [
      Q('behaviours', 'Which behaviours worry you most?', 'Behaviours', 'textarea', { core: true }),
      Q('whenWhere', 'When and where do they happen most?', 'When / where', 'textarea'),
      Q('sleep', 'How is sleep?', 'Sleep', 'select', { options: ['Good', 'Poor', 'Very poor'] })] },
    { id: 'movement', title: 'Movement', when: 'Movement or walking', questions: [
      Q('mobility', 'How does the person move about (walks, needs help, wheelchair)?', 'Mobility', 'text', { core: true }),
      Q('pain', 'Any pain? Where, and how bad from 0 to 10?', 'Pain')] },
    { id: 'feeding', title: 'Feeding and swallowing', when: 'Feeding or swallowing', questions: [
      Q('eating', 'Any difficulty chewing or swallowing, or coughing or choking while eating?', 'Eating', 'textarea', { core: true }),
      Q('weight', 'Any weight loss or poor weight gain?', 'Weight', 'select', { options: YNU })] },
    { id: 'learning', title: 'Learning and school', when: 'Learning or school', questions: [
      Q('hardest', 'Which subjects or skills are hardest?', 'Hardest', 'textarea', { core: true }),
      Q('support', 'Any support at school now?', 'School support')] }
  ];
  function historyQuestions() { const out = {}; HISTORY.forEach(function (sec) { sec.questions.forEach(function (q) { out[q.k] = q; }); }); return out; }
  /* The parts that apply: the core, a child's part under 18, and one part per area chosen. */
  function historySections(answers, isChild) {
    const areas = (answers && answers.areas) || [];
    return HISTORY.filter(function (sec) { return !sec.when || (sec.when === 'child' ? isChild : areas.indexOf(sec.when) >= 0); });
  }
  function answered(v) { return Array.isArray(v) ? v.length > 0 : v != null && String(v).trim() !== ''; }
  /* Key questions (marked core) in the parts that apply, still unanswered. */
  function historyGaps(answers, isChild) {
    const out = [];
    historySections(answers, isChild).forEach(function (sec) { sec.questions.forEach(function (q) { if (q.core && !answered((answers || {})[q.k])) out.push({ section: sec.title, k: q.k, label: q.label }); }); });
    return out;
  }
  /* Questions the clinician may want to ask next, from what was answered. A prompt list, not advice. */
  function historySuggestions(a, isChild) {
    a = a || {};
    const areas = a.areas || [], out = [];
    const has = function (x) { return areas.indexOf(x) >= 0; };
    if (a.course === 'Worse') out.push('Getting worse: how quickly, and since when?');
    if (has('Hearing') && a.onset === 'Suddenly') out.push('Sudden hearing loss: exactly when did it start? If within the last few days, this is urgent.');
    if (has('Hearing') && a.discharge === 'Yes') out.push('Ear pain or discharge: which ear, since when, any treatment?');
    if (has('Hearing') && (a.ringing === 'Yes' || a.ringing === 'Sometimes')) out.push('Tinnitus: one ear or both, constant or on and off, and how much it bothers them.');
    if (has('Giddiness or balance')) {
      if (!answered(a.spellLength)) out.push('How long does each giddy spell last?');
      if (a.withHearing === 'Yes') out.push('Hearing changes during spells: ask about ear fullness and whether hearing comes back between spells.');
      if ((a.bringsOn || []).some(function (x) { return x === 'Turning in bed' || x === 'Moving the head'; })) out.push('Brought on by head movement: which way, and how long does it last each time?');
      if (a.falls === 'Yes') out.push('Falls: how many, any injury, and how they get about now.');
    }
    if (has('Speech or language') && (a.stammer === 'Yes' || a.stammer === 'Sometimes')) out.push('Stammering: when did it start, does it change by situation, and is there a family history?');
    if (has('Feeding or swallowing') && answered(a.eating)) out.push('Swallowing: chest infections, food sticking, or long mealtimes?');
    if (isChild && a.nicu === 'Yes') out.push('Special care after birth: how long, breathing support, antibiotics, jaundice treatment?');
    if (isChild && a.newbornScreen === 'Referred (did not pass)') out.push('Newborn screen not passed: was a follow-up test done, and where?');
    if (isChild && a.birthTerm === 'Early (premature)') out.push('Born early: how many weeks?');
    if (answered(a.familyHistory) && !/^(no|none|nil|not sure)\.?$/i.test(String(a.familyHistory).trim())) out.push('Family history: who, and what was found?');
    return out;
  }
  /*
   * Fields of each department's first form that the pre-visit answers can fill. The clinician checks them; nothing is
   * taken as confirmed. Each entry: form field → answer key (or a function of the answers).
   */
  const HISTORY_PREFILL = {
    'aud-history': { complaint: 'concern', ear: 'ear', onset: function (a) { return a.onset === 'Suddenly' || a.onset === 'Slowly' || a.onset === 'Since birth' ? a.onset : ''; }, duration: 'sinceDetail', tinnitus: 'ringing',
      vertigo: function (a) { return (a.areas || []).indexOf('Giddiness or balance') >= 0 ? 'Yes' : ''; }, discharge: 'discharge', noise: 'noise', previous: 'aids', family: 'familyHistory',
      birth: function (a) { return [a.birthTerm, a.nicu === 'Yes' ? 'NICU / jaundice: ' + (a.nicuDetail || 'yes') : '', a.newbornScreen ? 'Newborn screen: ' + a.newbornScreen : ''].filter(Boolean).join('; '); },
      development: 'milestones', medical: function (a) { return [a.medicines, a.allergies ? 'Allergies: ' + a.allergies : ''].filter(Boolean).join('; '); } },
    'med-consult': { complaint: 'concern', history: function (a) { return [a.since ? 'Since: ' + a.since + (a.sinceDetail ? ' (' + a.sinceDetail + ')' : '') : '', a.course ? 'Course: ' + a.course : '', a.triggers, a.seenBefore ? 'Seen before: ' + a.seenBefore : ''].filter(Boolean).join('\n'); },
      past: function (a) { return [a.pregnancy, a.birthTerm, a.nicu === 'Yes' ? 'NICU / jaundice: ' + (a.nicuDetail || 'yes') : '', a.milestones].filter(Boolean).join('; '); }, meds: 'medicines', allergies: 'allergies', family: 'familyHistory' },
    'ot-eval': { concern: 'concern', history: 'seenBefore' },
    'pt-eval': { concern: 'concern' },
    'sped-eval': { concern: 'concern', school: 'schoolNow' }
  };
  function prefillFromHistory(template, answers) {
    const map = HISTORY_PREFILL[template], tpl = TEMPLATES[template], out = {};
    if (!map || !tpl || !answers) return out;
    const fields = {};
    tpl.sections.forEach(function (s2) { s2.fields.forEach(function (f) { fields[f.k] = f; }); });
    Object.keys(map).forEach(function (k) {
      const src = map[k], f = fields[k];
      let v = typeof src === 'function' ? src(answers) : answers[src];
      if (Array.isArray(v)) v = v.join(', ');
      if (!f || !answered(v)) return;
      if (f.type === 'select' && f.options.indexOf(v) < 0) return;
      out[k] = String(v);
    });
    return out;
  }

  /* Where people find the clinic. Each channel's link carries its key (…?from=instagram). */
  const INTAKE_SOURCES = { instagram: 'Instagram', whatsapp: 'WhatsApp', website: 'Website', linkedin: 'LinkedIn', facebook: 'Facebook', google: 'Google', doctor: 'A doctor', school: 'A school', friend: 'Family or friend', poster: 'Poster / QR code', phone: 'Phone call', 'walk-in': 'Walk-in', other: 'Other' };
  const INTAKE_STATUS = { new: 'New', contacted: 'Called back', registered: 'Registered', closed: 'Closed' };

  /*
   * Warning signs in anything a family writes or says. They show the clinic's number and emergency advice at once and
   * are flagged to the front desk. The list must be signed off by the clinic's doctors.
   */
  const RED_FLAGS = [
    [/sudden(ly)?\b[^.]{0,40}\b(hearing|deaf|can'?t hear|cannot hear)|\b(lost|lose|losing)\b[^.]{0,20}hearing[^.]{0,20}sudden/i, 'Sudden hearing loss'],
    [/\b(faint(ed|ing)?|passed out|black(ed)? out|unconscious|collapsed?)\b/i, 'Fainting or collapse'],
    [/\b(seizure|fit|fits|convulsion)s?\b[^.]{0,40}\b([5-9]|\d{2,})\s*(min|minute)|\b(seizure|convulsion)s?\b[^.]{0,30}\b(won'?t stop|not stopping|long)/i, 'A long seizure'],
    [/chest pain|can'?t breathe|cannot breathe|difficulty breathing|struggling to breathe/i, 'Chest pain or breathing difficulty'],
    [/\b(face|mouth)\b[^.]{0,20}\b(droop|drooping)|\bweak(ness)?\b[^.]{0,20}\bone side|slurred speech/i, 'Signs of a stroke'],
    [/suicid|self[- ]?harm|kill (my|him|her)self|hurt (my|him|her)self|end (my|his|her) life/i, 'Thoughts of self-harm'],
    [/worst headache|headache[^.]{0,30}\b(sudden|severe)\b/i, 'Sudden severe headache']
  ];
  function redFlags(text) {
    const t = String(text || '');
    return RED_FLAGS.filter(function (r) { return r[0].test(t); }).map(function (r) { return r[1]; });
  }

  /* Diary types, so the questions fit the department. Every entry also has date, time, what happened, how bad, how long. */
  const DIARY_KINDS = {
    general: { label: 'Symptoms', extra: [] },
    giddiness: { label: 'Giddiness or vertigo', extra: [['feel', 'What it felt like'], ['withHearing', 'Hearing or ringing during it']] },
    tinnitus: { label: 'Tinnitus (ringing)', extra: [['ear', 'Which ear']] },
    'hearing-aid': { label: 'Hearing aid wear', extra: [['hours', 'Hours worn'], ['problem', 'Any problem']] },
    stammer: { label: 'Stammering moments', extra: [['situation', 'Situation']] },
    words: { label: 'New words or sounds', extra: [['words', 'Words or sounds']] },
    abc: { label: 'Behaviour (before, during, after)', extra: [['before', 'What happened before'], ['after', 'What happened after']] },
    seizure: { label: 'Seizures', extra: [['after', 'How they were afterwards']] },
    pain: { label: 'Pain or falls', extra: [['where', 'Where']] },
    sleep: { label: 'Sleep and feeding', extra: [['sleep', 'Sleep'], ['feeding', 'Feeding']] }
  };
  const DIARY_VIA = { phone: 'Told us by phone', visit: 'Told us at a visit', message: 'Sent by message', family: 'Entered by the family', clinician: 'Clinician’s note' };


  /* ---------- branches: one organisation, several sites ----------
   * A department runs at some branches (d.branchIds; none listed means every branch). Each department episode records
   * the branch where that department sees the patient, so one patient can have therapy at one branch and audiology at
   * another. Staff have a home branch (u.branchId) and may also work at others (u.branchIds). With one branch or none,
   * nothing about branches shows anywhere.
   */
  function activeBranches(state) { return ((state && state.branches) || []).filter(function (b) { return b.active !== false; }); }
  function multiBranch(state) { return activeBranches(state).length > 1; }
  function branchOf(state, id) { return id ? ((state && state.branches) || []).find(function (b) { return b.id === id; }) || null : null; }
  function deptBranches(state, deptId) {
    const all = activeBranches(state), d = deptOf(state && state.departments, deptId);
    if (!d || !(d.branchIds || []).length) return all;
    return all.filter(function (b) { return d.branchIds.indexOf(b.id) >= 0; });
  }
  function runsAt(state, deptId, branchId) { return !branchId || deptBranches(state, deptId).some(function (b) { return b.id === branchId; }); }
  function userBranchIds(user) {
    const out = [];
    [user && user.branchId].concat((user && user.branchIds) || []).forEach(function (id) { if (id && out.indexOf(id) < 0) out.push(id); });
    return out;
  }
  /* Staff with no branch set work everywhere (the director, HR, visiting consultants not yet placed). */
  function worksAt(user, branchId) { const ids = userBranchIds(user); return !branchId || !ids.length || ids.indexOf(branchId) >= 0; }
  /* The first of the preferred branches that runs the department, else the only (or first) one that does. */
  function defaultBranchFor(state, deptId, prefer) {
    const opts = deptBranches(state, deptId);
    if (!opts.length) return '';
    const hit = (prefer || []).find(function (id) { return id && opts.some(function (b) { return b.id === id; }); });
    return hit || opts[0].id;
  }
  /* Where a session happens: as booked, else where the patient's department sees them, else their usual branch. */
  function apptBranch(state, a) {
    if (!a) return '';
    if (a.branchId) return a.branchId;
    const dept = apptDept(state, a);
    const ep = (state.episodes || []).find(function (e) { return e.patientId === a.patientId && e.deptId === dept && e.branchId && e.status !== 'declined'; });
    if (ep) return ep.branchId;
    const p = (state.patients || []).find(function (x) { return x.id === a.patientId; });
    return (p && p.homeBranchId) || '';
  }
  /* Filter helper: records with no branch known show in every branch's view, so nothing is ever lost from sight. */
  function inBranch(branchId, recBranch) { return !branchId || branchId === 'all' || !recBranch || recBranch === branchId; }
  /* Which branch each department sees this patient at: [{ deptId, branchId, status }]. */
  function patientBranches(state, pid) {
    return (state.episodes || []).filter(function (e) { return e.patientId === pid && OPEN_EPISODE.indexOf(e.status) >= 0 && e.branchId; })
      .map(function (e) { return { deptId: e.deptId, branchId: e.branchId, status: e.status }; });
  }
  function crossBranch(ref) { return !!(ref && ref.fromBranchId && ref.toBranchId && ref.fromBranchId !== ref.toBranchId); }
  /* One row per branch for a period: patients in care, sessions, attended, income received and referrals between branches. */
  function branchSummary(state, from, to) {
    const rows = activeBranches(state).map(function (b) {
      return { branch: b, inCare: 0, newPatients: 0, sessions: 0, attended: 0, missed: 0, income: 0, referralsIn: 0, referralsOut: 0, staff: 0, depts: 0 };
    });
    const row = function (id) { return rows.find(function (r) { return r.branch.id === id; }); };
    (state.episodes || []).forEach(function (e) {
      const r = row(e.branchId);
      if (!r) return;
      if (e.status === 'active') r.inCare++;
      const o = String(e.openedAt || '').slice(0, 10);
      if (o >= from && o <= to && e.status !== 'declined') r.newPatients++;
    });
    (state.appointments || []).forEach(function (a) {
      if (a.busy || a.date < from || a.date > to || a.status === 'cancelled') return;
      const r = row(apptBranch(state, a));
      if (!r) return;
      r.sessions++;
      if (a.status === 'attended' || a.status === 'completed') r.attended++;
      if (a.status === 'missed') r.missed++;
      if (a.payment && (a.payment.status === 'paid' || a.payment.status === 'insurance')) r.income += Number(a.payment.amount) || 0;
    });
    (state.referrals || []).forEach(function (f) {
      if (!crossBranch(f) || f.at < from || f.at > to) return;
      const a = row(f.toBranchId), b = row(f.fromBranchId);
      if (a) a.referralsIn++;
      if (b) b.referralsOut++;
    });
    (state.users || []).forEach(function (u) { userBranchIds(u).forEach(function (id) { const r = row(id); if (r) r.staff++; }); });
    rows.forEach(function (r) { r.depts = (state.departments || []).filter(function (d) { return d.active !== false && runsAt(state, d.id, r.branch.id); }).length; });
    return rows;
  }

  /* ---------- HR: staff files, leave balances, registrations, CPD and appraisals ----------
   * Staff files live in their own collection (state.hr, one per person, id 'hr_' + userId) because the users list is
   * shared with everyone. HR and the director read and change them; the person reads their own, without HR's notes.
   * HR never sees patients.
   */
  const EMPLOYMENT_TYPES = { full: 'Full-time', part: 'Part-time', contract: 'Contract', visiting: 'Visiting consultant', intern: 'Intern / trainee', volunteer: 'Volunteer' };
  const HR_DOCS = ['Photo ID', 'Address proof', 'Degree certificates', 'Professional registration', 'Signed contract', 'Confidentiality agreement', 'Police verification', 'Bank details for salary'];
  const LEAVE_BUCKETS = { annual: 'Annual', sick: 'Sick', study: 'Study & training', other: 'Other' };
  const DEFAULT_ENTITLEMENT = { annual: 18, sick: 12, study: 5 };
  function leaveBucket(reason) {
    const r = String(reason || '').toLowerCase();
    if (/annual|holiday|vacation|casual/.test(r)) return 'annual';
    if (/sick|medical|ill/.test(r)) return 'sick';
    if (/study|exam|conference|training|course|cpd/.test(r)) return 'study';
    return 'other';
  }
  /* Working days (Monday to Saturday) between two dates, both included, counting only those inside [from, to]. */
  function workdaysBetween(a, b, from, to) {
    let n = 0;
    const start = from && a < from ? from : a, end = to && b > to ? to : b;
    for (let d = start; d <= end; d = addDays(d, 1)) { if (new Date(d + 'T12:00:00Z').getUTCDay() !== 0) n++; }
    return n;
  }
  function hrRecordOf(state, userId) { return ((state && state.hr) || []).find(function (h) { return h.userId === userId; }) || null; }
  /* Leave for one person in one year: per bucket, allowed (entitlement), taken (approved, past), booked (approved, future, or asked for) and left. */
  function leaveBalance(state, userId, year, today) {
    today = today || todayISO();
    const rec = hrRecordOf(state, userId) || {};
    const ent = Object.assign({}, DEFAULT_ENTITLEMENT, rec.entitlement || {});
    const from = year + '-01-01', to = year + '-12-31';
    const out = {};
    Object.keys(LEAVE_BUCKETS).forEach(function (k) { out[k] = { allowed: k === 'other' ? null : Number(ent[k]) || 0, taken: 0, booked: 0, left: null }; });
    (state.leave || []).forEach(function (l) {
      if (l.busy || l.userId !== userId || l.status === 'declined' || l.to < from || l.from > to) return;
      const b = out[leaveBucket(l.reason)];
      const pastTo = l.to < today ? l.to : addDays(today, -1);
      const past = l.status === 'requested' ? 0 : (l.from < today ? workdaysBetween(l.from, pastTo, from, to) : 0);
      b.taken += past;
      b.booked += workdaysBetween(l.from, l.to, from, to) - past;
    });
    Object.keys(out).forEach(function (k) { if (out[k].allowed != null) out[k].left = out[k].allowed - out[k].taken - out[k].booked; });
    return out;
  }
  function daysUntil(iso, today) { return iso ? Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse((today || todayISO()) + 'T12:00:00Z')) / 86400000) : null; }
  /* What HR should act on for one person: registrations, documents, probation, appraisal, CPD. Level 'bad' or 'warn'. */
  function hrAlerts(rec, user, today) {
    today = today || todayISO();
    const out = [];
    if (!rec) return user && user.role !== 'student' ? [{ kind: 'file', level: 'warn', text: 'No staff file yet' }] : [];
    if (rec.endDate && rec.endDate < today) return [];
    (rec.registrations || []).forEach(function (r) {
      const d = daysUntil(r.expires, today);
      if (d == null) return;
      if (d < 0) out.push({ kind: 'registration', level: 'bad', text: (r.body || 'Registration') + ' expired ' + formatDate(r.expires, { day: 'numeric', month: 'short', year: 'numeric' }) });
      else if (d <= 60) out.push({ kind: 'registration', level: 'warn', text: (r.body || 'Registration') + ' expires in ' + d + ' day' + (d === 1 ? '' : 's') });
    });
    const missing = HR_DOCS.filter(function (k) { return !(rec.docs || {})[k]; });
    if (missing.length) out.push({ kind: 'docs', level: 'warn', text: missing.length + ' document' + (missing.length === 1 ? '' : 's') + ' to collect' });
    const pd = daysUntil(rec.probationEnd, today);
    if (pd != null && pd >= 0 && pd <= 30) out.push({ kind: 'probation', level: 'warn', text: 'Probation ends in ' + pd + ' day' + (pd === 1 ? '' : 's') });
    const last = (rec.appraisals || []).map(function (a) { return a.date; }).sort().pop() || '';
    const next = (rec.appraisals || []).map(function (a) { return a.nextDate; }).filter(Boolean).sort().pop() || '';
    // Students, interns and volunteers have supervision and coursework, not appraisals.
    const appraised = !(user && user.role === 'student') && ['intern', 'volunteer'].indexOf(rec.type) < 0;
    const due = !appraised ? '' : next || (last ? addYears(last, 1) : rec.startDate ? addYears(rec.startDate, 1) : '');
    if (due && due <= addDays(today, 30)) out.push({ kind: 'appraisal', level: due < today ? 'bad' : 'warn', text: 'Appraisal ' + (due < today ? 'overdue since ' : 'due ') + formatDate(due, { day: 'numeric', month: 'short', year: 'numeric' }) });
    if (rec.cpdTarget) {
      const y = today.slice(0, 4), h = (rec.cpd || []).filter(function (c) { return String(c.date).slice(0, 4) === y; }).reduce(function (n, c) { return n + (Number(c.hours) || 0); }, 0);
      if (today.slice(5) >= '10-01' && h < rec.cpdTarget) out.push({ kind: 'cpd', level: 'warn', text: 'CPD ' + h + ' of ' + rec.cpdTarget + ' hours this year' });
    }
    return out;
  }
  function seesHr(user) { return !!user && (user.role === 'hr' || !!user.hr || user.role === 'manager' || isOrgLead(user)); }
  /* Who keeps staff files: HR (the role, or the HR job on another account) and the Administrator (the director reads them). */
  function keepsHr(user) { return !!user && (user.role === 'hr' || (!!user.hr && user.role !== 'student' && !user.pending) || runsAdmin(user)); }
  /*
   * Leavers: an account closes at the end of the leaving date in the person's staff file. Returns true when closed.
   */
  function accountClosed(state, user, today) {
    const h = user && hrRecordOf(state, user.id);
    return !!(h && h.endDate && h.endDate < (today || todayISO()));
  }

  /* ---------- clinic structure: who does which job, from a few questions (setup, and Settings → Clinic structure) ----------
   * answers: { sees: most|some|no|business, treatsIn, size: '1-5'|'6-15'|'16-40'|'40+',
   *   reception: me|other|none, billing: me|desk|none, office: me|other, hr: me|office|other|none, heads: me|other,
   *   approvals: true|false (asked only when someone else runs the office or heads a department),
   *   people: { reception, office, hr: {name, email}, heads: { deptId: {name, email} } } }
   * Returns { director, accounts, settings, modules, summary, error }: what to set on the director's own account,
   * accounts to create, clinic settings and modules switched off, and one plain line per person.
   */
  const CLINIC_SIZES = { '1-5': '1–5 people', '6-15': '6–15 people', '16-40': '16–40 people', '40+': 'More than 40' };
  function teamPlan(a, depts) {
    a = a || {};
    const ppl = a.people || {}, accounts = [], modules = {}, summary = [];
    const who = function (k) { const x = ppl[k] || {}; return { name: String(x.name || '').trim(), email: String(x.email || '').trim() }; };
    const need = function (k, label) { const x = who(k); return x.name && x.email ? x : { error: 'Give a name and email for ' + label + '.' }; };
    // Heading the departments yourself means answering referrals and allotting: a director who does that works in the records.
    if (a.sees === 'business' && a.heads !== 'other') return { error: 'Without clinical records you cannot head the departments. Choose a head per department.' };
    const access = a.sees === 'business' ? 'business' : a.sees === 'no' && a.heads === 'other' ? 'overseeing' : 'practising';
    const dir = { directorAccess: access, treatsIn: access === 'practising' ? a.treatsIn || '' : '', alsoAdmin: a.office !== 'other', registers: a.reception === 'me' && access !== 'business',
      bills: a.billing === 'me', hr: a.hr === 'me' };
    const jobs = [access === 'practising' && a.sees === 'no' ? 'works in the records, no caseload' : access === 'practising' ? 'sees patients' + (dir.treatsIn ? ' in ' + ((deptOf(depts, dir.treatsIn) || {}).name || '') : '') : access === 'business' ? 'reports and approvals, no clinical records' : 'oversees, reads every record'];
    if (dir.alsoAdmin) jobs.push('runs the office');
    if (dir.registers) jobs.push('registers patients');
    if (dir.bills) jobs.push('bills');
    if (dir.hr) jobs.push('keeps HR');
    if (a.heads !== 'other') jobs.push('heads every department');
    summary.push({ who: 'You', what: 'Director: ' + jobs.join(', ') });
    const ex = a.existing || {};
    if (a.reception === 'other' && !ex.reception) {
      const x = need('reception', 'the front desk'); if (x.error) return x;
      accounts.push({ key: 'reception', name: x.name, email: x.email, role: 'admin', deptId: '' });
    }
    if (a.office === 'other' && !ex.office) {
      const x = need('office', 'the Administrator'); if (x.error) return x;
      accounts.push({ key: 'office', name: x.name, email: x.email, role: 'manager', deptId: '', hr: a.hr === 'office' });
    }
    if (a.hr === 'other' && !ex.hr) {
      const x = need('hr', 'HR'); if (x.error) return x;
      if (accounts.some(function (y) { return y.email.toLowerCase() === x.email.toLowerCase(); })) return { error: 'HR has the same email as someone else here. Choose "Same person as the office" instead.' };
      accounts.push({ key: 'hr', name: x.name, email: x.email, role: 'hr', deptId: '' });
    }
    if (a.hr === 'office' && a.office !== 'other') dir.hr = true;
    if (a.office === 'other' && ex.office && a.hr === 'office') dir.officeHr = true;
    if (a.billing === 'desk' && a.reception !== 'other') return { error: 'Billing by the front desk needs a front desk person.' };
    if (a.billing === 'none') modules.billing = false;
    if (a.hr === 'none') modules.hr = false;
    if (a.heads === 'other') {
      const hs = ppl.heads || {};
      Object.keys(hs).forEach(function (deptId) {
        const x = hs[deptId] || {};
        if (String(x.name || '').trim() && String(x.email || '').trim()) accounts.push({ key: 'head:' + deptId, name: String(x.name).trim(), email: String(x.email).trim(), role: 'supervisor', deptId: deptId });
      });
    }
    const emails = {};
    for (let i = 0; i < accounts.length; i++) {
      const e = accounts[i].email.toLowerCase();
      if (emails[e]) return { error: accounts[i].email + ' is given twice.' };
      emails[e] = true;
    }
    const others = a.office === 'other' || a.heads === 'other';
    const big = a.size === '16-40' || a.size === '40+';
    const approvals = others ? (a.approvals == null ? big : !!a.approvals) : false;
    accounts.forEach(function (x) {
      const label = x.role === 'admin' ? 'Front desk' + (a.billing === 'desk' ? ' and billing' : '') : x.role === 'manager' ? 'Administrator' + (x.hr ? ' and HR' : '') : x.role === 'hr' ? 'HR' : 'Head of ' + ((deptOf(depts, x.deptId) || {}).name || 'department');
      summary.push({ who: x.name, what: label });
    });
    if (a.reception === 'none') summary.push({ who: 'Clinicians', what: 'register their own patients' });
    if (modules.billing === false) summary.push({ who: 'Billing', what: 'off' });
    if (modules.hr === false) summary.push({ who: 'HR', what: 'off' });
    summary.push({ who: 'Approvals', what: approvals ? 'on: new staff, departments and erasures wait for you' : 'off: changes take effect directly' });
    return { director: dir, accounts: accounts, settings: { approvals: approvals, clinicSize: CLINIC_SIZES[a.size] ? a.size : '' }, modules: modules, summary: summary };
  }
  /* The answers that describe a clinic as it stands, to start Settings → Clinic structure from. */
  function teamAnswers(state, director) {
    const users = (state.users || []).filter(function (u) { return !u.busy && !u.pending; }), set = state.settings || {}, mods = set.modules || {};
    const has = function (f) { return users.some(f); };
    const acc = directorAccess(director);
    return { sees: acc === 'business' ? 'business' : acc === 'overseeing' ? 'no' : 'most', treatsIn: director.treatsIn || '', size: set.clinicSize || '',
      reception: has(function (u) { return u.role === 'admin'; }) ? 'other' : director.registers ? 'me' : 'none',
      billing: mods.billing === false ? 'none' : director.bills || !has(function (u) { return u.role === 'admin'; }) ? 'me' : 'desk',
      office: has(function (u) { return u.role === 'manager'; }) && !director.alsoAdmin ? 'other' : 'me',
      hr: mods.hr === false ? 'none' : has(function (u) { return u.role === 'hr'; }) ? 'other' : has(function (u) { return u.role === 'manager' && u.hr; }) ? 'office' : 'me',
      heads: has(isDeptHead) ? 'other' : 'me', approvals: set.approvals !== false };
  }

  /* Changes worth making as the clinic grows: shown to the director, never made without them. */
  function structureSuggestions(state, director) {
    const users = (state.users || []).filter(function (u) { return !u.busy && !u.pending; }), set = state.settings || {}, out = [];
    if (!isOrgLead(director)) return out;
    if (director.alsoAdmin && users.some(function (u) { return u.role === 'manager'; })) out.push('There is an Administrator now. Hand over running the office?');
    if (users.length > 15 && set.approvals === false) out.push(users.length + ' people work here. Turn on approvals for new staff and departments?');
    const branches = (state.branches || []).filter(function (b) { return b.active !== false; });
    if (branches.length > 1 && !users.some(function (u) { return u.role === 'admin' && u.branchId; })) out.push('Several branches: give each front desk its home branch.');
    if (users.some(function (u) { return u.role === 'admin'; }) && users.some(function (u) { return u.registers && u.role !== 'admin'; })) out.push('There is a front desk now. Stop others registering patients?');
    return out;
  }

  /* ---------- approvals: the director signs off what the Administrator (or a department head) asks for ----------
   * staff: a new account (it cannot sign in until approved) · department: a new department (inactive until approved)
   * erasure: erasing a patient's record (the director's approval erases it, with a deletion receipt)
   * Budgets and money requests are approved in TJS Pay. A director who also runs administration needs no approval.
   */
  const APPROVAL_KINDS = { staff: 'New staff account', department: 'New department', erasure: 'Erase a patient record' };
  /* Approvals can be switched off (small clinics): changes then take effect directly. */
  function needsApproval(by, settings) { return !(settings && settings.approvals === false) && !isOrgLead(by); }
  /* The director decides; so does the deputy they name (while they are away, or any time they choose). */
  function canApprove(user, settings, kind) { return isOrgLead(user) || (kind !== 'erasure' && !!user && !user.pending && !!settings && !!settings.deputyApproverId && settings.deputyApproverId === user.id); }
  function approvalsOf(state, filter) {
    return (state.approvals || []).filter(function (a) {
      return (!filter || !filter.status || a.status === filter.status) && (!filter || !filter.kind || a.kind === filter.kind) && (!filter || !filter.refId || a.refId === filter.refId);
    });
  }
  function pendingApproval(state, kind, refId) { return approvalsOf(state, { kind: kind, refId: refId, status: 'pending' })[0] || null; }
  /* A new approval request. Returns { approval } or { error }. */
  function requestApproval(state, a, by) {
    if (!APPROVAL_KINDS[a.kind]) return { error: 'Unknown kind of approval.' };
    if (!a.refId) return { error: 'Nothing to approve.' };
    if (pendingApproval(state, a.kind, a.refId)) return { error: 'Already waiting for the director.' };
    return { approval: { id: 'apv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: a.kind, refId: a.refId, summary: String(a.summary || '').slice(0, 200),
      reason: String(a.reason || '').slice(0, 500), requestedBy: by ? by.id : '', requestedAt: new Date().toISOString(), status: 'pending' } };
  }
  /* The director's answer. Returns { approval } (a changed copy) or { error }. */
  function decideApproval(appr, approve, note, by, settings) {
    if (!appr) return { error: 'Approval not found.' };
    if (!canApprove(by, settings, appr.kind)) return { error: appr.kind === 'erasure' ? 'Only the director approves erasing a record.' : 'Only the director (or their deputy) approves.' };
    if (appr.requestedBy === by.id && !isOrgLead(by)) return { error: 'You cannot approve your own request.' };
    if (appr.status !== 'pending') return { error: 'This has already been decided.' };
    if (!approve && !String(note || '').trim()) return { error: 'Give a reason for declining.' };
    return { approval: Object.assign({}, appr, { status: approve ? 'approved' : 'declined', decidedBy: by.id, decidedAt: new Date().toISOString(), note: String(note || '').trim().slice(0, 500) }) };
  }
  /* One row per person for a month: days in, hours, leave days and missing time-outs, for payroll. */
  function payrollRows(state, ym, today) {
    today = today || todayISO();
    const from = ym + '-01';
    const last = toISODate(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0));
    return (state.users || []).filter(function (u) { return !u.busy; }).map(function (u) {
      const recs = (state.timeclock || []).filter(function (r) { return r.userId === u.id && r.date >= from && r.date <= last; });
      const mins = recs.reduce(function (n, r) { return n + (workedMinutes(r) || 0); }, 0);
      const leave = {};
      Object.keys(LEAVE_BUCKETS).forEach(function (k) { leave[k] = 0; });
      (state.leave || []).forEach(function (l) {
        if (l.busy || l.userId !== u.id || ['approved', 'covered'].indexOf(l.status) < 0 || l.to < from || l.from > last) return;
        leave[leaveBucket(l.reason)] += workdaysBetween(l.from, l.to, from, last);
      });
      const h = hrRecordOf(state, u.id) || {};
      return { user: u, employeeId: h.employeeId || '', type: EMPLOYMENT_TYPES[h.type] || '', days: recs.filter(function (r) { return r.in; }).length, minutes: mins,
        missing: recs.filter(function (r) { return clockStatus(r, today) === 'missing'; }).length, leave: leave };
    });
  }
  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function payrollCsv(rows, departments) {
    const head = ['Employee ID', 'Name', 'Department', 'Employment', 'Days in', 'Hours', 'Annual leave days', 'Sick leave days', 'Study leave days', 'Other leave days', 'Missing time-outs'];
    return [head].concat(rows.map(function (r) {
      return [r.employeeId, r.user.name, (deptOf(departments, r.user.deptId) || {}).name || '', r.type, r.days, (r.minutes / 60).toFixed(2), r.leave.annual, r.leave.sick, r.leave.study, r.leave.other, r.missing];
    })).map(function (row) { return row.map(csvCell).join(','); }).join('\n');
  }

  /* ---------- a menu each person can shape ----------
   * Clinic modules (the director switches a feature off for everyone) and each person's own menu and tabs:
   * hidden items and their order. Hiding is tidiness, not access: pages keep their own access rules.
   */
  const MODULES = {
    billing: { label: 'Billing & budgets', nav: ['billing'], tabs: ['billing'] },
    registers: { label: 'Registers', nav: ['registers'] },
    materials: { label: 'Materials', nav: ['materials'] },
    reports: { label: 'Family reports & reminders', nav: ['reports'] },
    goals: { label: 'Goals page', nav: ['goals'] },
    team: { label: 'Team calendar', nav: ['team'] },
    requests: { label: 'Online requests', nav: ['requests'] },
    attendance: { label: 'Time in / time out', nav: ['attendance'] },
    hr: { label: 'HR', nav: ['hr'] },
    diary: { label: 'Symptom diary', tabs: ['diary'] },
    previsit: { label: 'Pre-visit history', tabs: ['previsit'] },
    coursework: { label: 'Students & coursework', nav: ['cases'], tabs: ['review'] }
  };
  const LOCKED_NAV = ['home', 'privacy'];
  function moduleOn(settings, key) { return !(settings && settings.modules && settings.modules[key] === false); }
  /* Nav keys or tab keys switched off by the clinic. kind: 'nav' or 'tabs'. */
  function modulesOff(settings, kind) {
    const out = [];
    Object.keys(MODULES).forEach(function (k) { if (!moduleOn(settings, k)) (MODULES[k][kind] || []).forEach(function (x) { out.push(x); }); });
    return out;
  }
  /* Apply a person's choices to a list of [key, label] items: their order first, then anything new, without what they hid. */
  function arrange(items, pref, locked) {
    pref = pref || {};
    locked = locked || [];
    const keys = items.map(function (t) { return t[0]; });
    const order = (pref.order || []).filter(function (k) { return keys.indexOf(k) >= 0; });
    keys.forEach(function (k) { if (order.indexOf(k) < 0) order.push(k); });
    const hidden = (pref.hidden || []).filter(function (k) { return locked.indexOf(k) < 0; });
    return order.filter(function (k) { return hidden.indexOf(k) < 0; }).map(function (k) { return items[keys.indexOf(k)]; });
  }
  function prefsOf(state, userId) { return ((state && state.prefs) || []).find(function (p) { return p.userId === userId; }) || null; }

  const DEMO_VERSION = 12;
  // Shown at the foot of every page, so anyone can tell which release they are using.
  const APP_VERSION = '2026.12.05 · Administrator and approvals';

  const api = {
    uid: uid, toISODate: toISODate, todayISO: todayISO, addDays: addDays,
    formatDate: formatDate, formatTime: formatTime, accuracy: accuracy, age: age,
    smartStatement: smartStatement, goalSeries: goalSeries, goalStats: goalStats,
    materialsForDay: materialsForDay, appointmentMaterialIds: appointmentMaterialIds,
    clientReport: clientReport, PROGRESS_LABELS: PROGRESS_LABELS,
    toMinutes: toMinutes, fromMinutes: fromMinutes, layoutDay: layoutDay, splitByLunch: splitByLunch,
    CONDITIONS: CONDITIONS, conditionFamily: conditionFamily, ageGroup: ageGroup, caseLabel: caseLabel,
    ROLES: ROLES, VISIT_DISCIPLINES: VISIT_DISCIPLINES, countsVisits: countsVisits, worksInVisits: worksInVisits, CLINIC_SIZES: CLINIC_SIZES, teamPlan: teamPlan, teamAnswers: teamAnswers, structureSuggestions: structureSuggestions, DIRECTOR_ACCESS: DIRECTOR_ACCESS, directorAccess: directorAccess, practises: practises, businessOnly: businessOnly, registersPatients: registersPatients, anyRegistrar: anyRegistrar, accountClosed: accountClosed, canApprove: canApprove, registerEpisode: registerEpisode, DISCIPLINES: DISCIPLINES, SPECIALTIES: SPECIALTIES, DEFAULT_DEPARTMENTS: DEFAULT_DEPARTMENTS, EPISODE_STATUS: EPISODE_STATUS,
    EPISODE_SOURCE: EPISODE_SOURCE, ORIGINS: ORIGINS, originOf: originOf, requestNewPatient: requestNewPatient, registerAtDesk: registerAtDesk, CLINICAL_PATIENT_FIELDS: CLINICAL_PATIENT_FIELDS, deptOf: deptOf, jobTitle: jobTitle, isOrgLead: isOrgLead,
    isDeptHead: isDeptHead, legacyEpisodes: legacyEpisodes, openEpisodeIn: openEpisodeIn, headsOf: headsOf, deptClinicians: deptClinicians,
    admitToDept: admitToDept, referToDept: referToDept, respondToReferral: respondToReferral, allotEpisode: allotEpisode, closeEpisode: closeEpisode, mirrorSpeech: mirrorSpeech, leaveApprovers: leaveApprovers, handlesLeaveOf: handlesLeaveOf,
    canSeeMaterial: canSeeMaterial, canManageAccount: canManageAccount, sameDepartment: sameDepartment,
    TEMPLATES: TEMPLATES, templatesFor: templatesFor, DISCIPLINE_AREAS: DISCIPLINE_AREAS, EARS: EARS, AG_FREQS: AG_FREQS, AG_BONE: AG_BONE,
    hearingGrade: hearingGrade, DEVICE_TYPES: DEVICE_TYPES, MAKERS: MAKERS, FITTING_KINDS: FITTING_KINDS, electrodeCount: electrodeCount,
    deviceAlerts: deviceAlerts, matchBridgeSession: matchBridgeSession, audiogramSummary: audiogramSummary, speechChecks: speechChecks, wrsRating: wrsRating, airBoneGaps: airBoneGaps, evaluationSummary: evaluationSummary, initials: initials, caseCode: caseCode, deptCodeOf: deptCodeOf, firstDeptOf: firstDeptOf, canSeePatient: canSeePatient, canAllot: canAllot,
    addYears: addYears, isPastRetention: isPastRetention, DOC_TYPES: DOC_TYPES, DOC_FIELDS: DOC_FIELDS, DOC_STATUS: DOC_STATUS,
    prefillDoc: prefillDoc, caseProgress: caseProgress,
    RESCHEDULED_BY: RESCHEDULED_BY, sessionCounts: sessionCounts, overlaps: overlaps, onLeave: onLeave,
    clinicianFor: clinicianFor, sessionsFor: sessionsFor, pickCover: pickCover, coverCandidates: coverCandidates,
    COURSEWORK: COURSEWORK, docLabel: docLabel, docFields: docFields, DEMO_VERSION: DEMO_VERSION, APP_VERSION: APP_VERSION,
    PAY_STATUS: PAY_STATUS, PAY_METHODS: PAY_METHODS, currencyFor: currencyFor, formatMoney: formatMoney, periodRange: periodRange, periodLabel: periodLabel,
    PAY_DEMO_URL: PAY_DEMO_URL, PAY_STATES: PAY_STATES, emailIn: emailIn, payBillable: payBillable, payLinked: payLinked, paySyncPayload: paySyncPayload, applyPayResult: applyPayResult, payRole: payRole,
    apptDept: apptDept, DEPT_OWNED: DEPT_OWNED, recordDept: recordDept, goalDept: goalDept, canEditRecord: canEditRecord, deptByDiscipline: deptByDiscipline,
    registerCounts: registerCounts, yearReport: yearReport, registerReviewers: registerReviewers,
    greeting: greeting, monthGrid: monthGrid, toMin: toMin, clockStatus: clockStatus, workedMinutes: workedMinutes, hoursLabel: hoursLabel, correctClock: correctClock,
    HISTORY: HISTORY, AREAS_ASKED: AREAS_ASKED, historyQuestions: historyQuestions, historySections: historySections, historyGaps: historyGaps, historySuggestions: historySuggestions, answered: answered,
    HISTORY_PREFILL: HISTORY_PREFILL, prefillFromHistory: prefillFromHistory, INTAKE_SOURCES: INTAKE_SOURCES, INTAKE_STATUS: INTAKE_STATUS, redFlags: redFlags, DIARY_KINDS: DIARY_KINDS, DIARY_VIA: DIARY_VIA,
    HA_STAGES: HA_STAGES, haJourney: haJourney, handoverLine: handoverLine, REFERRED_BY: REFERRED_BY,
    PATIENT_COLLECTIONS: PATIENT_COLLECTIONS, splitForBackup: splitForBackup, mergeBundles: mergeBundles,
    weekStart: weekStart, freeSlots: freeSlots, CHANNEL_LABELS: CHANNEL_LABELS, LETTER_KINDS: LETTER_KINDS, letterDraft: letterDraft, mailtoLink: mailtoLink,
    MEETING_APPS: MEETING_APPS, meetingLink: meetingLink, icsCalendar: icsCalendar, calendarLinks: calendarLinks,
    CHANNELS: CHANNELS, reminderChannel: reminderChannel, fillTemplate: fillTemplate, templateWarnings: templateWarnings, smsParts: smsParts, maskPhone: maskPhone,
    activeBranches: activeBranches, multiBranch: multiBranch, branchOf: branchOf, deptBranches: deptBranches, runsAt: runsAt, userBranchIds: userBranchIds, worksAt: worksAt,
    defaultBranchFor: defaultBranchFor, apptBranch: apptBranch, inBranch: inBranch, patientBranches: patientBranches, crossBranch: crossBranch, branchSummary: branchSummary,
    EMPLOYMENT_TYPES: EMPLOYMENT_TYPES, HR_DOCS: HR_DOCS, LEAVE_BUCKETS: LEAVE_BUCKETS, DEFAULT_ENTITLEMENT: DEFAULT_ENTITLEMENT, leaveBucket: leaveBucket, workdaysBetween: workdaysBetween,
    hrRecordOf: hrRecordOf, leaveBalance: leaveBalance, hrAlerts: hrAlerts, seesHr: seesHr, keepsHr: keepsHr, runsAdmin: runsAdmin, oversees: oversees, seesSecurity: seesSecurity,
    APPROVAL_KINDS: APPROVAL_KINDS, needsApproval: needsApproval, approvalsOf: approvalsOf, pendingApproval: pendingApproval, requestApproval: requestApproval, decideApproval: decideApproval, payrollRows: payrollRows, payrollCsv: payrollCsv,
    MODULES: MODULES, LOCKED_NAV: LOCKED_NAV, moduleOn: moduleOn, modulesOff: modulesOff, arrange: arrange, prefsOf: prefsOf
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== 'undefined' ? window : this);
