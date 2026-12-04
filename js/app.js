// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
/* UI: hash router, views and forms. */
(function () {
  'use strict';
  const L = window.Logic;
  const S = window.Store;
  const Sync = window.Sync;
  const C = window.Consent;
  const R = window.Regions;
  function region() { return R.region(S.state.settings.region); }
  const view = document.getElementById('view');
  const modal = document.getElementById('modal');

  const AREAS = ['Articulation', 'Phonology', 'Expressive language', 'Receptive language', 'Fluency', 'Voice', 'Pragmatics', 'AAC', 'Feeding / swallowing', 'Literacy', 'Other'];
  const CUEING = ['Independent', 'Minimal', 'Moderate', 'Maximal'];
  const PROGRESS = ['improving', 'steady', 'emerging', 'regressing', 'met'];
  const TREND = { up: '▲ Improving', down: '▼ Declining', steady: '► Steady', none: '—' };

  /* ---------- helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function opt(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (selected ? ' selected' : '') + '>' + esc(label) + '</option>';
  }
  function maps() {
    const st = S.state;
    return { goals: S.byId(st.goals), materials: S.byId(st.materials), patients: S.byId(st.patients) };
  }
  function parseHash() {
    const raw = route.replace(/^#\/?/, '');
    const [path, qs] = raw.split('?');
    const params = {};
    (qs || '').split('&').filter(Boolean).forEach(function (kv) {
      const [k, v] = kv.split('=');
      params[decodeURIComponent(k)] = decodeURIComponent(v || '');
    });
    return { parts: path.split('/').filter(Boolean), params: params };
  }
  let route = location.hash || '#/schedule';
  function go(hash) {
    if (hash === route) return;
    route = hash;
    try { history.replaceState(null, '', hash); } catch (e) { /* sandboxed frame */ }
    render();
    window.scrollTo(0, 0);
  }
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  function ask(message, okLabel) {
    const dlg = document.getElementById('confirm');
    dlg.innerHTML = '<form method="dialog" class="confirm-form"><p>' + esc(message) + '</p><div class="actions">' +
      '<button class="btn" value="no">Cancel</button> <button class="btn btn-danger-solid" value="yes">' + esc(okLabel || 'Delete') + '</button></div></form>';
    return new Promise(function (resolve) {
      dlg.addEventListener('close', function done() { dlg.removeEventListener('close', done); resolve(dlg.returnValue === 'yes'); });
      dlg.returnValue = '';
      dlg.showModal();
      dlg.querySelector('[value=no]').focus();
    });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Copied to clipboard'); }, fallback);
    } else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Copied to clipboard'); } catch (e) { toast('Copy failed – select and copy manually'); }
      ta.remove();
    }
  }
  function statusBadge(appt) {
    const log = S.logForAppointment(appt.id);
    if (appt.status === 'cancelled') return '<span class="badge badge-muted">Cancelled</span>';
    if (log && log.reportSent) return '<span class="badge badge-good">Report sent</span>';
    if (log) return '<span class="badge badge-info">Logged</span>';
    if (appt.status === 'missed') return '<span class="badge badge-warn">Did not attend</span>';
    if (appt.status === 'attended' || appt.status === 'completed') return '<span class="badge badge-good">Attended</span>';
    return '<span class="badge">Scheduled</span>';
  }
  function dateNav(base, date, extra) {
    return '<div class="date-nav">' +
      '<a class="btn btn-ghost" href="#/' + base + '?date=' + L.addDays(date, -1) + '" aria-label="Previous day">‹</a>' +
      '<input type="date" class="date-input" data-nav="' + base + '" value="' + date + '" aria-label="Choose date">' +
      '<a class="btn btn-ghost" href="#/' + base + '?date=' + L.addDays(date, 1) + '" aria-label="Next day">›</a>' +
      (date !== L.todayISO() ? '<a class="btn btn-ghost" href="#/' + base + '?date=' + L.todayISO() + '">Today</a>' : '') +
      (extra || '') + '</div>';
  }
  function tabs(baseHash, current, list) {
    return '<nav class="tabs" role="tablist">' + list.map(function (t) {
      return '<a role="tab" class="tab' + (t[0] === current ? ' active' : '') + '" href="' + baseHash + '?tab=' + t[0] + '"' +
        (t[0] === current ? ' aria-selected="true"' : '') + '>' + esc(t[1]) + '</a>';
    }).join('') + '</nav>';
  }
  function trendClass(t) { return t === 'up' ? 'good' : t === 'down' ? 'bad' : ''; }

  /* ---------- progress chart (inline SVG) ---------- */

  function chart(series, target) {
    if (!series.length) return '<p class="muted small">No data logged yet.</p>';
    const W = 560, H = 180, pl = 34, pr = 12, pt = 12, pb = 26;
    const iw = W - pl - pr, ih = H - pt - pb;
    const x = function (i) { return pl + (series.length === 1 ? iw / 2 : i * iw / (series.length - 1)); };
    const y = function (v) { return pt + ih - v / 100 * ih; };
    let svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Accuracy over time">';
    [0, 25, 50, 75, 100].forEach(function (v) {
      svg += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text class="axis" x="' + (pl - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>';
    });
    if (target) {
      svg += '<line class="target" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(target) + '" y2="' + y(target) + '"/>' +
        '<text class="target-label" x="' + (W - pr) + '" y="' + (y(target) - 5) + '" text-anchor="end">Target ' + target + '%</text>';
    }
    const pts = series.map(function (p, i) { return x(i) + ',' + y(p.accuracy); }).join(' ');
    svg += '<polyline class="line" points="' + pts + '"/>';
    const step = Math.ceil(series.length / 8);
    series.forEach(function (p, i) {
      svg += '<circle class="dot" cx="' + x(i) + '" cy="' + y(p.accuracy) + '" r="4"><title>' +
        esc(L.formatDate(p.date, { month: 'short', day: 'numeric' }) + ': ' + p.accuracy + '%') + '</title></circle>';
      if (i % step === 0 || i === series.length - 1) {
        svg += '<text class="axis" x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' +
          esc(L.formatDate(p.date, { month: 'numeric', day: 'numeric' })) + '</text>';
      }
    });
    return svg + '</svg>';
  }

  function goalProgressCard(goal, logs) {
    const series = L.goalSeries(goal.id, logs);
    const st = L.goalStats(series, goal.targetAccuracy);
    return '<article class="card">' +
      '<div class="card-head"><div><span class="chip">' + esc(goal.area) + '</span> <strong>' + esc(goal.title) + '</strong></div>' +
      (st.metTarget ? '<span class="badge badge-good">At target</span>' : '') + '</div>' +
      '<div class="stats">' +
      '<div><span class="stat">' + (st.latest != null ? st.latest + '%' : '—') + '</span><span class="muted small">Latest</span></div>' +
      '<div><span class="stat">' + (st.average != null ? st.average + '%' : '—') + '</span><span class="muted small">Average</span></div>' +
      '<div><span class="stat">' + st.sessions + '</span><span class="muted small">Sessions</span></div>' +
      '<div><span class="stat ' + trendClass(st.trend) + '">' + TREND[st.trend] + '</span><span class="muted small">Trend</span></div>' +
      '</div>' + chart(series, goal.targetAccuracy) + '</article>';
  }

  /* ---------- views ---------- */

  function caseTag(p) {
    const label = L.caseLabel(p || {});
    if (!label) return '';
    return '<span class="case fam-' + L.conditionFamily(p.condition) + '">' + esc(label) + '</span>';
  }

  const PX_PER_MIN = 2.4;

  function viewSchedule(params) {
    const date = params.date || L.todayISO();
    const st = S.state.settings;
    const appts = visibleAppts(S.appointmentsOn(date));
    const m = maps();
    const active = appts.filter(function (a) { return a.status !== 'cancelled'; });
    const logged = active.filter(function (a) { return S.logForAppointment(a.id); });
    const sent = logged.filter(function (a) { return S.logForAppointment(a.id).reportSent; });
    const common = L.materialsForDay(appts, m.goals, m.materials, m.patients).filter(function (x) { return x.count > 1; });
    const halves = L.splitByLunch(active, st.lunchStart);
    const mode = st.scheduleView || 'timetable';

    let html = '<header class="page-head"><div><h1>' + (me().role === 'supervisor' ? 'Schedule' : 'My day') + '</h1><p class="muted">' + esc(L.formatDate(date)) + '</p></div>' +
      '<button class="btn btn-primary" data-action="new-appt" data-date="' + date + '">+ Add ' + unitWord() + '</button></header>' +
      '<div class="toolbar">' + dateNav('schedule', date) +
      '<div class="seg-toggle" role="group" aria-label="Schedule layout">' +
      '<button class="' + (mode === 'timetable' ? 'on' : '') + '" data-action="sched-view" data-view="timetable" aria-pressed="' + (mode === 'timetable') + '">Timetable</button>' +
      '<button class="' + (mode === 'list' ? 'on' : '') + '" data-action="sched-view" data-view="list" aria-pressed="' + (mode === 'list') + '">List</button></div></div>';

    html += '<div class="summary">' +
      '<div><span class="stat">' + halves.morning.length + ' <span class="stat-sep">/</span> ' + halves.afternoon.length + '</span><span class="muted small">Before / after lunch</span></div>' +
      (inVisits() ? '<div><span class="stat">' + active.filter(function (a) { return a.status === 'attended' || a.status === 'completed'; }).length + '/' + active.length + '</span><span class="muted small">Seen</span></div>' +
        '<div><span class="stat">' + logged.length + '/' + active.length + '</span><span class="muted small">Notes written</span></div>' :
      '<div><span class="stat">' + logged.length + '/' + active.length + '</span><span class="muted small">Logged</span></div>' +
      '<div><span class="stat">' + sent.length + '/' + logged.length + '</span><span class="muted small">Reports sent</span></div>' +
      '<a href="#/materials?date=' + date + '"><span class="stat">' + common.length + '</span><span class="muted small">Shared materials →</span></a>') +
      '</div>';

    if (date === L.todayISO()) html += newPatientsCard();
    html += mode === 'list' ? scheduleList(appts, m, st) : timetable(appts, m, st, date);
    return html;
  }

  function timetable(appts, m, st, date) {
    const lay = L.layoutDay(appts, st.dayStart, st.dayEnd);
    const y = function (mins) { return (mins - lay.start) * PX_PER_MIN; };
    const lunchS = L.toMinutes(st.lunchStart), lunchE = L.toMinutes(st.lunchEnd);
    let html = '<div class="tt" style="height:' + y(lay.end) + 'px">';

    // Half-hour rows double as "add a session here" targets.
    for (let t = lay.start; t < lay.end; t += 30) {
      const hhmm = L.fromMinutes(t);
      const onHour = t % 60 === 0;
      html += '<div class="tt-row' + (onHour ? ' hour' : '') + '" style="top:' + y(t) + 'px;height:' + 30 * PX_PER_MIN + 'px">' +
        (onHour ? '<span class="tt-label">' + esc(L.formatTime(hhmm).replace(':00', '')) + '</span>' : '') +
        '<button class="tt-slot" data-action="new-appt" data-date="' + date + '" data-time="' + hhmm + '" aria-label="Add ' + unitWord() + ' at ' + esc(L.formatTime(hhmm)) + '"><span>+ ' + esc(L.formatTime(hhmm)) + '</span></button></div>';
    }
    if (lunchE > lunchS && lunchE > lay.start && lunchS < lay.end) {
      const s0 = Math.max(lunchS, lay.start), e0 = Math.min(lunchE, lay.end);
      const halves = L.splitByLunch(appts.filter(function (a) { return a.status !== 'cancelled'; }), st.lunchStart);
      const n = function (k) { return units(halves[k].length); };
      html += '<div class="tt-lunch" style="top:' + y(s0) + 'px;height:' + (e0 - s0) * PX_PER_MIN + 'px">' +
        '<span class="tt-half">▲ Morning · ' + n('morning') + '</span>' +
        '<strong>Lunch ' + esc(L.formatTime(st.lunchStart)) + '–' + esc(L.formatTime(st.lunchEnd)) + '</strong>' +
        '<span class="tt-half">▼ Afternoon · ' + n('afternoon') + '</span></div>';
    }

    if (date === L.todayISO()) {
      const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
      if (mins >= lay.start && mins <= lay.end) html += '<div class="tt-now" style="top:' + y(mins) + 'px" aria-hidden="true"></div>';
    }

    html += lay.blocks.map(function (b) {
      const a = b.appt;
      const p = m.patients[a.patientId] || { name: 'Unknown patient' };
      const goals = (a.goalIds || []).map(function (id) { return m.goals[id]; }).filter(Boolean);
      const h = (b.end - b.start) * PX_PER_MIN;
      return '<a class="tt-block fam-' + L.conditionFamily(p.condition) + (a.status === 'cancelled' ? ' cancelled' : '') + (a.coverNeeded ? ' needs-cover' : '') + (h < 60 ? ' compact' : '') + '" href="#/session/' + a.id + '" ' +
        'style="top:' + (y(b.start) + 1) + 'px;height:' + (h - 2) + 'px;left:calc(var(--tt-gutter) + (100% - var(--tt-gutter)) * ' + b.lane + ' / ' + b.lanes + ');width:calc((100% - var(--tt-gutter)) / ' + b.lanes + ' - 4px)">' +
        '<div class="tt-line"><span class="tt-time">' + esc(L.formatTime(a.time)) + '–' + esc(L.formatTime(L.fromMinutes(b.end))) + '</span>' + statusBadge(a) + apptBadges(a, p) + '</div>' +
        '<div class="tt-line"><strong class="tt-name">' + esc(nm(p)) + '</strong>' + caseTag(p) + '</div>' +
        '<div class="tt-goals">' + (me().role === 'supervisor' && L.clinicianFor(a, p) ? esc(firstName(L.clinicianFor(a, p))) + ' · ' : '') + esc([a.room].concat(apptVisit(a) ? [a.reason || ''] : goals.map(function (g) { return g.title; })).filter(Boolean).join(' · ')) + '</div>' +
        '</a>';
    }).join('');
    html += '</div>';
    if (!appts.length) html += '<p class="muted small tt-hint">No ' + unitWord() + 's yet. Tap a time slot to add one.</p>';
    return html;
  }

  function scheduleList(appts, m, st) {
    if (!appts.length) return '<div class="empty"><p>No ' + unitWord() + 's scheduled for this day.</p></div>';
    const halves = L.splitByLunch(appts, st.lunchStart);
    const item = function (a) {
      const p = m.patients[a.patientId] || { name: 'Unknown patient' };
      const goals = (a.goalIds || []).map(function (id) { return m.goals[id]; }).filter(Boolean);
      const mats = L.appointmentMaterialIds(a, m.goals).map(function (id) { return m.materials[id]; }).filter(Boolean);
      return '<li><a class="appt fam-' + L.conditionFamily(p.condition) + (a.status === 'cancelled' ? ' cancelled' : '') + (a.coverNeeded ? ' needs-cover' : '') + '" href="#/session/' + a.id + '">' +
        '<div class="appt-time"><strong>' + esc(L.formatTime(a.time)) + '</strong><span class="muted small">' + esc(a.duration || 30) + ' min' + (a.room ? ' · ' + esc(a.room) : '') + '</span></div>' +
        '<div class="appt-body"><div class="appt-title"><strong>' + esc(nm(p)) + '</strong>' + caseTag(p) + statusBadge(a) + '</div>' +
        '<div class="muted small">' + esc([me().role === 'supervisor' && L.clinicianFor(a, p) ? 'With ' + userName(L.clinicianFor(a, p)) : '', p.diagnosis].filter(Boolean).join(' · ')) + ' ' + apptBadges(a, p) + '</div>' +
        (apptVisit(a) ? (a.reason ? '<div class="appt-meta"><span class="meta-label">For</span> <span>' + esc(a.reason) + '</span></div>' : '') :
        '<div class="appt-meta"><span class="meta-label">Goals</span> <span>' + goals.map(function (g) { return esc(g.title); }).join(' · ') + '</span></div>' +
        '<div class="appt-meta muted small"><span class="meta-label">Materials</span> ' + (mats.length ? mats.map(function (x) { return esc(x.name); }).join(', ') : 'No materials listed') + '</div>') +
        '</div><span class="chev" aria-hidden="true">›</span></a></li>';
    };
    let html = '<h2 class="half-head">Morning</h2>' + (halves.morning.length ? '<ol class="schedule">' + halves.morning.map(item).join('') + '</ol>' : '<p class="muted small">No morning ' + unitWord() + 's.</p>');
    html += '<div class="lunch-divider"><span>Lunch · ' + esc(L.formatTime(st.lunchStart)) + '–' + esc(L.formatTime(st.lunchEnd)) + '</span></div>';
    html += '<h2 class="half-head">Afternoon</h2>' + (halves.afternoon.length ? '<ol class="schedule">' + halves.afternoon.map(item).join('') + '</ol>' : '<p class="muted small">No afternoon ' + unitWord() + 's.</p>');
    return html;
  }

  function viewSession(apptId, params) {
    const a = S.appointment(apptId);
    if (!a) return '<div class="empty"><p>Session not found.</p><a href="#/schedule">Back to schedule</a></div>';
    const m = maps();
    const p = m.patients[a.patientId] || { name: 'Unknown' };
    if (!canSee(p)) return noAccess();
    if (apptVisit(a)) return viewVisit(a, p);
    const tab = params.tab || 'prep';
    const base = '#/session/' + a.id;
    const log = S.logForAppointment(a.id);

    let html = '<a class="back" href="#/schedule?date=' + a.date + '">‹ Schedule</a>' +
      '<header class="page-head"><div><h1>' + esc(nm(p)) + '</h1><p class="muted">' +
      esc(L.formatDate(a.date, { weekday: 'short', month: 'short', day: 'numeric' })) + ' · ' + esc(L.formatTime(a.time)) +
      ' · ' + esc(a.duration || 30) + ' min' + (a.room ? ' · ' + esc(a.room) : '') + ' ' + statusBadge(a) + '</p>' +
      '<p class="small muted">' + caseTag(p) + ' ' + esc(p.diagnosis || '') + (p.dob ? ' · Age ' + L.age(p.dob) : '') + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="#/patients/' + p.id + '">Patient file</a>' +
      (canRunSession(a, p) ? '<button class="btn btn-ghost" data-action="edit-appt" data-id="' + a.id + '">Edit session</button>' : '') + '</div></header>' +
      '<p class="small">' + apptBadges(a, p) + ' Clinician: ' + esc(userName(L.clinicianFor(a, p))) + '</p>' +
      (a.status === 'cancelled' ? '' : onlineBar(a, 'appt')) +
      sessionTools(a, p) +
      tabs(base, tab, [['prep', 'Goals & materials'], ['log', log ? 'Session log ✓' : 'Log session'], ['progress', 'Progress'], ['report', 'Report']]);

    // Sessions booked without goals (e.g. by the front desk) log against the patient's active goals.
    let goals = (a.goalIds || []).map(function (id) { return m.goals[id]; }).filter(Boolean);
    if (!goals.length) goals = S.goalsForPatient(a.patientId).filter(function (g) { return g.status === 'active'; });

    if (tab === 'prep') {
      // Another department's materials are not shared: list only the ones this person can see.
      const matIds = L.appointmentMaterialIds(a, m.goals).filter(function (id) { return m.materials[id]; });
      const packed = S.state.packed[a.date] || {};
      html += courseworkPanel(a, p);
      html += '<section><h2>Goals for this session</h2>';
      if (!goals.length) html += '<p class="muted">No goals selected. <button class="link" data-action="edit-appt" data-id="' + a.id + '">Choose goals</button></p>';
      html += goals.map(function (g) {
        const st = L.goalStats(L.goalSeries(g.id, S.logsForPatient(p.id)), g.targetAccuracy);
        return '<article class="card goal-card"><div class="card-head"><div><span class="chip">' + esc(g.area) + '</span> <strong>' + esc(g.title) + '</strong></div>' +
          '<span class="small muted">Last: ' + (st.latest != null ? st.latest + '%' : '—') + ' · Target ' + esc(g.targetAccuracy || '—') + '%</span></div>' +
          '<p>' + esc(L.smartStatement(g)) + '</p>' + smartGrid(g) + '</article>';
      }).join('');
      html += '</section><section><h2>Materials to bring</h2>';
      html += matIds.length ? '<ul class="checklist">' + matIds.map(function (id) {
        const mat = m.materials[id];
        return '<li><label><input type="checkbox" data-action="pack" data-date="' + a.date + '" data-id="' + id + '"' + (packed[id] ? ' checked' : '') + '> ' +
          '<span>' + esc(mat.name) + '</span></label><span class="muted small">' + esc(mat.location || '') + '</span></li>';
      }).join('') + '</ul>' : '<p class="muted">No materials linked to these goals.</p>';
      html += '</section><div class="actions"><a class="btn btn-primary" href="' + base + '?tab=log">Start session log →</a></div>';
    }

    if (tab === 'log') html += canRunSession(a, p) || (!log && observing(a, me().id)) ? sessionLogForm(a, goals, log) : sessionLogReadOnly(a, log);

    if (tab === 'progress') {
      const logs = S.logsForPatient(p.id);
      html += goals.length ? goals.map(function (g) { return goalProgressCard(g, logs); }).join('') : '<p class="muted">No goals for this session.</p>';
      html += '<p><a href="#/patients/' + p.id + '?tab=progress">See all of this patient\'s goals →</a></p>';
    }

    if (tab === 'report') {
      if (!log) {
        html += '<div class="empty"><p>Log the session first, then the report is generated for you.</p><a class="btn btn-primary" href="' + base + '?tab=log">Log session</a></div>';
      } else {
        html += reportPanel(log, p, m);
      }
    }
    return html;
  }

  /*
   * An audiology or doctor's visit: what was done (tests and forms, linked to the visit), the hearing aid's next step,
   * and a short visit note. No goals, trials or materials.
   */
  function visitTests(a) {
    const d = apptDeptId(a);
    return S.evaluationsFor(a.patientId).filter(function (x) { return x.deptId === d && (x.appointmentId === a.id || (!x.appointmentId && x.date === a.date)); });
  }
  const AUD_QUICK = [['aud-history', 'Case history'], ['aud-pta', 'PTA'], ['aud-speech', 'Speech audiometry'], ['aud-tymp', 'Tympanometry'], ['aud-oae', 'OAE'], ['aud-abr', 'ABR'], ['aud-assr', 'ASSR'], ['aud-paeds', 'Child tests'], ['aud-aided', 'Aided']];
  function viewVisit(a, p) {
    const d = S.dept(apptDeptId(a)), aud = d && d.discipline === 'audiology';
    const run = canRunSession(a, p) && me().deptId === (d && d.id);
    const log = S.logForAppointment(a.id);
    const done = visitTests(a);
    const evs = S.evaluationsFor(p.id).filter(function (x) { return d && x.deptId === d.id; });
    const j = L.haJourney(evs);
    const start = function (tpl, label, cls) { return '<button class="btn btn-sm ' + (cls || '') + '" data-action="visit-eval" data-appt="' + a.id + '" data-tpl="' + tpl + '">' + esc(label) + '</button>'; };
    let html = '<a class="back" href="#/schedule?date=' + a.date + '">‹ Schedule</a>' +
      '<header class="page-head"><div><h1>' + esc(nm(p)) + '</h1><p class="muted">' + esc(d ? d.name : '') + ' visit · ' +
      esc(L.formatDate(a.date, { weekday: 'short', month: 'short', day: 'numeric' })) + ' · ' + esc(L.formatTime(a.time)) +
      ' · ' + esc(a.duration || 30) + ' min' + (a.room ? ' · ' + esc(a.room) : '') + ' ' + statusBadge(a) + '</p>' +
      '<p class="small muted">' + caseTag(p) + ' ' + esc(p.diagnosis || '') + (p.dob ? ' · Age ' + L.age(p.dob) : '') + ' · ' + esc(userName(L.clinicianFor(a, p))) + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="#/patients/' + p.id + '?tab=evals">Patient file</a>' +
      (run ? '<button class="btn btn-ghost" data-action="edit-appt" data-id="' + a.id + '">Edit visit</button>' : '') + '</div></header>' +
      (apptBadges(a, p) ? '<p class="small">' + apptBadges(a, p) + '</p>' : '') +
      (a.status === 'cancelled' ? '' : onlineBar(a, 'appt')) + sessionTools(a, p);
    if (a.reason || a.notes) html += '<p class="small"><span class="meta-label">Booked for</span> ' + esc(a.reason || a.notes) + '</p>';
    html += '<section class="card"><div class="card-head"><h2>Done this visit</h2></div>' +
      (done.length ? '<ul class="list">' + done.map(function (x) {
        return '<li><a class="row" href="#/eval/' + x.id + '"><div><strong>' + esc((L.TEMPLATES[x.template] || { label: x.template }).label) + '</strong>' +
          (L.evaluationSummary(x) ? '<div class="muted small">' + esc(L.evaluationSummary(x)) + '</div>' : '') + '</div>' +
          (x.status === 'draft' ? '<span class="badge">Draft</span>' : '<span class="badge badge-good">Completed</span>') + '</a></li>';
      }).join('') + '</ul>' : '<p class="muted small">Nothing recorded yet.</p>');
    if (run) {
      const tpls = aud ? AUD_QUICK.filter(function (t) { return L.TEMPLATES[t[0]] && (t[0] !== 'aud-history' || !evs.some(function (x) { return x.template === 'aud-history'; })); })
        : L.templatesFor(d).map(function (k) { return [k, L.TEMPLATES[k].label]; });
      if (aud && !j.started) tpls.push(['ha-recommend', 'Hearing aid recommendation']);
      html += '<div class="actions wrap">' + tpls.map(function (t) { return start(t[0], '+ ' + t[1]); }).join('') + '</div>';
    }
    html += '</section>';
    if (aud) {
      if (j.started) {
        html += '<section class="card"><div class="card-head"><h2>Hearing aid</h2>' + (run && j.next ? start(j.next.template, (j.started ? 'Next: ' : 'Start: ') + j.next.label, 'btn-primary') : '') + '</div>' +
          '<p class="small">' + (j.current >= 0 ? 'Done: <strong>' + esc(j.stages[j.current].label) + '</strong>' + (j.stages[j.current].last ? ' (' + esc(fmtDay(j.stages[j.current].last.date)) + ')' : '') : 'Not started.') +
          (run ? ' · <button class="link" data-action="visit-eval" data-appt="' + a.id + '" data-tpl="ha-repair">Repair or remould</button>' : '') + '</p></section>';
      }
    }
    html += '<section class="card"><h2>Visit note</h2>' + (run ? '<form id="visit-form" data-appt="' + a.id + '">' +
      '<label>What was done and found<textarea name="notes" rows="3">' + esc(log ? log.notes || '' : '') + '</textarea></label>' +
      '<label>Advice and next visit<textarea name="advice" rows="2">' + esc(log ? log.homework || '' : '') + '</textarea></label>' +
      '<div class="actions"><button class="btn btn-primary">Save note</button></div></form>'
      : log ? '<p>' + esc(log.notes || '—') + '</p>' + (log.homework ? '<p class="small"><span class="meta-label">Advice</span> ' + esc(log.homework) + '</p>' : '') : '<p class="muted small">No note.</p>') + '</section>';
    return html;
  }

  function smartGrid(g) {
    const rows = [['S', 'Specific', g.specific], ['M', 'Measurable', g.measurable], ['A', 'Achievable', g.achievable], ['R', 'Relevant', g.relevant],
      ['T', 'Time-bound', g.timeBound ? 'By ' + L.formatDate(g.timeBound, { month: 'short', day: 'numeric', year: 'numeric' }) : '']];
    return '<dl class="smart">' + rows.map(function (r) {
      return '<div><dt title="' + r[1] + '">' + r[0] + '</dt><dd><span class="muted small">' + r[1] + '</span> ' + esc(r[2] || '—') + '</dd></div>';
    }).join('') + '</dl>';
  }

  /* Another department's session: what was logged, without the form. */
  function sessionLogReadOnly(a, log) {
    const m = maps();
    let h = '<p class="small muted">' + readOnlyTag('appointments', a) + ' ' + esc(ownerName('appointments', a)) + ' keeps this session. You can read it; only they can change it.</p>';
    if (!log) return h + '<p class="muted">Not logged yet.</p>';
    return h + journalEntry(log, m);
  }

  function sessionLogForm(a, goals, log) {
    const entries = {};
    (log ? log.entries : []).forEach(function (e) { entries[e.goalId] = e; });
    if (!goals.length) return '<p class="muted">Add goals to this session before logging.</p>';
    return '<form id="log-form" data-appt="' + a.id + '">' + goals.map(function (g) {
      const e = entries[g.id] || {};
      return '<fieldset class="card log-entry" data-goal="' + g.id + '"><legend><span class="chip">' + esc(g.area) + '</span> ' + esc(g.title) +
        ' <span class="muted small">target ' + esc(g.targetAccuracy || '—') + '%</span></legend>' +
        '<div class="grid-4">' +
        '<label>Times done (trials)<input type="number" min="0" inputmode="numeric" name="trials" value="' + esc(e.trials || '') + '"></label>' +
        '<label>Correct<input type="number" min="0" inputmode="numeric" name="correct" value="' + esc(e.correct != null ? e.correct : '') + '"></label>' +
        '<label>Accuracy %<input type="number" min="0" max="100" inputmode="numeric" name="accuracy" value="' + esc(e.accuracy != null ? e.accuracy : '') + '"></label>' +
        '<label>Cueing<select name="cueing">' + opt('', '—') + CUEING.map(function (c) { return opt(c, c, e.cueing === c); }).join('') + '</select></label>' +
        '</div>' +
        '<div class="field"><span class="label">Progress</span><div class="segmented">' + PROGRESS.map(function (k) {
          return '<label><input type="radio" name="progress-' + g.id + '" value="' + k + '"' + (e.progress === k ? ' checked' : '') + '><span>' + esc(L.PROGRESS_LABELS[k]) + '</span></label>';
        }).join('') + '</div></div>' +
        '<label>Notes for this goal<textarea name="note" rows="2" placeholder="e.g. Better with visual cue; errors on /sk/ blends">' + esc(e.note || '') + '</textarea></label>' +
        '</fieldset>';
    }).join('') +
      '<div class="card"><label>Session notes (SOAP / journal)<textarea name="notes" rows="4" placeholder="Behaviour, engagement, strategies used, plan for next session">' + esc(log ? log.notes : '') + '</textarea></label>' +
      '<label>Home practice<textarea name="homework" rows="2" placeholder="What the family can practise this week">' + esc(log ? log.homework : '') + '</textarea></label></div>' +
      '<div class="actions"><button type="submit" class="btn btn-primary">Save &amp; create report</button></div></form>';
  }

  function reportPanel(log, p, m) {
    const text = log.reportText || L.clientReport({ patient: p, log: log, goalsById: m.goals, therapist: S.state.settings.therapistName });
    const allowed = p.consent && p.consent.shareReports;
    return '<section class="card"><div class="card-head"><h2>Client report</h2>' +
      (log.reportSent ? '<span class="badge badge-good">Sent</span>' : '<span class="badge">Not sent</span>') + '</div>' +
      (allowed ? '' : '<div class="callout warn"><strong>No permission recorded to send session summaries to this family.</strong><span>Record consent in the patient\'s details before sharing.</span></div>') +
      '<p class="muted small">Edit freely; changes are saved with this session. Send it through your organisation\'s secure email or portal, not personal email or messaging apps.</p>' +
      '<textarea id="report-text" data-log="' + log.id + '" rows="16">' + esc(text) + '</textarea>' +
      '<div class="actions wrap">' +
      '<button class="btn" data-action="copy-report">Copy</button>' +
      '<button class="btn" data-action="regen-report" data-log="' + log.id + '">Regenerate from log</button>' +
      '<button class="btn btn-primary" data-action="toggle-sent" data-log="' + log.id + '">' + (log.reportSent ? 'Mark as not sent' : 'Mark as sent') + '</button>' +
      '</div></section>';
  }

  function viewPatients(params) {
    const st = S.state;
    const fAge = params.age || '', fCond = params.condition || '', fFirst = params.first || '';
    const mine = visiblePatients().filter(patientInView);
    const conds = mine.map(function (p) { return p.condition; }).filter(function (c, i, arr) { return c && arr.indexOf(c) === i; }).sort();
    const shown = mine.filter(function (p) { return (!fAge || L.ageGroup(p) === fAge) && (!fCond || p.condition === fCond) && (!fFirst || L.firstDeptOf(S.state, p) === fFirst); });
    let html = '<header class="page-head"><div><h1>Patients</h1><p class="muted">' + mine.length + ' records you can access' + (branchView() ? ' at ' + esc(branchName(branchView())) + ' <span class="small">(choose the branch in the top bar)</span>' : '') + '</p></div>' +
      (me().role !== 'student' ? '<button class="btn btn-primary" data-action="new-patient">' + (me().role === 'admin' ? '+ Register walk-in' : '+ Request a patient') + '</button>' : '') + '</header>';
    if (!mine.length) return html + '<div class="empty"><p>No patients yet.</p></div>';
    html += '<div class="filters" id="patient-filters">' +
      '<select name="age" aria-label="Adult or child">' + opt('', 'Adults & children') + opt('Child', 'Children', fAge === 'Child') + opt('Adult', 'Adults', fAge === 'Adult') + '</select>' +
      '<select name="condition" aria-label="Case type">' + opt('', 'All case types') + conds.map(function (c) { return opt(c, c, fCond === c); }).join('') + '</select>' +
      '<select name="first" aria-label="First came to">' + opt('', 'First came to: any department') + S.departments().map(function (d) { return opt(d.id, 'First came to ' + d.name, fFirst === d.id); }).join('') + '</select></div>';
    if (!shown.length) return html + '<div class="empty"><p>No patients match.</p></div>';
    html += '<ul class="list">' + shown.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (p) {
      const goals = S.goalsForPatient(p.id).filter(function (g) { return g.status === 'active'; });
      const next = st.appointments.filter(function (a) { return a.patientId === p.id && a.date >= L.todayISO() && a.status !== 'cancelled'; })
        .sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); })[0];
      return '<li><a class="row" href="#/patients/' + p.id + '"><div><strong>' + esc(nm(p)) + '</strong> ' + caseTag(p) + statusPill(p) + patientBranchTags(p) +
        '<div class="muted small">' + (me().role === 'admin' ? '' : esc(p.diagnosis || '')) + (p.dob ? ' · Age ' + L.age(p.dob) : '') + '</div></div>' +
        '<div class="right small"><div>' + goals.length + ' active goal' + (goals.length === 1 ? '' : 's') + '</div>' +
        '<div class="muted">' + (next ? 'Next: ' + esc(L.formatDate(next.date, { month: 'short', day: 'numeric' })) + ' ' + esc(L.formatTime(next.time)) : 'No upcoming ' + unitWord()) + '</div></div></a></li>';
    }).join('') + '</ul>';
    return html;
  }

  /* Does the viewer's own department keep therapy goals for this patient? (Visit-based departments normally do not.) */
  function goalsInMyDept(p) {
    const d = me().deptId;
    return S.goalsForPatient(p.id).some(function (g) { return L.recordDept(S.state, 'goals', g) === d; });
  }
  function viewPatient(id, params) {
    const p = S.patient(id);
    if (!p) return '<div class="empty"><p>Patient not found.</p><a href="#/patients">Back</a></div>';
    if (!canSee(p)) return noAccess();
    if (lastViewed !== p.id) { lastViewed = p.id; S.audit('Opened patient record', p.id); }
    const desk = me().role === 'admin';
    const deptCare = S.episodesFor(p.id).some(function (e) { return ['waiting', 'active'].indexOf(e.status) >= 0 && !isSpeechDept(S.dept(e.deptId)); }) || S.evaluationsFor(p.id).length > 0;
    const team = careTeam(p);
    const tabList = desk ? [] : arrangeTabs('patientTabs', [['team', 'Departments (' + team.length + ')'], ['previsit', 'Pre-visit history' + (intakesFor(p.id).length ? '' : '')], ['diary', 'Diary (' + S.state.diary.filter(function (d) { return d.patientId === p.id; }).length + ')'], ].concat(inVisits() && !goalsInMyDept(p) ? [] : [['goals', 'SMART goals'], ['progress', 'Progress'], ['history', 'Session journal']]).concat(deptCare ? [['evals', 'Evaluations (' + S.evaluationsFor(p.id).length + ')']] : []).concat(showsDevices(p) ? [['devices', 'Devices (' + devicesOf(p.id).length + ')']] : []).concat((me().role === 'admin' || isDirector()) && payFrameSrc() !== null ? [['billing', 'Billing']] : []).concat([['files', 'Files (' + S.state.attachments.filter(function (a) { return a.patientId === p.id; }).length + ')'], ['record', 'Details & consent']]));
    const tabKeys = tabList.map(function (t) { return t[0]; });
    const wanted = params.tab || (team.length > 1 ? 'team' : p.status === 'active' && !inVisits() ? 'goals' : deptCare ? 'evals' : 'record');
    const tab = desk ? 'record' : tabKeys.indexOf(wanted) >= 0 || params.tab ? wanted : tabKeys[0] || 'record';
    const base = '#/patients/' + p.id;
    const goals = S.goalsForPatient(p.id);
    const logs = S.logsForPatient(p.id);
    const m = maps();

    let html = '<a class="back" href="#/patients">‹ Patients</a>' +
      '<header class="page-head"><div><h1>' + esc(nm(p)) + '</h1>' +
      '<p class="muted">' + esc(p.caseCode) + ' · ' + caseTag(p) + statusPill(p) + ' ' + (desk ? '' : esc(p.diagnosis || '')) + (p.dob ? ' · Age ' + L.age(p.dob) : '') + '</p>' +
      (L.firstDeptOf(S.state, p) ? '<p class="small muted">First came to <strong>' + esc(deptName(L.firstDeptOf(S.state, p))) + '</strong>' + (p.registeredAt ? ', ' + esc(L.formatDate(String(p.registeredAt).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })) : '') + '</p>' : '') +
      '<p class="small muted">' + esc([p.guardian, p.contact].filter(Boolean).join(' · ')) + '</p>' +
      (p.status === 'active' || p.status === 'discharged' ? '<p class="small">' + countsLine(p) + '</p>' : '') + '</div>' +
      '<div class="head-actions">' + (canManage(p) ? '<button class="btn btn-ghost" data-action="edit-patient" data-id="' + p.id + '">Edit</button>' : '') +
      ((p.status === 'active' && me().role !== 'diagnostician') || myEpisode(p) || (isInCare(p) && L.isDeptHead(me())) ? '<button class="btn btn-ghost" data-action="new-appt" data-patient="' + p.id + '">+ ' + (inVisits() ? 'Visit' : 'Session') + '</button>' : '') +
      (isStudentCase(p) ? '<a class="btn btn-ghost" href="#/cases/' + p.id + '">Coursework</a>' : '') + '</div></header>' +
      departmentsStrip(p) + patientSummary(p) +
      (desk ? '' : patientTabs(base, tab, tabList));
    if (desk) return html + deskRecord(p);
    if (tab === 'record') return html + recordTab(p);
    if (tab === 'team') return html + careTeamTab(p, team, params.dept);
    if (tab === 'previsit') return html + previsitTab(p);
    if (tab === 'diary') return html + diaryTab(p, params);
    if (tab === 'billing') return html + payFrame('&patient=' + encodeURIComponent(p.id), 'Billing for ' + nm(p));
    if (tab === 'files') return html + filesTab(p);
    if (tab === 'evals') return html + (audDeptFor(p) && (S.dept(me().deptId) || {}).discipline === 'audiology' ? audiologyPanel(p) : '') + evalList(p);
    if (tab === 'devices') return html + devicesTab(p);

    if (tab === 'goals') {
      if (!isDirector()) html += '<div class="actions"><button class="btn btn-primary" data-action="new-goal" data-patient="' + p.id + '">+ Add SMART goal</button></div>';
      html += goals.length ? goals.map(function (g) { return goalCard(g, m, false); }).join('') : '<p class="muted">No goals yet.</p>';
    }
    if (tab === 'progress') {
      const active = goals.filter(function (g) { return g.status !== 'discontinued'; });
      html += active.length ? active.map(function (g) { return goalProgressCard(g, logs); }).join('') : '<p class="muted">No goals yet.</p>';
    }
    if (tab === 'history') {
      const sorted = logs.slice().sort(function (a, b) { return b.date.localeCompare(a.date); });
      html += sorted.length ? sorted.map(function (log) { return journalEntry(log, m); }).join('') : '<p class="muted">No sessions logged yet.</p>';
    }
    return html;
  }

  function journalEntry(log, m) {
    return '<article class="card"><div class="card-head"><div>' + deptChip('logs', log) + '<strong>' + esc(L.formatDate(log.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })) + '</strong></div>' +
      (log.appointmentId ? '<a class="small" href="#/session/' + log.appointmentId + '?tab=log">Open</a>' : '') + '</div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>Goal</th><th>Trials</th><th>Acc.</th><th>Cueing</th><th>Progress</th></tr></thead><tbody>' +
      (log.entries || []).map(function (e) {
        const g = m.goals[e.goalId];
        return '<tr><td>' + esc(g ? g.title : '(deleted goal)') + (e.note ? '<div class="muted small">' + esc(e.note) + '</div>' : '') + '</td><td>' + esc(e.trials != null ? e.correct + '/' + e.trials : '') + '</td><td>' +
          esc(e.accuracy != null ? e.accuracy + '%' : '') + '</td><td>' + esc(e.cueing || '') + '</td><td>' + esc(L.PROGRESS_LABELS[e.progress] || '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (log.notes ? '<p class="small"><strong>Notes:</strong> ' + esc(log.notes) + '</p>' : '') +
      (log.homework ? '<p class="small"><strong>Home practice:</strong> ' + esc(log.homework) + '</p>' : '') + '</article>';
  }

  /*
   * The departments involved with a patient: open or past episodes, plus any department whose records they have
   * (e.g. Diagnostics assessments from before departments). Each entry: { dept, episode }.
   */
  function careTeam(p) {
    const out = [], seen = {};
    const add = function (deptId, ep) { if (!deptId || seen[deptId]) return; const d = S.dept(deptId); if (!d) return; seen[deptId] = true; out.push({ dept: d, episode: ep || null }); };
    S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined'; })
      .sort(function (a, b) { return (a.status === 'discharged') - (b.status === 'discharged') || String(b.openedAt).localeCompare(String(a.openedAt)); })
      .forEach(function (e) { add(e.deptId, e); });
    const st = S.state;
    st.evaluations.forEach(function (x) { if (x.patientId === p.id) add(x.deptId); });
    st.assessments.forEach(function (x) { if (x.patientId === p.id) add(L.recordDept(st, 'assessments', x)); });
    st.goals.forEach(function (x) { if (x.patientId === p.id) add(L.recordDept(st, 'goals', x)); });
    st.devices.forEach(function (x) { if (x.patientId === p.id) add(L.recordDept(st, 'devices', x)); });
    // Your own department first, then the others.
    const mine = me().deptId;
    return out.filter(function (t) { return t.dept.id === mine; }).concat(out.filter(function (t) { return t.dept.id !== mine; }));
  }

  /* One card per department: its reports, its plan and what it is doing next. Read only unless it is your department. */
  function careTeamTab(p, team, selDept) {
    const st = S.state, u = me(), today = L.todayISO(), m = maps();
    const fmt = function (d) { return L.formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' }); };
    let html = '';
    if (!team.length) return html + '<p class="muted">Not with any department yet.</p>';
    const sel = selDept === 'all' ? 'all' : (team.find(function (t) { return t.dept.id === selDept; }) || team[0]).dept.id;
    html += pocketChips(p, team, sel);
    return html + team.filter(function (t) { return sel === 'all' || t.dept.id === sel; }).map(function (t) {
      const d = t.dept, e = t.episode, mine = u.deptId === d.id;
      const own = function (c) { return function (r) { return r.patientId === p.id && L.recordDept(st, c, r) === d.id; }; };
      // Other departments see finished work; drafts stay with their authors' department.
      const evals = st.evaluations.filter(own('evaluations')).filter(function (x) { return mine || x.status === 'completed'; }).sort(function (a, b) { return b.date.localeCompare(a.date); });
      const assess = st.assessments.filter(own('assessments')).filter(function (x) { return mine || x.status === 'completed'; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      const goals = st.goals.filter(own('goals')).filter(function (g) { return g.status === 'active'; });
      const next = st.appointments.filter(own('appointments')).filter(function (a) { return !a.busy && a.date >= today && a.status === 'scheduled'; })
        .sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); }).slice(0, 3);
      const logs = st.logs.filter(own('logs')).sort(function (a, b) { return b.date.localeCompare(a.date); });
      const devs = st.devices.filter(own('devices')).filter(function (x) { return x.status === 'active'; });
      // The plan in the latest report: whichever plan field the form has.
      const latest = evals.find(function (x) { return x.status === 'completed'; });
      const planOf = function (x) { const dd = x.data || {}; return dd.plan || dd.strategies || dd.recommendations || dd.impression || ''; };
      const plan = latest ? planOf(latest) : assess[0] && assess[0].status === 'completed' ? assess[0].recommendations || '' : '';
      const reportRow = function (href, label, date, by, summary, draft) {
        return '<li><a class="row" href="' + href + '"><div><strong>' + esc(label) + '</strong><div class="muted small">' + esc(fmt(date)) + (by ? ' · ' + esc(userName(by)) : '') + (summary ? ' · ' + esc(summary) : '') + '</div></div>' +
          (draft ? '<span class="badge">Draft</span>' : '<span class="badge badge-good">Completed</span>') + '</a></li>';
      };
      const reports = evals.filter(function (x) { return !(d.discipline === 'audiology' && sel !== 'all' && (L.TEMPLATES[x.template] || {}).journey); }).map(function (x) { return reportRow('#/eval/' + x.id, (L.TEMPLATES[x.template] || { label: x.template }).label, x.date, x.assessorId, L.evaluationSummary(x), x.status === 'draft'); })
        .concat(assess.map(function (x) { return reportRow('#/assessment/' + x.id, 'Speech & language assessment', x.date, x.assessorId, x.diagnosis || '', x.status === 'draft'); }));
      const audPanel = d.discipline === 'audiology' && sel !== 'all';
      // The audiology panel lists its own tests: here only what it does not show.
      const listed = audPanel ? reports.filter(function (r, i) { return i >= evals.length || !/^aud-/.test(evals[i].template); }) : reports;
      return '<article class="card care-card' + (mine ? ' mine' : '') + '"><div class="card-head"><div>' + (deptLabel(d) && deptLabel(d) !== d.name ? '<p class="eyebrow">' + esc(deptLabel(d)) + '</p>' : '') + '<h2>' + esc(d.name) + '</h2>' +
        '<p class="small muted">' + (e ? epBadge(e) + ' ' : '') + (e && e.assignedTo ? esc(title(S.user(e.assignedTo) || {})) + ': ' + esc(userName(e.assignedTo)) : d.discipline === 'slp' && p.assignedTo ? 'Clinician: ' + esc(userName(p.assignedTo)) : '') + '</p></div>' +
        (mine ? '<span class="badge badge-info">Your department</span>' : '<span class="badge badge-muted" title="Only ' + esc(d.name) + ' can change these records">Read only</span>') + '</div>' +
        pocketArrival(p, d, e) +
        (d.discipline === 'audiology' && sel !== 'all' ? '</article>' + audiologyPanel(p) + '<article class="card care-card">' : '') +
        (audPanel ? (listed.length ? '<h3 class="small-head">Other reports</h3><ul class="list">' + listed.join('') + '</ul>' : '') : '<h3 class="small-head">Reports</h3>' + (listed.length ? '<ul class="list">' + listed.join('') + '</ul>' : '<p class="muted small">None yet.</p>')) +
        '<h3 class="small-head">Treatment plan</h3>' +
        (plan ? '<p class="small pre"><span class="muted">Plan:</span> ' + esc(plan) + '</p>' : '') +
        (goals.length ? '<ul class="small care-goals">' + goals.map(function (g) {
          const s2 = L.goalStats(L.goalSeries(g.id, st.logs), g.targetAccuracy);
          return '<li><span class="chip">' + esc(g.area) + '</span> ' + esc(g.title) + (g.timeBound ? ' <span class="muted">· by ' + esc(fmt(g.timeBound)) + '</span>' : '') + (s2.latest != null ? ' <span class="muted">· last ' + s2.latest + '%</span>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="muted small">No active goals.</p>') +
        (devs.length ? '<p class="small"><span class="muted">Devices:</span> ' + devs.map(function (x) { return esc(deviceTitle(x) + (x.side ? ' (' + x.side + ')' : '')); }).join(', ') + ' · <a href="#/patients/' + p.id + '?tab=devices">Details</a></p>' : '') +
        '<p class="small"><span class="muted">Next ' + (L.countsVisits(d) ? 'visits' : 'sessions') + ':</span> ' + (next.length ? next.map(function (a) { return '<a href="#/session/' + a.id + '">' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.formatTime(a.time)) + '</a>'; }).join(' · ') : 'none booked') + '</p>' +
        (logs[0] ? '<p class="small"><span class="muted">Last session logged ' + esc(fmt(logs[0].date)) + ':</span> ' + esc(logs[0].notes || ((logs[0].entries || []).map(function (x) { const g = m.goals[x.goalId]; return g ? g.title + (x.accuracy != null ? ' ' + x.accuracy + '%' : '') : ''; }).filter(Boolean).join('; ')) || '—') + '</p>' : '') +
        '</article>';
    }).join('');
  }

  function goalCard(g, m, showPatient) {
    const p = m.patients[g.patientId];
    const mats = (g.materialIds || []).map(function (id) { return m.materials[id]; }).filter(Boolean);
    const statusCls = g.status === 'met' ? 'badge-good' : g.status === 'active' ? 'badge-info' : 'badge-muted';
    return '<article class="card goal-card"><div class="card-head"><div>' +
      (showPatient && p ? '<a class="small" href="#/patients/' + p.id + '">' + esc(nm(p)) + '</a><br>' : '') +
      deptChip('goals', g) + '<span class="chip">' + esc(g.area) + '</span> <strong>' + esc(g.title) + '</strong></div>' +
      '<div class="head-actions"><span class="badge ' + statusCls + '">' + esc(g.status) + '</span>' +
      (canEditRec('goals', g) ? '<button class="btn btn-ghost btn-sm" data-action="edit-goal" data-id="' + g.id + '">Edit</button>' : readOnlyTag('goals', g)) + '</div></div>' +
      '<p>' + esc(L.smartStatement(g)) + '</p>' + smartGrid(g) +
      '<p class="small"><span class="muted">Materials:</span> ' + (mats.length ? mats.map(function (x) { return esc(x.name); }).join(', ') : '—') + '</p></article>';
  }

  function viewGoals(params) {
    const st = S.state, m = maps();
    const f = { patient: params.patient || '', area: params.area || '', status: 'status' in params ? params.status : 'active' };
    const seeable = S.byId(visiblePatients());
    const list = st.goals.filter(function (g) {
      return seeable[g.patientId] && (!f.patient || g.patientId === f.patient) && (!f.area || g.area === f.area) && (!f.status || g.status === f.status);
    });
    let html = '<header class="page-head"><div><h1>Goals</h1></div>' +
      '<button class="btn btn-primary" data-action="new-goal">+ Add goal</button></header>' +
      '<div class="filters" id="goal-filters">' +
      '<select name="patient" aria-label="Patient">' + opt('', 'All patients') + visiblePatients().filter(isInCare).map(function (p) { return opt(p.id, nm(p), f.patient === p.id); }).join('') + '</select>' +
      '<select name="area" aria-label="Area">' + opt('', 'All areas') + AREAS.map(function (a) { return opt(a, a, f.area === a); }).join('') + '</select>' +
      '<select name="status" aria-label="Status">' + opt('', 'Any status', !f.status) + ['active', 'met', 'paused', 'discontinued'].map(function (s) { return opt(s, s[0].toUpperCase() + s.slice(1), f.status === s); }).join('') + '</select>' +
      '</div>';
    html += list.length ? list.map(function (g) { return goalCard(g, m, true); }).join('') : '<div class="empty"><p>No goals match.</p></div>';
    return html;
  }

  function viewMaterials(params) {
    const tab = params.tab || 'day';
    const date = params.date || L.todayISO();
    const m = maps();
    let html = '<header class="page-head"><div><h1>Materials</h1><p class="muted">' +
      (tab === 'day' ? esc(L.formatDate(date)) : 'Your materials library') + '</p></div>' +
      (tab === 'library' ? '<button class="btn btn-primary" data-action="new-material">+ Add material</button>' : '<button class="btn" data-action="copy-picklist" data-date="' + date + '">Copy pick list</button>') +
      '</header>' +
      '<nav class="tabs"><a class="tab' + (tab === 'day' ? ' active' : '') + '" href="#/materials?tab=day&date=' + date + '">For the day</a>' +
      '<a class="tab' + (tab === 'library' ? ' active' : '') + '" href="#/materials?tab=library">Library</a></nav>';

    if (tab === 'library') {
      const used = {};
      S.state.goals.forEach(function (g) { if (!canSee(S.patient(g.patientId))) return; (g.materialIds || []).forEach(function (id) { (used[id] = used[id] || []).push(g); }); });
      const mats = myMaterials().sort(function (a, b) { return (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name); });
      if (!mats.length) return html + '<div class="empty"><p>No materials yet.</p></div>';
      return html + '<ul class="list">' + mats.map(function (x) {
        const goals = used[x.id] || [];
        return '<li><div class="row"><div><strong>' + esc(x.name) + '</strong><div class="muted small">' + esc([x.category, x.location].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="small">' + (goals.length ? 'Used for: ' + goals.map(function (g) { return esc(nm(m.patients[g.patientId]) + ' – ' + g.title); }).join('; ') : '<span class="muted">Not linked to any goal</span>') + '</div></div>' +
          '<button class="btn btn-ghost btn-sm" data-action="edit-material" data-id="' + x.id + '">Edit</button></div></li>';
      }).join('') + '</ul>';
    }

    const appts = visibleAppts(S.appointmentsOn(date)).filter(function (a) { return a.status !== 'cancelled'; });
    const all = L.materialsForDay(appts, m.goals, m.materials, m.patients);
    const packed = S.state.packed[date] || {};
    const common = all.filter(function (x) { return x.count > 1; });
    const packedCount = all.filter(function (x) { return packed[x.material.id]; }).length;
    html += dateNav('materials', date);

    if (!appts.length) return html + '<div class="empty"><p>No sessions on this day.</p></div>';

    html += '<p class="muted small">' + packedCount + ' of ' + all.length + ' items ready. Ticks are shared across this day\'s views.</p>';
    const item = function (x, showWho) {
      return '<li><label><input type="checkbox" data-action="pack" data-date="' + date + '" data-id="' + x.material.id + '"' + (packed[x.material.id] ? ' checked' : '') + '> ' +
        '<span>' + esc(x.material.name) + '</span></label>' +
        '<span class="muted small">' + (showWho ? esc(x.sessions.map(function (s) { return nm(s.patient); }).join(', ')) + (x.material.location ? ' · ' : '') : '') + esc(x.material.location || '') + '</span></li>';
    };
    html += '<section><h2>Common materials <span class="muted small">needed in 2+ sessions</span></h2>' +
      (common.length ? '<ul class="checklist">' + common.map(function (x) { return item(x, true); }).join('') + '</ul>' : '<p class="muted">No materials are shared between sessions today.</p>') + '</section>';
    html += '<section><h2>All materials for the day</h2><ul class="checklist">' + all.map(function (x) { return item(x, true); }).join('') + '</ul></section>';
    html += '<section><h2>By session</h2>' + appts.map(function (a) {
      const p = m.patients[a.patientId] || {};
      const ids = L.appointmentMaterialIds(a, m.goals).filter(function (id) { return m.materials[id]; });
      return '<article class="card"><div class="card-head"><strong>' + esc(L.formatTime(a.time)) + ' · ' + esc(nm(p)) + '</strong><a class="small" href="#/session/' + a.id + '">Open</a></div>' +
        (ids.length ? '<ul class="checklist">' + ids.map(function (id) {
          const x = m.materials[id];
          return '<li><label><input type="checkbox" data-action="pack" data-date="' + date + '" data-id="' + id + '"' + (packed[id] ? ' checked' : '') + '> <span>' + esc(x.name) + '</span></label><span class="muted small">' + esc(x.location || '') + '</span></li>';
        }).join('') + '</ul>' : '<p class="muted small">No materials.</p>') + '</article>';
    }).join('') + '</section>';
    return html;
  }

  function viewReports(params) {
    if (params.tab === 'reminders') return viewReminders(params);
    const date = params.date || L.todayISO();
    const m = maps();
    const appts = visibleAppts(S.appointmentsOn(date)).filter(function (a) { return a.status !== 'cancelled'; });
    let html = '<header class="page-head"><div><h1>Reports &amp; reminders</h1><p class="muted">' + esc(L.formatDate(date)) + '</p></div></header>' +
      reportTabs('reports', date) + dateNav('reports', date);
    if (!appts.length) return html + '<div class="empty"><p>No sessions on this day.</p></div>';
    html += '<ul class="list">' + appts.map(function (a) {
      const p = m.patients[a.patientId] || {};
      const log = S.logForAppointment(a.id);
      let action;
      if (!log) action = '<a class="btn btn-sm" href="#/session/' + a.id + '?tab=log">Log session</a>';
      else action = '<button class="btn btn-sm" data-action="copy-log-report" data-log="' + log.id + '">Copy</button>' +
        '<a class="btn btn-sm ' + (log.reportSent ? '' : 'btn-primary') + '" href="#/session/' + a.id + '?tab=report">' + (log.reportSent ? 'View' : 'Review & send') + '</a>';
      return '<li><div class="row"><div><strong>' + esc(L.formatTime(a.time)) + ' · ' + esc(nm(p)) + '</strong> ' + statusBadge(a) +
        '<div class="muted small">' + esc([p.guardian, p.contact].filter(Boolean).join(' · ')) + '</div></div><div class="head-actions">' + action + '</div></div></li>';
    }).join('') + '</ul>';
    return html;
  }

  /* ---------- forms in a modal ---------- */

  function openModal(title, body, onSubmit, onDelete) {
    modal.innerHTML = '<form method="dialog" class="modal-form"><header><h2>' + esc(title) + '</h2>' +
      '<button type="button" class="btn btn-ghost" data-close aria-label="Close">✕</button></header>' +
      '<div class="modal-body">' + body + '</div><footer>' +
      (onDelete ? '<button type="button" class="btn btn-danger" data-delete>Delete</button>' : '<span></span>') +
      '<div><button type="button" class="btn" data-close>Cancel</button> <button type="submit" class="btn btn-primary">Save</button></div></footer></form>';
    const form = modal.querySelector('form');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      form.dataset.intent = ev.submitter && ev.submitter.value || '';
      if (!form.reportValidity()) return;
      if (onSubmit(new FormData(form), form) !== false) { modal.close(); render(); }
    });
    modal.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { modal.close(); }); });
    if (onDelete) modal.querySelector('[data-delete]').addEventListener('click', function () {
      ask('Delete this? This cannot be undone.').then(function (ok) { if (ok) { modal.close(); onDelete(); render(); } });
    });
    modal.showModal();
    const first = modal.querySelector('.modal-body input, .modal-body select, .modal-body textarea');
    if (first) first.focus();
    return form;
  }

  function patientForm(id, opts) {
    const p = id ? S.patient(id) : Object.assign({}, (opts && opts.prefill) || {});
    const blocked = !id && patientsAllowed();
    if (blocked) { toast(blocked); go('#/privacy'); return; }
    const who = me(), desk = who.role === 'admin', home = S.dept(who.deptId);
    // Front desk (and intake from the Intake page): no clinical fields; choose the department the patient goes to.
    const completing = !!(opts && opts.complete);
    const intake = !id && (desk || !!(opts && opts.intake));
    const direct = !id && !intake && !!home && !isSpeechDept(home);
    openModal(completing ? 'Register ' + (p.name || 'patient') + ' for ' + deptName((S.state.episodes.find(function (e) { return e.id === opts.complete; }) || {}).deptId) : id ? 'Edit patient' : intake ? 'Register walk-in' : 'New patient',
      '<label>Full name<input name="name" required value="' + esc(nm(p)) + '"></label>' +
      '<div class="grid-3"><label>Adult or child<select name="ageGroup">' + opt('Child', 'Child', (p.ageGroup || 'Child') === 'Child') + opt('Adult', 'Adult', p.ageGroup === 'Adult') + '</select></label>' +
      '<label class="span-2">Case type<input name="condition" list="conditions" placeholder="e.g. DLD, CLP, Stroke – aphasia" value="' + esc(p.condition) + '"></label></div>' +
      '<datalist id="conditions">' + L.CONDITIONS.Child.concat(L.CONDITIONS.Adult).filter(function (c, i, a) { return a.indexOf(c) === i; }).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      '<div class="grid-2"><label>Date of birth<input type="date" name="dob" value="' + esc(p.dob) + '"></label>' +
      (desk ? '<span></span>' : '<label>Diagnosis details<input name="diagnosis" placeholder="e.g. Left MCA stroke, anomia" value="' + esc(p.diagnosis) + '"></label>') + '</div>' +
      '<div class="grid-2"><label>Parent / guardian / carer<input name="guardian" placeholder="Blank = address adult directly" value="' + esc(p.guardian) + '"></label>' +
      '<label>Email or phone<input name="contact" value="' + esc(p.contact) + '"></label></div>' +
      (multiBranch() ? '<label>Usual branch<select name="homeBranchId">' + opt('', 'Not set') + S.branches().map(function (b) { return opt(b.id, b.name, b.id === (p.homeBranchId || (!id ? branchView() || who.branchId : ''))); }).join('') + '</select></label>' : '') +
      (desk ? '' : '<label>Alerts for every department<input name="alerts" placeholder="e.g. Seizures; needs a Tamil interpreter; allergic to latex" value="' + esc(p.alerts) + '"></label>') +
      (desk ? '' : '<label>Notes<textarea name="notes" rows="2">' + esc(p.notes) + '</textarea></label>') +
      (intake ? '<fieldset class="intake-route"><legend>Send to department</legend><div class="grid-2"><label>Department<select name="intakeDept" required>' + opt('', 'Choose…') +
        S.departments().map(function (d) { return opt(d.id, d.name + ' – ' + deptLabel(d), opts && opts.dept === d.id); }).join('') + '</select></label>' +
        '<label>Priority<select name="intakePriority">' + PRIORITY.map(function (x) { return opt(x, x); }).join('') + '</select></label></div>' +
        '<label>Reason for visit<input name="intakeReason" placeholder="e.g. Hearing test after failed school screening" required value="' + esc(opts && opts.reason ? String(opts.reason).slice(0, 200) : '') + '"></label></fieldset>' : '') +
      (direct ? '<p class="small">The patient is registered with <strong>' + esc(home.name) + '</strong>' + (who.role === 'supervisor' ? ', ready to allot.' : ' and allotted to you.') + '</p>' : '') +
      '<p class="small muted">' + (id ? 'Consent is recorded on its own page, with the notice, the person\u2019s answers and their signature: <strong>Details &amp; consent → Record consent</strong>.' : 'Next, you record consent with the notice, their answers and their signature.') + '</p>' +
      reminderFields(p),
      function (fd) {
        const u = me();
        const fresh = !id;
        const fields = {
          name: fd.get('name').trim(), dob: fd.get('dob'), ageGroup: fd.get('ageGroup'), condition: fd.get('condition').trim(),
          guardian: fd.get('guardian').trim(), contact: fd.get('contact').trim(), consent: p.consent || {}, reminders: readReminderFields(fd, p)
        };
        if (!desk) { fields.diagnosis = fd.get('diagnosis').trim(); fields.notes = fd.get('notes'); fields.alerts = fd.get('alerts').trim(); }
        if (fd.has('homeBranchId')) fields.homeBranchId = fd.get('homeBranchId');
        let start = {};
        if (fresh) {
          // The department the patient first comes to: the one the front desk sends them to, else the person's own
          // (speech: diagnostics for the waiting list, speech therapy when a therapist takes them on).
          const speechStatus = u.role === 'therapist' ? 'active' : 'waiting';
          const first = intake ? fd.get('intakeDept') : direct ? home.id
            : home && isSpeechDept(home) ? home.id : L.deptByDiscipline(S.state, speechStatus === 'waiting' ? 'slp-dx' : 'slp') || L.deptByDiscipline(S.state, 'slp');
          start = intake || direct ? { caseCode: S.nextCaseCode(first), firstDeptId: first, status: 'registered', assignedTo: '', registeredAt: new Date().toISOString(), registeredBy: u.id }
            : { caseCode: S.nextCaseCode(first), firstDeptId: first, status: u.role === 'therapist' ? 'active' : 'waiting', assignedTo: u.role === 'therapist' ? u.id : '', registeredAt: new Date().toISOString(), allottedAt: u.role === 'therapist' ? L.todayISO() : '' };
        }
        if (completing && !p.caseCode) {
          const ep = S.state.episodes.find(function (e) { return e.id === opts.complete; }) || {};
          start = { caseCode: S.nextCaseCode(ep.deptId), firstDeptId: p.firstDeptId || ep.deptId };
        }
        const saved = S.upsert('patients', Object.assign({}, p, fields, start));
        if (fresh && opts && opts.onSaved) opts.onSaved(saved);
        if (completing) {
          const r = S.pathway('registerAtDesk', opts.complete);
          if (r.error) { toast(r.error); return; }
          S.audit('Registered patient', saved.id, 'for ' + deptName(r.episode.deptId));
          go('#/consent/' + saved.id + '?next=' + encodeURIComponent('#/intake'));
          return;
        }
        if (fresh && (intake || direct)) {
          S.audit('Registered patient', saved.id);
          const r = intake ? S.pathway('admitToDept', { patientId: saved.id, deptId: fd.get('intakeDept'), source: 'intake', priority: fd.get('intakePriority'), reason: fd.get('intakeReason').trim() })
            : S.pathway('admitToDept', { patientId: saved.id, deptId: home.id, source: 'direct' });
          if (r.error) toast(r.error);
          else if (direct && who.role !== 'supervisor') S.pathway('allotEpisode', r.episode.id, who);
          go('#/consent/' + saved.id + '?next=' + encodeURIComponent(desk ? '#/intake' : '#/patients/' + saved.id + '?tab=record'));
          return;
        }
        if (fresh) {
          S.mirrorSpeech(saved);
          S.audit('Registered patient', saved.id);
          let next = '#/patients/' + saved.id + '?tab=record';
          if (saved.status === 'waiting') next = '#/assessment/' + S.upsert('assessments', { patientId: saved.id, assessorId: u.role === 'diagnostician' ? u.id : '', date: L.todayISO(), status: 'draft' }).id;
          go('#/consent/' + saved.id + '?next=' + encodeURIComponent(next));
        } else S.audit('Edited patient details', saved.id);
      },
      id && L.isOrgLead(me()) && L.runsAdmin(me()) ? function () { const r = S.erasePatient(id, 'Erasure request'); toast('Erased · receipt ' + r.id); go('#/patients'); } : null);
  }

  /* Speech areas, or the areas of the person's own discipline; the organisation lead gets them all. */
  function goalAreas(current) {
    const d = S.dept(me().deptId);
    let list = d && !isSpeechDept(d) ? (L.DISCIPLINE_AREAS[d.discipline] || AREAS) : AREAS;
    if (L.isOrgLead(me())) Object.keys(L.DISCIPLINE_AREAS).forEach(function (k) { list = list.concat(L.DISCIPLINE_AREAS[k]); });
    list = list.filter(function (a, i, arr) { return arr.indexOf(a) === i; });
    if (current && list.indexOf(current) < 0) list = [current].concat(list);
    return list;
  }

  function goalForm(id, patientId) {
    const g = id ? S.goal(id) : { patientId: patientId || '', status: 'active', targetAccuracy: 80, materialIds: [], area: goalAreas()[0] };
    const st = S.state;
    openModal(id ? 'Edit SMART goal' : 'New SMART goal',
      '<div class="grid-2"><label>Patient<select name="patientId" required>' + opt('', 'Choose…') +
      visiblePatients().filter(function (p) { return isInCare(p) || p.id === g.patientId; }).map(function (p) { return opt(p.id, nm(p), g.patientId === p.id); }).join('') + '</select></label>' +
      '<label>Area<select name="area">' + goalAreas(g.area).map(function (a) { return opt(a, a, g.area === a); }).join('') + '</select></label></div>' +
      '<label>Short title<input name="title" required placeholder="e.g. /s/ in initial position" value="' + esc(g.title) + '"></label>' +
      '<label><b>S</b>pecific – who will do what<textarea name="specific" rows="2" required placeholder="Ava will produce /s/ in the initial position of words">' + esc(g.specific) + '</textarea></label>' +
      '<label><b>M</b>easurable – criterion<input name="measurable" placeholder="with 80% accuracy across 3 consecutive sessions" value="' + esc(g.measurable) + '"></label>' +
      '<label><b>A</b>chievable – current baseline<input name="achievable" placeholder="Currently 50% with visual cues" value="' + esc(g.achievable) + '"></label>' +
      '<label><b>R</b>elevant – why it matters<input name="relevant" placeholder="Improves intelligibility in class" value="' + esc(g.relevant) + '"></label>' +
      '<div class="grid-3"><label><b>T</b>ime-bound – target date<input type="date" name="timeBound" value="' + esc(g.timeBound) + '"></label>' +
      '<label>Target accuracy %<input type="number" min="0" max="100" name="targetAccuracy" value="' + esc(g.targetAccuracy) + '"></label>' +
      '<label>Status<select name="status">' + ['active', 'met', 'paused', 'discontinued'].map(function (s) { return opt(s, s, g.status === s); }).join('') + '</select></label></div>' +
      '<fieldset class="pick"><legend>Materials needed</legend>' + (myMaterials().length ? myMaterials().map(function (x) {
        return '<label class="check"><input type="checkbox" name="materialIds" value="' + x.id + '"' + ((g.materialIds || []).indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + esc(x.name) + '</label>';
      }).join('') : '<p class="muted small">Add materials in the Materials → Library tab.</p>') +
      '<label class="inline-new">Add a new material<input name="newMaterial" placeholder="e.g. Minimal pair cards"></label></fieldset>',
      function (fd) {
        const materialIds = fd.getAll('materialIds');
        const newMat = (fd.get('newMaterial') || '').trim();
        if (newMat) materialIds.push(S.upsert('materials', { name: newMat, category: '', location: '' }).id);
        const isNew = !g.id;
        const saved = S.upsert('goals', Object.assign({}, g, {
          deptId: g.deptId || me().deptId || L.goalDept(S.state, g), patientId: fd.get('patientId'), area: fd.get('area'), title: fd.get('title').trim(),
          specific: fd.get('specific').trim(), measurable: fd.get('measurable').trim(), achievable: fd.get('achievable').trim(),
          relevant: fd.get('relevant').trim(), timeBound: fd.get('timeBound'),
          targetAccuracy: fd.get('targetAccuracy') === '' ? '' : Number(fd.get('targetAccuracy')),
          status: fd.get('status'), materialIds: materialIds, createdAt: g.createdAt || L.todayISO()
        }));
        // New active goals join the patient's upcoming sessions automatically.
        if (isNew && saved.status === 'active') {
          S.state.appointments.forEach(function (a) {
            if (a.patientId === saved.patientId && a.date >= L.todayISO() && a.status === 'scheduled' && !S.logForAppointment(a.id) && L.apptDept(S.state, a) === saved.deptId) a.goalIds.push(saved.id);
          });
          S.save();
        }
      },
      id ? function () { S.remove('goals', id); } : null);
  }

  function materialForm(id) {
    const x = id ? S.state.materials.find(function (m) { return m.id === id; }) : {};
    openModal(id ? 'Edit material' : 'New material',
      '<label>Name<input name="name" required value="' + esc(x.name) + '"></label>' +
      '<div class="grid-2"><label>Category<input name="category" list="mat-cats" placeholder="Cards, Toys, Books…" value="' + esc(x.category) + '"></label>' +
      '<label>Where it is kept<input name="location" placeholder="Shelf A, bin 2" value="' + esc(x.location) + '"></label></div>' +
      '<datalist id="mat-cats">' + ['Cards', 'Books', 'Toys', 'Games', 'Reinforcers', 'Tools', 'AAC', 'Worksheets', 'Food / oral motor', 'Test equipment', 'Batteries & spares', 'Splints & aids', 'Sensory kit'].map(function (c) { return '<option value="' + c + '">'; }).join('') + '</datalist>' +
      (L.isOrgLead(me()) ? '<label>Department<select name="deptId">' + S.departments().map(function (d) { return opt(d.id, d.name, d.id === (x.deptId || '')); }).join('') + '</select></label>'
        : '<p class="small muted">Kept by ' + esc(deptName(me().deptId)) + '.</p>'),
      function (fd) {
        S.upsert('materials', Object.assign({}, x, { name: fd.get('name').trim(), category: fd.get('category').trim(), location: fd.get('location').trim(),
          deptId: L.isOrgLead(me()) ? fd.get('deptId') : x.deptId || me().deptId || '' }));
      },
      id ? function () { S.remove('materials', id); } : null);
  }

  /* ---------- online sessions: Zoom, Google Meet, Microsoft Teams, and calendar export ---------- */

  function meetingFields(v) {
    const app = v.meetingApp || '';
    return '<fieldset class="pick meeting-fields"><legend>Online (video call)</legend>' +
      '<div class="grid-2"><label>Held on<select name="meetingApp">' + opt('', 'In person', !app) +
      Object.keys(L.MEETING_APPS).map(function (k) { return opt(k, L.MEETING_APPS[k].label, app === k); }).join('') + '</select></label>' +
      '<label>Join link<input type="url" name="meetingUrl" value="' + esc(v.meetingUrl || '') + '" placeholder="Paste the meeting link"' + (app ? '' : ' disabled') + '></label></div>' +
      '<p class="small muted meeting-new"' + (app ? '' : ' hidden') + '><a class="link" target="_blank" rel="noopener noreferrer" href="' + esc(app ? L.MEETING_APPS[app].newUrl : '#') + '">Create a meeting in ' + esc(app ? L.MEETING_APPS[app].label : '') + ' ↗</a>, then copy its join link here. ' +
      'Use the case code, not the patient’s name, as the meeting title.</p></fieldset>';
  }

  function wireMeetingFields(form) {
    const sel = form.querySelector('[name=meetingApp]'), url = form.querySelector('[name=meetingUrl]'), hint = form.querySelector('.meeting-new');
    sel.addEventListener('change', function () {
      const app = L.MEETING_APPS[sel.value];
      url.disabled = !app; hint.hidden = !app;
      if (app) { const a = hint.querySelector('a'); a.href = app.newUrl; a.textContent = 'Create a meeting in ' + app.label + ' ↗'; url.focus(); }
    });
  }

  /* { meetingApp, meetingUrl } from the form, or null (after telling the person) when the link doesn't belong to the chosen app. */
  function readMeeting(fd) {
    const app = fd.get('meetingApp') || '', text = (fd.get('meetingUrl') || '').trim();
    if (!app) return { meetingApp: '', meetingUrl: '' };
    if (!text) return { meetingApp: app, meetingUrl: '' };
    const link = L.meetingLink(text, app);
    if (!link) { toast('That isn’t a ' + L.MEETING_APPS[app].label + ' link. Copy the join link (https://…) from ' + L.MEETING_APPS[app].label + '.'); return null; }
    return { meetingApp: app, meetingUrl: link.url };
  }

  function meetingBadge(r) {
    return r.meetingApp && L.MEETING_APPS[r.meetingApp] ? '<span class="badge badge-info">Online · ' + esc(L.MEETING_APPS[r.meetingApp].label) + '</span>' : '';
  }

  /* Calendar entries carry the case code and time only: no names or health details, as they leave TJS. */
  function apptCalItem(a) {
    const p = S.patient(a.patientId);
    return { uid: a.id, date: a.date, time: a.time, duration: a.duration, title: (apptVisit(a) ? 'Visit' : 'Session') + (p && p.caseCode ? ' · ' + p.caseCode : ''),
      location: a.room || '', url: a.meetingUrl || '', description: 'With ' + userName(L.clinicianFor(a, p)) };
  }
  function eventCalItem(e) {
    return { uid: e.id, date: e.date, time: e.time, duration: e.duration, title: e.title, url: e.meetingUrl || '', description: e.note || '' };
  }

  function downloadIcs(items, name) {
    const blob = new Blob([L.icsCalendar(items)], { type: 'text/calendar' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
  }

  /* Join button and "add to calendar" for one session or meeting. kind: 'appt' or 'event'. */
  function onlineBar(rec, kind) {
    const item = kind === 'event' ? eventCalItem(rec) : apptCalItem(rec);
    const links = L.calendarLinks(item);
    const app = L.MEETING_APPS[rec.meetingApp];
    return '<div class="actions wrap online-bar">' +
      (app && rec.meetingUrl ? '<a class="btn btn-primary" target="_blank" rel="noopener noreferrer" href="' + esc(rec.meetingUrl) + '">Join on ' + esc(app.label) + ' ↗</a>'
        : app ? '<span class="small muted">Online on ' + esc(app.label) + ': no join link yet.</span>' : '') +
      '<button type="button" class="btn btn-sm" data-action="ics" data-kind="' + kind + '" data-id="' + rec.id + '">Add to calendar (.ics)</button>' +
      '<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener noreferrer" href="' + esc(links.google) + '">Google Calendar ↗</a>' +
      '<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener noreferrer" href="' + esc(links.outlook) + '">Outlook / Teams ↗</a></div>';
  }

  /* Everything on my own calendar from today: sessions I run, cover or observe, and meetings I'm invited to. */
  function myCalendarItems(weeks) {
    const today = L.todayISO(), until = L.addDays(today, 7 * weeks), uid = me().id, pm = S.byId(S.state.patients);
    const appts = S.state.appointments.filter(function (a) {
      return !a.busy && a.status !== 'cancelled' && a.date >= today && a.date < until &&
        (Sync.clinicianOf(a, pm) === uid || (a.observers || []).some(function (o) { return o.userId === uid && o.status === 'accepted'; }));
    }).map(apptCalItem);
    const events = S.state.events.filter(function (e) { return !e.busy && e.date >= today && e.date < until && (e.attendees || []).indexOf(uid) >= 0; }).map(eventCalItem);
    return appts.concat(events);
  }

  /*
   * Who a session belongs to. Speech sessions follow the patient's speech clinician (p.assignedTo); a department
   * session records its clinician and department, so a patient seen by audiology and OT has two separate calendars.
   */
  function sessionOwner(p, a) {
    if (!p) return {};
    if (a && a.clinicianId) return { clinicianId: a.clinicianId, deptId: a.deptId || '' };
    const u = me();
    const mineEp = myEpisode(p);
    if (mineEp) return { clinicianId: u.id, deptId: mineEp.deptId };
    if (p.status === 'active') return {};
    const ep = S.episodesFor(p.id).find(function (e) { return e.status === 'active' && e.assignedTo && !isSpeechDept(S.dept(e.deptId)) && (headOf(e.deptId)); }) ||
      S.episodesFor(p.id).find(function (e) { return e.status === 'active' && e.assignedTo && !isSpeechDept(S.dept(e.deptId)); });
    return ep ? { clinicianId: ep.assignedTo, deptId: ep.deptId } : {};
  }

  function apptForm(id, defaults) {
    const st = S.state;
    const a = id ? S.appointment(id) : Object.assign({ date: L.todayISO(), time: '09:00', duration: 30, room: '', goalIds: [], extraMaterialIds: [], status: 'scheduled', patientId: '' }, defaults || {});
    const goalChecks = function (pid, selected) {
      const goals = S.goalsForPatient(pid).filter(function (g) { return g.status === 'active' || selected.indexOf(g.id) >= 0; });
      if (!pid) return '<p class="muted small">Choose a patient first.</p>';
      if (!goals.length) return '<p class="muted small">This patient has no active goals yet.</p>';
      return goals.map(function (g) {
        return '<label class="check"><input type="checkbox" name="goalIds" value="' + g.id + '"' + (selected.indexOf(g.id) >= 0 ? ' checked' : '') + '> ' + esc(g.title) + '</label>';
      }).join('');
    };
    const visit = id ? apptVisit(a) : inVisits();
    const word = visit ? 'visit' : 'session';
    const form = openModal((id ? 'Edit ' : 'New ') + word,
      '<label>Patient<select name="patientId" required>' + opt('', 'Choose…') + visiblePatients().filter(function (p) { return isInCare(p) || p.id === a.patientId; }).map(function (p) { const c = L.caseLabel(p); return opt(p.id, nm(p) + (c ? ' (' + c + ')' : ''), a.patientId === p.id); }).join('') + '</select></label>' +
      '<div class="grid-3"><label>Date<input type="date" name="date" required value="' + esc(a.date) + '"' + (id ? ' readonly title="Use Reschedule to move it"' : '') + '></label>' +
      '<label>Time<input type="time" name="time" required value="' + esc(a.time) + '"' + (id ? ' readonly title="Use Reschedule to move it"' : '') + '></label>' +
      (id ? '<p class="small muted span-3">To move this ' + word + ', use Reschedule on its page so the reason is recorded.</p>' : '') +
      '<label>Minutes<input type="number" min="5" step="5" name="duration" value="' + esc(a.duration) + '"></label></div>' +
      '<div class="grid-2"><label>Room / location<input name="room" value="' + esc(a.room) + '"></label>' +
      '<label>Status<select name="status">' + [['scheduled', 'Scheduled'], ['attended', 'Attended'], ['missed', 'Did not attend'], ['cancelled', 'Cancelled']].map(function (s) { return opt(s[0], s[1], a.status === s[0] || (s[0] === 'attended' && a.status === 'completed')); }).join('') + '</select></label></div>' +
      meetingFields(a) +
      (visit ? '<label>Visit for<input name="reason" list="visit-reasons" value="' + esc(a.reason || '') + '" placeholder="Hearing test, fitting, follow-up…"></label>' +
        '<datalist id="visit-reasons">' + ['Hearing test', 'Speech audiometry', 'Tympanometry', 'Hearing aid trial', 'Hearing aid fitting', 'Fitting follow-up', 'Repair', 'Review', 'Consultation'].map(function (x) { return '<option value="' + x + '">'; }).join('') + '</datalist>' :
      '<fieldset class="pick"><legend>Goals to target</legend><div id="goal-checks">' + goalChecks(a.patientId, id ? a.goalIds : S.goalsForPatient(a.patientId).filter(function (g) { return g.status === 'active'; }).map(function (g) { return g.id; })) + '</div></fieldset>' +
      '<fieldset class="pick"><legend>Extra materials (beyond the goals\' own)</legend>' + myMaterials().map(function (x) {
        return '<label class="check"><input type="checkbox" name="extraMaterialIds" value="' + x.id + '"' + ((a.extraMaterialIds || []).indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + esc(x.name) + '</label>';
      }).join('') + '</fieldset>') +
      (id ? '' : '<label>Repeat weekly for<select name="repeat">' + [1, 2, 4, 6, 8, 12].map(function (n) { return opt(n, n === 1 ? 'Just this once' : n + ' weeks'); }).join('') + '</select></label>'),
      function (fd) {
        const online = readMeeting(fd);
        if (!online) return false;
        const ap = S.patient(fd.get('patientId'));
        const base = Object.assign({
          patientId: fd.get('patientId'), time: fd.get('time'), duration: Number(fd.get('duration')) || 30,
          room: fd.get('room').trim(), status: fd.get('status'), goalIds: fd.getAll('goalIds'), extraMaterialIds: fd.getAll('extraMaterialIds')
        }, visit ? { reason: String(fd.get('reason') || '').trim() } : {}, online, sessionOwner(ap, a));
        if (id) { S.upsert('appointments', Object.assign({}, a, base, { date: fd.get('date') })); return; }
        const n = Number(fd.get('repeat')) || 1;
        for (let i = 0; i < n; i++) S.upsert('appointments', Object.assign({ notes: '' }, base, { id: null, date: L.addDays(fd.get('date'), 7 * i) }));
        toast(n > 1 ? n + ' ' + word + 's added' : (visit ? 'Visit' : 'Session') + ' added');
      },
      id ? function () {
        S.remove('appointments', id);
        go('#/schedule?date=' + a.date);
      } : null);
    wireMeetingFields(form);
    if (!visit) form.querySelector('[name=patientId]').addEventListener('change', function (ev) {
      const pid = ev.target.value;
      form.querySelector('#goal-checks').innerHTML = goalChecks(pid, S.goalsForPatient(pid).filter(function (g) { return g.status === 'active'; }).map(function (g) { return g.id; }));
    });
  }

  /* ---------- people, access and privacy helpers ---------- */

  const NAV_ROLES = {
    home: ['supervisor', 'therapist', 'student', 'diagnostician', 'admin', 'hr', 'manager'],
    attendance: ['supervisor', 'therapist', 'student', 'diagnostician', 'admin', 'hr', 'manager'],
    hr: ['supervisor', 'hr', 'manager'],
    approvals: ['supervisor', 'manager'],
    requests: ['admin', 'supervisor'],
    overview: ['supervisor'],
    registers: ['supervisor', 'therapist', 'student', 'diagnostician'],
    figures: ['supervisor'],
    intake: ['admin', 'supervisor'],
    appointments: ['admin', 'supervisor'],
    billing: ['admin', 'supervisor', 'manager'],
    people: ['supervisor', 'manager'],
    dept: ['supervisor', 'therapist', 'student', 'diagnostician'],
    schedule: ['supervisor', 'therapist', 'student', 'diagnostician', 'admin'],
    team: ['supervisor', 'therapist', 'student', 'diagnostician'],
    diagnostics: ['supervisor', 'diagnostician'],
    cases: ['supervisor', 'therapist', 'student'],
    patients: ['supervisor', 'therapist', 'student', 'diagnostician', 'admin'],
    goals: ['supervisor', 'therapist', 'student', 'diagnostician'],
    materials: ['supervisor', 'therapist', 'student', 'diagnostician'],
    reports: ['supervisor', 'therapist', 'student', 'diagnostician'],
    privacy: ['supervisor', 'therapist', 'student', 'diagnostician', 'admin', 'hr', 'manager'],
    inbox: ['supervisor', 'therapist', 'student', 'diagnostician', 'admin', 'hr', 'manager'],
    leave: ['supervisor', 'therapist', 'student', 'diagnostician', 'hr', 'manager']
  };
  const SEVERITY = ['Mild', 'Mild–moderate', 'Moderate', 'Moderate–severe', 'Severe', 'Profound'];
  const PRIORITY = ['Routine', 'Soon', 'Urgent'];

  function navAllowed(key, u) {
    if (!NAV_ROLES[key]) return false;
    // Extra jobs open their pages: registering (Front desk), HR, approving as deputy; a practising director's clinical pages.
    const extra = (key === 'intake' && L.registersPatients(u)) || (key === 'hr' && L.seesHr(u)) || (key === 'approvals' && L.canApprove(u, S.state.settings, 'staff')) ||
      (L.practises(u) && ['schedule', 'goals', 'materials', 'reports'].indexOf(key) >= 0);
    if (L.businessOnly(u) && ['patients', 'intake', 'requests', 'dept', 'schedule', 'goals', 'materials', 'reports', 'cases', 'diagnostics', 'team', 'registers', 'appointments'].indexOf(key) >= 0) return false;
    if (extra) return L.modulesOff(S.state.settings, 'nav').indexOf(key) < 0;
    if (NAV_ROLES[key].indexOf(u.role) < 0) return false;
    // Features the clinic has switched off (Settings → Modules) are off for everyone.
    if (L.modulesOff(S.state.settings, 'nav').indexOf(key) >= 0) return false;
    if (key === 'hr') return L.seesHr(u);
    if (key === 'dept') return seesDeptView(u) || u.role === 'student' || !!u.deptId;
    if (key === 'overview' || key === 'figures' || key === 'requests') return L.isOrgLead(u) || (key === 'requests' && u.role === 'admin');
    if (key === 'people') return L.isOrgLead(u) || L.runsAdmin(u) || L.isDeptHead(u);
    if (key === 'approvals') return L.isOrgLead(u) || L.runsAdmin(u) || L.canApprove(u, S.state.settings, 'staff');
    if (key === 'billing') return payConnected() && !!L.payRole(u);
    // Clinicians outside the speech departments work from their department page, not the speech queues.
    if (['diagnostics', 'cases'].indexOf(key) >= 0 && u.role !== 'student' && !L.isOrgLead(u) && u.deptId && !isSpeechDept(S.dept(u.deptId))) return false;
    return true;
  }
  function me() { return S.currentUser() || { id: '', role: 'supervisor', name: '' }; }
  function canSee(p) { return L.canSeePatient(me(), p, grants(), S.state.episodes, S.state.settings.recordSharing); }
  /* Shared care record: may I change this record, or is it another department's (read only)? */
  function canEditRec(c, rec) { return L.canEditRecord(me(), S.state, c, rec); }
  function ownerName(c, rec) { const d = S.dept(L.recordDept(S.state, c, rec)); return d ? d.name : ''; }
  function readOnlyTag(c, rec) { return canEditRec(c, rec) ? '' : '<span class="badge badge-muted ro-tag" title="Only ' + esc(ownerName(c, rec) || 'its department') + ' can change this">Read only</span>'; }
  function deptChip(c, rec) { const n = ownerName(c, rec); return n ? '<span class="chip dept-own">' + esc(n) + '</span> ' : ''; }
  function canManage(p) {
    const u = me();
    return L.isDeptHead(u) || u.role === 'admin' || (u.role === 'therapist' && p.assignedTo === u.id) || (u.role === 'diagnostician' && p.status === 'waiting') ||
      S.episodesFor(p.id).some(function (e) { return e.assignedTo === u.id && e.status === 'active'; });
  }
  function nm(p) {
    if (!p) return 'Unknown';
    return S.state.settings.hideNames ? p.caseCode + ' · ' + L.initials(p.name) : p.name;
  }
  function title(u) { return L.jobTitle(u, S.state.departments); }
  function deptName(id) { const d = S.dept(id); return d ? d.name : '—'; }
  function pseud(p) { return p ? p.caseCode + ' (' + L.initials(p.name) + ')' : '—'; }
  function userName(id) { const u = S.user(id); return u ? u.name : '—'; }
  function firstName(id) { return userName(id).replace(/^Dr\.\s*/, '').split(' ')[0]; }
  function visiblePatients() { return S.state.patients.filter(canSee); }
  /* This department's materials (the director sees every department's). */
  function myMaterials() { return S.state.materials.filter(function (m) { return L.canSeeMaterial(me(), m); }); }
  /* Sessions this person may see, in the branch chosen in the top bar. */
  function visibleAppts(list) { return branchView() ? visibleApptsAll(list).filter(apptInView) : visibleApptsAll(list); }
  function visibleApptsAll(list) {
    const u = me(), pm = S.byId(S.state.patients);
    if (L.isOrgLead(u) || u.role === 'admin') return list;
    if (u.role === 'supervisor') return list.filter(function (a) { return !a.busy && (apptDeptId(a) === u.deptId || observing(a, u.id) || a.coverBy === u.id); });
    return list.filter(function (a) {
      const p = pm[a.patientId];
      return p && (L.clinicianFor(a, p) === u.id || p.assignedTo === u.id || observing(a, u.id));
    });
  }
  function noAccess() {
    return '<div class="empty"><p><strong>You don\'t have access to this.</strong></p><p class="small">Records are shown on a need-to-know basis for your role (' + esc(title(me())) + ').</p></div>';
  }
  /* The student holding a case: speech (p.assignedTo) or an active episode in any other department. */
  function caseStudent(p) {
    const sp = S.user(p.assignedTo);
    if (sp && sp.role === 'student') return { user: sp, deptId: sp.deptId || 'dep_slt' };
    const e = S.episodesFor(p.id).find(function (x) { const u = S.user(x.assignedTo); return x.status === 'active' && u && u.role === 'student'; });
    return e ? { user: S.user(e.assignedTo), deptId: e.deptId, episode: e } : null;
  }
  function isStudentCase(p) { return !!caseStudent(p); }
  /* A coursework document's discipline: its department, else its author's. */
  function docDiscipline(d) { return (S.dept(d.deptId) || S.dept((S.user(d.authorId) || {}).deptId) || {}).discipline || 'slp'; }
  function docName(d) { return L.docLabel(d.type, docDiscipline(d)); }
  function docChip(d) {
    return '<a class="doc-chip st-' + d.status + '" href="#/doc/' + d.id + '">' + esc(L.DOC_STATUS[d.status]) + '</a>';
  }
  function tick(v) { return v ? '<span class="yes">✓</span>' : '<span class="no">✗</span>'; }
  // A caution (true, but worth knowing) and a neutral note (does not apply here).
  function caution() { return '<span class="caution" aria-label="Caution">⚠</span>'; }
  function neutral() { return '<span class="neutral" aria-label="Not needed here">–</span>'; }
  function fmtStamp(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  /* ---------- role bar ---------- */

  function quickLinks(u) {
    const st = S.state;
    if (u.role === 'hr') {
      const alerts = staffAlerts(), bad = alerts.filter(function (a) { return a.level === 'bad'; }).length;
      const away = st.leave.filter(function (l) { return !l.busy && ['approved', 'covered'].indexOf(l.status) >= 0 && l.from <= L.todayISO() && l.to >= L.todayISO(); }).length;
      return [
        { label: 'Staff alerts', n: alerts.length, href: '#/hr?tab=alerts', alert: bad > 0 },
        { label: 'On leave today', n: away, href: '#/hr?tab=leave' },
        { label: 'Leave waiting for approval', n: st.leave.filter(function (l) { return !l.busy && l.status === 'requested'; }).length, href: '#/hr?tab=leave' }
      ];
    }
    const pending = st.referrals.filter(function (r) { return r.status === 'pending' && !r.toDeptId; }).length;
    const since = L.addDays(L.todayISO(), -14);
    if (u.role === 'admin') {
      return [
        { label: 'Referred, not yet accepted', n: st.episodes.filter(function (e) { return e.status === 'referred'; }).length, href: '#/intake' },
        { label: 'Waiting to be allotted', n: st.episodes.filter(function (e) { return e.status === 'waiting'; }).length, href: '#/intake' }
      ];
    }
    if (L.isDeptHead(u) && !isSpeechDept(S.dept(u.deptId))) {
      const inc = st.referrals.filter(function (r) { return r.toDeptId === u.deptId && r.status === 'pending'; }).length;
      const wait = st.episodes.filter(function (e) { return e.deptId === u.deptId && e.status === 'waiting'; }).length;
      return [
        { label: 'Referrals in', n: inc, href: '#/dept?tab=in', alert: inc > 0 },
        { label: 'To allot', n: wait, href: '#/dept?tab=allot', alert: wait > 0 },
        { label: 'Needs cover', n: st.appointments.filter(function (a) { return a.coverNeeded && a.date >= L.todayISO(); }).length, href: '#/leave' }
      ];
    }
    if (L.isOrgLead(u)) {
      const regs = st.registers.filter(function (r) { return r.scope === 'dept' && r.status === 'submitted'; }).length;
      const lv = st.leave.filter(function (l) { return l.status === 'requested' && L.handlesLeaveOf(st, u, l.userId); }).length;
      const reqs = st.referrals.filter(function (r) { return r.toDeptId && r.status === 'pending'; }).length;
      return [
        { label: 'Registers to acknowledge', n: regs, href: '#/figures', alert: regs > 0 },
        { label: 'Supervisors\u2019 leave', n: lv, href: '#/leave', alert: lv > 0 },
        { label: 'Requests waiting in departments', n: reqs, href: '#/overview' }
      ];
    }
    if (u.role === 'supervisor') {
      const deptIn = st.referrals.filter(function (r) { return r.toDeptId && r.status === 'pending' && headOf(r.toDeptId); }).length;
      const cover = st.appointments.filter(function (a) { return a.coverNeeded && a.date >= L.todayISO(); }).length;
      const moved = st.appointments.reduce(function (n, a) { return n + (a.reschedules || []).filter(function (r) { return r.at.slice(0, 10) >= since; }).length; }, 0);
      return [
        { label: 'To allot', n: pending, href: '#/cases?tab=allot', alert: pending > 0 },
        { label: 'Department referrals', n: deptIn, href: '#/dept?tab=in', alert: deptIn > 0 },
        { label: 'Reminders to send', n: remindersToSend(L.addDays(L.todayISO(), 1)), href: '#/reports?tab=reminders' },
        { label: 'To review', n: st.documents.filter(function (d) { return d.status === 'submitted'; }).length, href: '#/cases?tab=review' },
        { label: 'Needs cover', n: cover, href: '#/leave', alert: cover > 0 },
        { label: 'Rescheduled', n: moved, href: '#/cases?tab=reschedules' }
      ];
    }
    if (u.role === 'therapist') {
      const invites = st.appointments.filter(function (a) { return (a.observers || []).some(function (o) { return o.userId === u.id && o.status === 'invited'; }); }).length;
      return [
        { label: 'My cases', n: st.patients.filter(function (p) { return (p.assignedTo === u.id && p.status === 'active') || S.episodesFor(p.id).some(function (e) { return e.assignedTo === u.id && e.status === 'active' && e.deptId !== 'dep_slt'; }); }).length, href: isSpeechDept(S.dept(u.deptId)) || !u.deptId ? '#/cases' : '#/dept' },
        { label: 'Covering', n: st.appointments.filter(function (a) { return a.coverBy === u.id && a.date >= L.todayISO(); }).length, href: '#/schedule' },
        { label: 'Reminders to send', n: remindersToSend(L.addDays(L.todayISO(), 1)), href: '#/reports?tab=reminders' },
        { label: 'Invitations', n: invites, href: '#/inbox', alert: invites > 0 }
      ];
    }
    if (u.role === 'student') {
      const mine = st.patients.filter(function (p) { return p.assignedTo === u.id; });
      const returned = st.documents.filter(function (d) { return d.authorId === u.id && d.status === 'returned'; }).length;
      return [
        { label: 'Allotted cases', n: mine.length, href: '#/cases' },
        { label: 'Changes requested', n: returned, href: '#/cases', alert: returned > 0 }
      ];
    }
    return [
      { label: 'Waiting list', n: st.patients.filter(function (p) { return p.status === 'waiting'; }).length, href: '#/diagnostics' },
      { label: 'Letters to send', n: lettersDue().length, href: '#/diagnostics?tab=letters', alert: lettersDue().length > 0 },
      { label: 'Referred', n: st.referrals.filter(function (r) { return r.fromId === u.id && r.status === 'pending'; }).length, href: '#/diagnostics?tab=done' }
    ];
  }

  function rolebar() {
    const u = me(), st = S.state;
    const toFile = unfiled().length;
    return '<div class="rb-left"><span class="rb-dept">' + esc(u.deptId ? deptName(u.deptId) : u.role === 'supervisor' ? 'Organisation' : (L.ROLES[u.role] || {}).dept || '') + (multiBranch() && u.branchId ? ' · ' + esc(branchName(u.branchId)) : '') + '</span>' +
      quickLinks(u).concat(toFile ? [{ label: 'Files to file', n: toFile, href: '#/files-to-file', alert: true }] : []).map(function (l) {
        return '<a class="rb-link' + (l.alert ? ' alert' : '') + '" href="' + l.href + '">' + esc(l.label) + ' <span class="rb-count">' + l.n + '</span></a>';
      }).join('') + '</div>' +
      '<div class="rb-right">' + branchSwitcher() + (S.isServer() ? syncPill() : '') +
      '<button class="rb-btn" data-action="toggle-names" aria-pressed="' + !!st.settings.hideNames + '">' + (st.settings.hideNames ? 'Show names' : 'Hide names') + '</button>' +
      meMenu() + '</div>';
  }

  const SYNC_LABEL = { synced: ['Live', 'Connected to the clinic server. Changes are shared as you make them.'], saving: ['Saving…', 'Sending your change to the clinic server.'],
    offline: ['Offline', 'Can\u2019t reach the clinic server. Keep this tab open: your changes are sent when it is back.'], connecting: ['Connecting…', ''] };
  function syncPill() {
    const k = S.syncStatus(), l = SYNC_LABEL[k] || SYNC_LABEL.connecting;
    return '<span class="sync-pill" id="sync-pill" data-state="' + esc(k) + '" title="' + esc(l[1]) + '" role="status"><span class="dot" aria-hidden="true"></span>' + esc(l[0]) + '</span>';
  }

  function serverScreen(kind) {
    if (kind === 'connecting') return '<div class="lock"><div class="card lock-card"><h1>Connecting to the clinic server…</h1></div></div>';
    return '<div class="lock"><div class="card lock-card"><h1>Can\u2019t reach the clinic server</h1>' +
      '<p class="muted">TJS keeps your clinic\u2019s records on one computer. This device can\u2019t reach it right now.</p>' +
      '<ul class="small plain"><li>Check that the clinic computer is switched on and the server is running.</li><li>Away from the clinic, connect to the clinic VPN (for example Tailscale) first.</li></ul>' +
      '<div class="actions"><button class="btn btn-primary" data-action="reconnect">Try again</button></div></div></div>';
  }

  function lockScreen() {
    return '<div class="lock"><form id="unlock-form" class="card lock-card">' +
      '<h1>TJS is locked</h1><p class="muted">Patient data on this device is encrypted. Enter the passphrase to continue.</p>' +
      '<label>Passphrase<input type="password" name="pass" id="unlock-pass" autocomplete="current-password" required></label>' +
      '<p class="form-error" id="unlock-error" hidden></p>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Unlock</button></div>' +
      '<p class="muted small">If the passphrase is lost, the data cannot be recovered. Restore from a backup instead.</p></form></div>';
  }

  /* ---------- diagnostics department ---------- */

  function viewDiagnostics(params, bare) {
    const tab = params.tab || 'waiting';
    const st = S.state;
    const waiting = st.patients.filter(function (p) { return p.status === 'waiting'; });
    const done = st.assessments.filter(function (a) { return a.status === 'completed' && (me().role === 'supervisor' || a.assessorId === me().id); }).sort(function (a, b) { return b.date.localeCompare(a.date); });
    let html = bare ? '' : '<header class="page-head"><div><h1>Diagnostics</h1></div>' +
      '<button class="btn btn-primary" data-action="new-patient">+ Register patient</button></header>' +
      tabs('#/diagnostics', tab, [['waiting', 'Waiting list (' + waiting.length + ')'], ['done', 'Assessed (' + done.length + ')'], ['letters', 'Letters to send (' + lettersDue().length + ')']]) + (tab === 'waiting' ? newPatientsCard() : '');
    if (tab === 'letters') return html + viewLettersDue();

    if (tab === 'waiting') {
      if (!waiting.length) return html + '<div class="empty"><p>No one is waiting for assessment.</p></div>';
      return html + '<ul class="list">' + waiting.map(function (p) {
        const a = S.state.assessments.find(function (x) { return x.patientId === p.id && x.status === 'draft'; });
        return '<li><div class="row"><div><strong>' + esc(nm(p)) + '</strong> ' + caseTag(p) +
          '<div class="muted small">' + esc(p.caseCode) + (a && a.source ? ' · Referred by ' + esc(a.source) : '') + (a && a.reason ? ' – ' + esc(a.reason) : '') + '</div></div>' +
          (isDirector() ? '' : a ? '<a class="btn btn-sm btn-primary" href="#/assessment/' + a.id + '">Continue assessment</a>'
            : '<button class="btn btn-sm btn-primary" data-action="start-assessment" data-patient="' + p.id + '">Start assessment</button>') + '</div></li>';
      }).join('') + '</ul>';
    }
    if (!done.length) return html + '<div class="empty"><p>No completed assessments yet.</p></div>';
    return html + '<ul class="list">' + done.map(function (a) {
      const p = S.patient(a.patientId);
      if (!p) return '';
      const r = S.state.referrals.find(function (x) { return x.assessmentId === a.id; });
      const status = !r ? '<span class="badge badge-muted">Not referred</span>'
        : r.status === 'pending' ? '<span class="badge badge-warn">Awaiting allotment</span>'
          : '<span class="badge badge-good">Allotted to ' + esc(firstName(r.allottedTo)) + '</span>';
      return '<li><a class="row" href="#/assessment/' + a.id + '"><div><strong>' + esc(nm(p)) + '</strong> ' + caseTag(p) +
        '<div class="muted small">' + esc(L.formatDate(a.date, { day: 'numeric', month: 'short' })) + ' · ' + esc(a.diagnosis || '') + (a.severity ? ' · ' + esc(a.severity) : '') + '</div></div>' + status + '</a></li>';
    }).join('') + '</ul>';
  }

  function viewAssessment(id) {
    const a = S.assessment(id);
    const p = a && S.patient(a.patientId);
    if (!a || !p) return '<div class="empty"><p>Assessment not found.</p></div>';
    const u = me();
    if (!(u.role === 'supervisor' || u.role === 'diagnostician' || canSee(p))) return noAccess();
    const editable = a.status === 'draft' && (u.role === 'diagnostician' || u.role === 'supervisor') && canEditRec('assessments', a);
    const r = S.state.referrals.find(function (x) { return x.assessmentId === a.id; });
    let html = '<a class="back" href="#/diagnostics' + (a.status === 'draft' ? '' : '?tab=done') + '">‹ Diagnostics</a>' +
      '<header class="page-head"><div><h1>Assessment · ' + esc(nm(p)) + '</h1><p class="muted">' + esc(p.caseCode) + ' · ' + caseTag(p) +
      (p.dob ? ' · Age ' + L.age(p.dob) : '') + ' · ' + (a.status === 'draft' ? '<span class="badge">Draft</span>' : '<span class="badge badge-good">Completed</span>') + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="#/patients/' + p.id + '?tab=record">Details & consent</a></div></header>';

    const F = [['source', 'Referred by (who or where)', 1], ['reason', 'Reason for referral', 2], ['history', 'Case history', 3], ['tests', 'Tests & tools used', 2],
      ['findings', 'Findings', 4], ['diagnosis', 'Diagnosis', 1], ['recommendations', 'Recommendations', 3], ['frequency', 'Recommended frequency', 1]];

    if (!editable) {
      html += '<section class="card"><dl class="kv">' +
        '<div><dt>Date</dt><dd>' + esc(L.formatDate(a.date)) + '</dd></div><div><dt>Assessed by</dt><dd>' + esc(userName(a.assessorId)) + '</dd></div>' +
        F.map(function (f) { return '<div><dt>' + esc(f[1]) + '</dt><dd class="pre">' + esc(a[f[0]] || '—') + '</dd></div>'; }).join('') +
        '<div><dt>Severity</dt><dd>' + esc(a.severity || '—') + '</dd></div></dl></section>';
      if (r) html += '<section class="card"><h2>Referral to therapy</h2><p>' + esc(r.priority) + ' priority · sent ' + esc(L.formatDate(r.at, { day: 'numeric', month: 'short' })) + ' · ' +
        (r.status === 'pending' ? 'awaiting allotment' : 'allotted to ' + esc(userName(r.allottedTo))) + '</p>' + (r.notes ? '<p class="muted">' + esc(r.notes) + '</p>' : '') + '</section>';
      html += '<section class="card"><h2>Emails after the assessment</h2><p>' + letterChips(a) + '</p>' +
        (a.referrerName || a.referrerEmail ? '<p class="small muted">Referrer: ' + esc([a.referrerName, a.referrerEmail].filter(Boolean).join(' · ')) + '</p>' : '') +
        '<div class="actions wrap"><button class="btn btn-primary" data-action="letter-new" data-assessment="' + a.id + '" data-kind="family-report">Email the report to the family</button>' +
        '<button class="btn" data-action="letter-new" data-assessment="' + a.id + '" data-kind="referrer-thanks">Thank the referrer</button>' +
        '<button class="btn btn-ghost" data-action="letter-new" data-assessment="' + a.id + '" data-kind="other">Other email</button></div></section>';
      return html;
    }

    const field = function (f) {
      return f[2] > 1 ? '<label>' + esc(f[1]) + '<textarea name="' + f[0] + '" rows="' + f[2] + '">' + esc(a[f[0]] || '') + '</textarea></label>'
        : '<label>' + esc(f[1]) + '<input name="' + f[0] + '" value="' + esc(a[f[0]] || '') + '"></label>';
    };
    html += '<form id="assessment-form" data-id="' + a.id + '" class="card">' +
      '<div class="grid-3"><label>Date<input type="date" name="date" value="' + esc(a.date) + '" required></label>' + field(F[0]) +
      '<label>Adult or child<select name="ageGroup">' + opt('Child', 'Child', p.ageGroup !== 'Adult') + opt('Adult', 'Adult', p.ageGroup === 'Adult') + '</select></label></div>' +
      '<div class="grid-2"><label>Referrer\u2019s name<input name="referrerName" value="' + esc(a.referrerName || '') + '" placeholder="e.g. Dr. Kumar, class teacher"></label>' +
      '<label>Referrer\u2019s email<input name="referrerEmail" type="email" value="' + esc(a.referrerEmail || '') + '" placeholder="for the thank-you email"></label></div>' +
      F.slice(1, 5).map(field).join('') +
      '<div class="grid-3"><label>Case type<input name="condition" list="conditions-dx" value="' + esc(p.condition) + '"></label>' + field(F[5]) +
      '<label>Severity<select name="severity">' + opt('', '—') + SEVERITY.map(function (s) { return opt(s, s, a.severity === s); }).join('') + '</select></label></div>' +
      '<datalist id="conditions-dx">' + L.CONDITIONS.Child.concat(L.CONDITIONS.Adult).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      field(F[6]) + field(F[7]) +
      '<fieldset class="refer"><legend>Refer to therapy department</legend>' +
      '<div class="grid-2"><label>Priority<select name="priority">' + PRIORITY.map(function (x) { return opt(x, x); }).join('') + '</select></label>' +
      '<label>Note for the therapy team<input name="refNotes" placeholder="e.g. aspiration risk, family preferences"></label></div>' +
      '<p class="small muted">Consent for therapy: ' + tick(p.consent && p.consent.therapy) + ' · Student clinicians: ' + tick(p.consent && p.consent.students) +
      ' <a class="link" href="#/consent/' + p.id + '?next=' + encodeURIComponent('#/assessment/' + a.id) + '">Record consent</a></p></fieldset>' +
      '<div class="actions wrap end"><button class="btn" name="intent" value="draft">Save draft</button>' +
      '<button class="btn" name="intent" value="close">Complete – no therapy needed</button>' +
      '<button class="btn btn-primary" name="intent" value="refer">Complete &amp; refer to therapy</button></div></form>';
    return html;
  }

  function submitAssessment(form, intent) {
    const a = S.assessment(form.dataset.id), p = S.patient(a.patientId);
    const v = function (n) { const el = form.querySelector('[name=' + n + ']'); return el ? el.value.trim() : ''; };
    ['date', 'source', 'referrerName', 'referrerEmail', 'reason', 'history', 'tests', 'findings', 'diagnosis', 'severity', 'recommendations', 'frequency'].forEach(function (k) { a[k] = v(k); });
    p.ageGroup = v('ageGroup'); p.condition = v('condition');
    if (intent === 'draft') { S.save(); toast('Draft saved'); return; }
    if (intent === 'refer' && !(p.consent && p.consent.therapy)) { toast('Record consent for therapy before referring.'); S.save(); return; }
    a.status = 'completed';
    p.assessedBy = a.assessorId;
    if (intent === 'refer') {
      S.upsert('referrals', { patientId: p.id, assessmentId: a.id, fromId: me().id, at: L.todayISO(), priority: v('priority'), notes: v('refNotes'), status: 'pending' });
      p.status = 'referred'; p.referredAt = L.todayISO();
      S.mirrorSpeech(p);
      S.audit('Referred to therapy', p.id, v('priority') + ' priority');
      S.send(supervisorsFor(null), { kind: 'referral', patientId: p.id, link: '#/cases?tab=allot',
        subject: 'New referral (' + v('priority') + ') – ' + pseud(p), body: [a.diagnosis, a.severity, v('refNotes')].filter(Boolean).join(' · ') });
      toast('Referred to the therapy department');
    } else {
      p.status = 'discharged'; p.dischargedAt = L.todayISO();
      S.mirrorSpeech(p);
      S.audit('Assessment completed, no therapy', p.id);
      toast('Assessment completed');
    }
    S.save();
    go('#/diagnostics?tab=done');
  }

  /* ---------- therapy department: cases ---------- */

  /* With `bare`, one tab's list without the page header (used inside the Department page). */
  function viewCases(params, bare) {
    const u = me();
    if (u.role === 'student' && !bare) return studentCases();
    if (u.role === 'diagnostician' && !bare) return noAccess();
    const st = S.state;
    const tab = bare ? params.tab : u.role === 'therapist' ? 'allotted' : params.tab || 'allot';
    const pending = st.referrals.filter(function (r) { return r.status === 'pending' && !r.toDeptId; });
    const allotted = st.patients.filter(function (p) { return p.status === 'active' && p.assignedTo && canSee(p); });
    const review = st.documents.filter(function (d) { return d.status === 'submitted' && (!params.deptId || (S.user(d.authorId) || {}).deptId === params.deptId); });
    const moves = [];
    st.appointments.forEach(function (a) { (a.reschedules || []).forEach(function (r) { moves.push({ a: a, r: r }); }); });
    const t = u.role === 'therapist' ? [['allotted', 'My cases (' + allotted.length + ')']]
      : [['allot', 'To allot (' + pending.length + ')'], ['allotted', 'Allotted cases (' + allotted.length + ')'], ['review', 'To review (' + review.length + ')'], ['reschedules', 'Reschedules (' + moves.length + ')'], ['consent', 'Consent to ask again (' + consentDue().length + ')']];
    let html = bare ? '' : '<header class="page-head"><div><h1>' + (u.role === 'therapist' ? 'My cases' : 'Cases') + '</h1><p class="muted">' +
      (u.role === 'therapist' ? 'Patients allotted to you' : 'Referrals from diagnostics, allotment, coursework and reschedules') + '</p></div></header>' + tabs('#/cases', tab, t);

    if (tab === 'consent') {
      const due = consentDue();
      if (!due.length) return html + '<div class="empty"><p>No one needs to be asked for consent again.</p></div>';
      return html + '<ul class="list">' + due.map(function (x) {
        return '<li><a class="row" href="#/patients/' + x.p.id + '?tab=record"><div><strong>' + esc(nm(x.p)) + '</strong> · ' + esc(x.p.caseCode) + '<div class="muted small">' + x.reasons.map(function (r) { return esc(r.text); }).join(' · ') + '</div></div><span class="btn btn-sm">Open</span></a></li>';
      }).join('') + '</ul>';
    }

    if (tab === 'reschedules') {
      if (!moves.length) return html + '<div class="empty"><p>No sessions have been rescheduled.</p></div>';
      moves.sort(function (x, y) { return y.r.at.localeCompare(x.r.at); });
      const byWho = {};
      moves.forEach(function (x) { byWho[x.r.by] = (byWho[x.r.by] || 0) + 1; });
      return html + '<p class="small">' + Object.keys(byWho).map(function (k) { return '<span class="badge">' + esc(k) + ': ' + byWho[k] + '</span>'; }).join(' ') + '</p>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Recorded</th><th>Patient</th><th>Clinician</th><th>Moved</th><th>By</th><th>Reason</th></tr></thead><tbody>' +
        moves.map(function (x) {
          const p = S.patient(x.a.patientId);
          return '<tr><td class="nowrap">' + esc(fmtStamp(x.r.at)) + '</td><td><a href="#/session/' + x.a.id + '">' + esc(nm(p)) + '</a></td><td>' + esc(userName(L.clinicianFor(x.a, p))) + '</td>' +
            '<td class="nowrap">' + esc(L.formatDate(x.r.fromDate, { day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(x.r.fromTime)) + ' → ' + esc(L.formatDate(x.r.toDate, { day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(x.r.toTime)) + '</td>' +
            '<td><strong>' + esc(x.r.by) + '</strong></td><td>' + esc(x.r.reason || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    if (tab === 'allot') {
      if (!pending.length) return html + '<div class="empty"><p>No referrals are waiting.</p></div>';
      return html + pending.sort(function (a, b) { return PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || a.at.localeCompare(b.at); }).map(function (r) {
        const p = S.patient(r.patientId), a = S.assessment(r.assessmentId) || {};
        const c = p.consent || {};
        return '<article class="card referral"><div class="card-head"><div><strong>' + esc(nm(p)) + '</strong> ' + caseTag(p) +
          '<div class="muted small">' + esc(p.caseCode) + (p.dob ? ' · Age ' + L.age(p.dob) : '') + ' · referred ' + esc(L.formatDate(r.at, { day: 'numeric', month: 'short' })) + ' by ' + esc(userName(r.fromId)) + '</div></div>' +
          '<span class="badge prio-' + r.priority.toLowerCase() + '">' + esc(r.priority) + '</span></div>' +
          '<p><strong>' + esc(a.diagnosis || '') + '</strong>' + (a.severity ? ' · ' + esc(a.severity) : '') + '</p>' +
          (a.recommendations ? '<p class="small">' + esc(a.recommendations) + (a.frequency ? ' <span class="muted">(' + esc(a.frequency) + ')</span>' : '') + '</p>' : '') +
          (r.notes ? '<p class="small note">' + esc(r.notes) + '</p>' : '') +
          '<p class="small consent-line">Therapy ' + tick(c.therapy) + ' · Student clinicians ' + tick(c.students) + ' · Reports to family ' + tick(c.shareReports) +
          (C.reviewNeeded(p, S.state.consents, L.todayISO(), region().adultAge).length ? ' <a class="badge badge-warn" href="#/patients/' + p.id + '?tab=record">Consent: ask again</a>' : '') + '</p>' +
          '<div class="actions wrap"><a class="btn btn-sm" href="#/assessment/' + a.id + '">Assessment</a>' +
          (isDirector() ? '' : u.role === 'supervisor' ? '<button class="btn btn-sm btn-primary" data-action="allot" data-patient="' + p.id + '">Allot</button>'
            : '<button class="btn btn-sm btn-primary" data-action="take-case" data-patient="' + p.id + '">Take on this case</button>') +
          '</div></article>';
      }).join('');
    }

    if (tab === 'review') {
      if (!review.length) return html + '<div class="empty"><p>Nothing is waiting for review.</p></div>';
      return html + '<ul class="list">' + review.sort(function (a, b) { return a.submittedAt.localeCompare(b.submittedAt); }).map(function (d) {
        const p = S.patient(d.patientId), ap = d.appointmentId && S.appointment(d.appointmentId);
        return '<li><a class="row" href="#/doc/' + d.id + '"><div><strong>' + esc(docName(d)) + '</strong> · ' + esc(pseud(p)) +
          '<div class="muted small">' + esc(userName(d.authorId)) + (ap ? ' · session ' + esc(L.formatDate(ap.date, { day: 'numeric', month: 'short' })) : '') + ' · submitted ' + esc(fmtStamp(d.submittedAt)) + '</div></div>' +
          '<span class="btn btn-sm btn-primary">Review</span></a></li>';
      }).join('') + '</ul>';
    }

    if (!allotted.length) return html + '<div class="empty"><p>No allotted cases.</p></div>';
    return html + '<div class="table-wrap"><table class="tbl cases-tbl"><thead><tr><th>Case</th><th>Clinician</th><th>Sessions</th><th>Pre-assessment</th><th>Lesson plans</th><th>Session reports</th><th>Conclusion</th><th>Next step</th></tr></thead><tbody>' +
      allotted.map(function (p) {
        const student = isStudentCase(p);
        const docs = S.docsForPatient(p.id);
        const prog = L.caseProgress(docs, S.logsForPatient(p.id).filter(function (l) { return l.appointmentId; }).length);
        const cell = function (type) {
          if (!student) return '<td class="muted">—</td>';
          const c = prog[type];
          if (!c.total) return '<td class="muted">None</td>';
          return '<td><span class="doc-count">' + c.approved + '/' + c.total + ' approved</span>' + (c.submitted ? ' <span class="doc-chip st-submitted">' + c.submitted + ' to review</span>' : '') +
            (c.returned ? ' <span class="doc-chip st-returned">' + c.returned + ' returned</span>' : '') + '</td>';
        };
        return '<tr><td><a href="#/cases/' + p.id + '"><strong>' + esc(nm(p)) + '</strong></a><div>' + caseTag(p) + '</div></td>' +
          '<td>' + esc(userName(p.assignedTo)) + (student ? '<div class="muted small">Student · supervisor ' + esc(firstName(p.supervisorId)) + '</div>' : '') + '</td>' + sessionsCell(p) +
          cell('pre-assessment') + cell('lesson-plan') + cell('session-report') + cell('conclusion') +
          '<td class="small">' + (student ? esc(prog.next) : '<span class="muted">Qualified clinician</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* Patients whose consent should be asked for again (turned 18, guardian changed, new purpose, new notice, nothing recorded). */
  function consentDue() {
    return visiblePatients().filter(function (p) { return p.status !== 'discharged'; }).map(function (p) {
      return { p: p, reasons: C.reviewNeeded(p, S.state.consents, L.todayISO(), region().adultAge) };
    }).filter(function (x) { return x.reasons.length; });
  }

  function sessionsCell(p) {
    // Sessions allotted are speech therapy's: other departments' sessions don't count against them.
    const slt = L.deptByDiscipline(S.state, 'slp');
    const c = L.sessionCounts(S.appointmentsFor(p.id).filter(function (a) { return !slt || L.apptDept(S.state, a) === slt; }), p.sessionsAllotted);
    return '<td class="nowrap"><strong>' + c.attended + '/' + c.allotted + '</strong> attended' + (c.missed ? '<div class="small bad">' + c.missed + ' did not attend</div>' : '') +
      (c.rescheduled ? '<div class="small muted">' + c.rescheduled + ' rescheduled</div>' : '') + '</td>';
  }

  function studentCases(bare) {
    const u = me();
    // Speech cases (p.assignedTo) and cases allotted in any other department.
    const mine = S.state.patients.filter(function (p) { return p.assignedTo === u.id || S.episodesFor(p.id).some(function (e) { return e.assignedTo === u.id && e.status === 'active'; }); });
    let html = bare ? '' : '<header class="page-head"><div><h1>My cases</h1></div></header>';
    if (!mine.length) return html + '<div class="empty"><p>No cases have been allotted to you yet.</p></div>';
    return html + mine.map(function (p) {
      const cs = caseStudent(p), dId = cs ? cs.deptId : 'dep_slt', disc = (S.dept(dId) || {}).discipline || 'slp';
      const docs = S.docsForPatient(p.id).filter(function (d) { return d.authorId === u.id; });
      const prog = L.caseProgress(docs, S.logsForPatient(p.id).filter(function (l) { return l.appointmentId; }).length, disc);
      const returned = docs.filter(function (d) { return d.status === 'returned'; });
      return '<article class="card"><div class="card-head"><div><a href="#/cases/' + p.id + '"><strong>' + esc(nm(p)) + '</strong></a> ' + caseTag(p) +
        '<div class="muted small">' + esc(p.caseCode) + ' · ' + esc(deptName(dId)) + ' · Supervisor: ' + esc(userName(caseSupervisor(p, dId))) + '</div></div>' +
        '<a class="btn btn-sm btn-primary" href="#/cases/' + p.id + '">Open case</a></div>' +
        '<div class="progress-row">' + Object.keys(L.DOC_TYPES).map(function (t) {
          const c = prog[t];
          return '<div><span class="muted small">' + esc(L.docLabel(t, disc)) + '</span><strong>' + c.approved + '/' + c.total + '</strong></div>';
        }).join('') + '</div>' +
        '<p class="small">' + countsLine(p) + '</p>' +
        '<p class="small"><span class="meta-label">Next</span> ' + esc(prog.next) + '</p>' +
        returned.map(function (d) {
          const fb = (d.history || []).filter(function (h) { return h.action === 'returned'; }).slice(-1)[0];
          return '<a class="callout warn" href="#/doc/' + d.id + '"><strong>' + esc(docName(d)) + ': changes requested</strong>' + (fb ? '<span>' + esc(fb.note) + '</span>' : '') + '</a>';
        }).join('') + '</article>';
    }).join('');
  }

  function viewCase(pid) {
    const p = S.patient(pid);
    if (!p) return '<div class="empty"><p>Case not found.</p></div>';
    if (!canSee(p)) return noAccess();
    const u = me();
    const cs = caseStudent(p);
    const caseDept = cs ? cs.deptId : 'dep_slt';
    const disc = (S.dept(caseDept) || {}).discipline || 'slp';
    const author = u.role === 'student' && !!cs && cs.user.id === u.id;
    // Coursework for this case in this department only.
    const docs = S.docsForPatient(pid).filter(function (d) { return (d.deptId || (S.user(d.authorId) || {}).deptId || 'dep_slt') === caseDept; });
    const ofType = function (t) { return docs.filter(function (d) { return d.type === t; }); };
    const newBtn = function (type, apptId, label) {
      return author ? '<button class="btn btn-sm" data-action="new-doc" data-type="' + type + '" data-patient="' + pid + '"' + (apptId ? ' data-appt="' + apptId + '"' : '') + '>' + esc(label || 'Write') + '</button>' : '<span class="muted small">Not started</span>';
    };
    const single = function (type) {
      const list = ofType(type);
      return '<div class="doc-row"><div><strong>' + esc(L.docLabel(type, disc)) + '</strong></div><div class="head-actions">' +
        (list.length ? list.map(docChip).join(' ') : newBtn(type, null)) + '</div></div>';
    };
    const appts = S.state.appointments.filter(function (a) { return a.patientId === pid && a.status !== 'cancelled' && apptDeptId(a) === caseDept; })
      .sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });

    let html = '<a class="back" href="#/cases' + (u.role === 'student' ? '' : '?tab=allotted') + '">‹ Cases</a>' +
      '<header class="page-head"><div><h1>' + esc(nm(p)) + '</h1><p class="muted">' + esc(p.caseCode) + ' · ' + caseTag(p) + '</p>' +
      '<p class="small muted">' + esc(deptName(caseDept)) + ' · Student: ' + esc(cs ? cs.user.name : userName(p.assignedTo)) + ' · Supervisor: ' + esc(userName(caseSupervisor(p, caseDept))) + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="#/patients/' + p.id + '">Patient file</a></div></header>';

    if (!isStudentCase(p)) return html + '<div class="empty"><p>This case is held by a qualified clinician, so there is no coursework to submit.</p></div>';

    html += '<section><h2>At the start</h2><div class="card">' + single('pre-assessment') + '</div></section>';
    html += '<section><h2>Sessions</h2>' + (appts.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Session</th><th>' + esc(L.docLabel('lesson-plan', disc)) + '</th><th>' + esc(L.docLabel('session-report', disc)) + '</th></tr></thead><tbody>' +
      appts.map(function (a) {
        const lp = docs.filter(function (d) { return d.type === 'lesson-plan' && d.appointmentId === a.id; });
        const sr = docs.filter(function (d) { return d.type === 'session-report' && d.appointmentId === a.id; });
        const past = a.date <= L.todayISO();
        return '<tr><td><a href="#/session/' + a.id + '">' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) + ' · ' + esc(L.formatTime(a.time)) + '</a></td>' +
          '<td>' + (lp.length ? lp.map(docChip).join(' ') : newBtn('lesson-plan', a.id)) + '</td>' +
          '<td>' + (sr.length ? sr.map(docChip).join(' ') : past ? newBtn('session-report', a.id) : '<span class="muted small">After the session</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">No sessions booked yet.</p>') +
      (ofType('session-report').filter(function (d) { return !d.appointmentId; }).length ? '<p class="small">Other reports: ' + ofType('session-report').filter(function (d) { return !d.appointmentId; }).map(docChip).join(' ') + '</p>' : '') +
      '</section>';
    html += '<section><h2>At discharge</h2><div class="card">' + single('conclusion') + '</div></section>';
    return html;
  }

  /* Who reviews a student's case: the speech supervisor named on it, else the department's supervisor. */
  function caseSupervisor(p, deptId) {
    if (deptId === 'dep_slt' && p.supervisorId) return p.supervisorId;
    return L.headsOf(S.state, deptId)[0] || p.supervisorId || '';
  }

  function newDoc(type, pid, apptId) {
    const p = S.patient(pid);
    const cs = caseStudent(p);
    const deptId = cs ? cs.deptId : me().deptId || 'dep_slt';
    const disc = (S.dept(deptId) || {}).discipline || 'slp';
    const a = apptId && S.appointment(apptId);
    const m = maps();
    const goals = a ? (a.goalIds || []).map(function (id) { return m.goals[id]; }).filter(Boolean)
      : S.goalsForPatient(pid).filter(function (g) { return g.status !== 'discontinued'; });
    const fields = disc !== 'slp' ? {} : L.prefillDoc(type, {
      patient: p, assessment: S.latestAssessment(pid), goals: goals,
      materials: a ? L.appointmentMaterialIds(a, m.goals).map(function (id) { return m.materials[id]; }).filter(Boolean) : [],
      log: a ? S.logForAppointment(a.id) : null, logs: S.logsForPatient(pid)
    });
    const d = S.upsert('documents', {
      type: type, patientId: pid, authorId: me().id, reviewerId: caseSupervisor(p, deptId), deptId: deptId, appointmentId: apptId || null,
      status: 'draft', fields: fields, createdAt: new Date().toISOString(), submittedAt: null, history: []
    });
    S.audit('Started ' + L.docLabel(type, disc).toLowerCase(), pid);
    go('#/doc/' + d.id);
  }

  function docText(d) {
    const p = S.patient(d.patientId), a = d.appointmentId && S.appointment(d.appointmentId);
    return [docName(d) + ' – ' + pseud(p) + (a ? ' – session ' + L.formatDate(a.date) : ''),
      'Student clinician: ' + userName(d.authorId) + ' · Supervisor: ' + userName(d.reviewerId), '']
      .concat(L.docFields(d.type, docDiscipline(d)).map(function (f) { return f[1].toUpperCase() + '\n' + (d.fields[f[0]] || '—') + '\n'; })).join('\n');
  }

  function viewDoc(id) {
    const d = S.doc(id);
    const p = d && S.patient(d.patientId);
    if (!d || !p) return '<div class="empty"><p>Document not found.</p></div>';
    if (!canSee(p)) return noAccess();
    const u = me();
    const editable = d.authorId === u.id && (d.status === 'draft' || d.status === 'returned');
    const reviewing = L.isDeptHead(u) && u.deptId === (d.deptId || (S.user(d.authorId) || {}).deptId) && d.status === 'submitted';
    const a = d.appointmentId && S.appointment(d.appointmentId);
    const lastReturn = (d.history || []).filter(function (h) { return h.action === 'returned'; }).slice(-1)[0];

    let html = '<a class="back" href="#/cases/' + p.id + '">‹ ' + esc(pseud(p)) + '</a>' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(deptName(d.deptId || (S.user(d.authorId) || {}).deptId)) + '</p><h1>' + esc(docName(d)) + '</h1>' +
      '<p class="muted">' + esc(pseud(p)) + ' · ' + caseTag(p) + (a ? ' · Session ' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) : '') +
      ' <span class="doc-chip st-' + d.status + '">' + esc(L.DOC_STATUS[d.status]) + '</span></p>' +
      '<p class="small muted">By ' + esc(userName(d.authorId)) + ' · Reviewer: ' + esc(userName(d.reviewerId)) + '</p></div>' +
      '<div class="head-actions">' + (p.consent && p.consent.teaching ? '<button class="btn btn-ghost" data-action="copy-doc" data-id="' + d.id + '">Copy for coursework</button>' : '<span class="small muted">No teaching consent: can\u2019t be copied out</span>') + '</div></header>' +
      '<p class="small muted privacy-note">Coursework is pseudonymised: the case code and initials only. Someone who knows the case could still recognise it, so don\'t add names, addresses or other identifiers.</p>';

    if (d.status === 'returned' && lastReturn) html += '<div class="callout warn"><strong>Changes requested by ' + esc(userName(lastReturn.by)) + '</strong><span>' + esc(lastReturn.note) + '</span></div>';

    if (editable) {
      html += '<form id="doc-form" data-id="' + d.id + '" class="card">' + L.docFields(d.type, docDiscipline(d)).map(function (f) {
        return '<label>' + esc(f[1]) + (f[3] ? ' <span class="muted small">' + esc(f[3]) + '</span>' : '') + '<textarea name="' + f[0] + '" rows="' + f[2] + '">' + esc(d.fields[f[0]] || '') + '</textarea></label>';
      }).join('') + '<div class="actions wrap end"><button class="btn" name="intent" value="save">Save draft</button>' +
        '<button class="btn btn-primary" name="intent" value="submit">Submit to ' + esc(firstName(d.reviewerId)) + ' for review</button></div></form>';
    } else {
      html += '<section class="card doc-read">' + L.docFields(d.type, docDiscipline(d)).map(function (f) {
        return '<h3>' + esc(f[1]) + '</h3><p class="pre">' + esc(d.fields[f[0]] || '—') + '</p>';
      }).join('') + '</section>';
    }

    if (reviewing) {
      html += '<form id="review-form" data-id="' + d.id + '" class="card"><h2>Your review</h2>' +
        '<label>Feedback for ' + esc(firstName(d.authorId)) + '<textarea name="feedback" rows="3" placeholder="Required when requesting changes"></textarea></label>' +
        '<div class="actions wrap end"><button class="btn" name="intent" value="return">Request changes</button>' +
        '<button class="btn btn-primary" name="intent" value="approve">Approve</button></div></form>';
    }

    if ((d.history || []).length) {
      html += '<section><h2>History</h2><ol class="timeline">' + d.history.slice().reverse().map(function (h) {
        return '<li><span class="muted small">' + esc(fmtStamp(h.at)) + '</span> <strong>' + esc(userName(h.by)) + '</strong> ' +
          esc({ submitted: 'submitted for review', approved: 'approved', returned: 'requested changes' }[h.action] || h.action) +
          (h.note ? '<div class="small">' + esc(h.note) + '</div>' : '') + '</li>';
      }).join('') + '</ol></section>';
    }
    return html;
  }

  function submitDoc(form, intent) {
    const d = S.doc(form.dataset.id);
    L.docFields(d.type, docDiscipline(d)).forEach(function (f) { d.fields[f[0]] = form.querySelector('[name=' + f[0] + ']').value; });
    if (intent === 'submit') {
      d.status = 'submitted'; d.submittedAt = new Date().toISOString();
      d.history.push({ at: d.submittedAt, by: me().id, action: 'submitted' });
      S.audit('Submitted ' + docName(d).toLowerCase(), d.patientId);
      S.send(d.reviewerId, { kind: 'submitted', patientId: d.patientId, link: '#/doc/' + d.id,
        subject: docName(d) + ' submitted – ' + pseud(S.patient(d.patientId)), body: 'Ready for your review.' });
      toast('Submitted for review');
    } else toast('Draft saved');
    S.save();
    render();
  }

  function submitReview(form, intent) {
    const d = S.doc(form.dataset.id);
    const note = form.querySelector('[name=feedback]').value.trim();
    if (intent === 'return' && !note) { toast('Add feedback so the student knows what to change.'); return; }
    d.status = intent === 'approve' ? 'approved' : 'returned';
    d.reviewedAt = new Date().toISOString();
    d.history.push({ at: d.reviewedAt, by: me().id, action: d.status, note: note });
    S.audit((intent === 'approve' ? 'Approved ' : 'Returned ') + docName(d).toLowerCase(), d.patientId);
    S.send(d.authorId, { kind: 'review', patientId: d.patientId, link: '#/doc/' + d.id,
      subject: docName(d) + (intent === 'approve' ? ' approved' : ' returned with comments') + ' – ' + pseud(S.patient(d.patientId)),
      body: note || 'Approved – no further comments.' });
    S.save();
    toast(intent === 'approve' ? 'Approved' : 'Sent back with feedback');
    go('#/cases?tab=review');
  }

  function allotForm(pid) {
    const p = S.patient(pid);
    const st = S.state;
    const load = function (uid) { return st.patients.filter(function (x) { return x.assignedTo === uid && x.status === 'active'; }).length; };
    const people = st.users.filter(function (x) { return x.role === 'student' || x.role === 'therapist'; });
    const c = p.consent || {};
    const form = openModal('Allot ' + pseud(p),
      '<p class="small">' + caseTag(p) + ' · Consent for student clinicians: ' + tick(c.students) + '</p>' +
      '<label>Allot to<select name="assignee" required>' + opt('', 'Choose…') + people.map(function (x) {
        const blocked = x.role === 'student' && !c.students;
        return '<option value="' + x.id + '"' + (blocked ? ' disabled' : '') + '>' + esc(x.name + ' – ' + title(x) + (x.year ? ', ' + x.year : '') + ' (' + load(x.id) + ' cases)' + (blocked ? ' – no consent' : '')) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Sessions allotted<input type="number" name="sessions" min="1" max="100" value="' + (p.sessionsAllotted || 12) + '" required></label>' +
      '<label>Supervisor (for student clinicians)<select name="supervisor">' + st.users.filter(function (x) { return x.role === 'supervisor'; })
        .map(function (x) { return opt(x.id, x.name, x.id === me().id); }).join('') + '</select></label>' +
      '<p class="form-error" id="allot-error" hidden></p>',
      function (fd) {
        const who = S.user(fd.get('assignee'));
        const check = L.canAllot(p, who);
        if (!check.ok) { const e = document.getElementById('allot-error'); e.textContent = check.reason; e.hidden = false; return false; }
        p.sessionsAllotted = Number(fd.get('sessions')) || 12;
        assignCase(p, who, who.role === 'student' ? fd.get('supervisor') : '');
      });
    form.querySelector('[type=submit]').textContent = 'Allot case';
  }

  function assignCase(p, who, supervisorId) {
    p.assignedTo = who.id; p.supervisorId = supervisorId || ''; p.status = 'active';
    const r = S.state.referrals.find(function (x) { return x.patientId === p.id && x.status === 'pending' && !x.toDeptId; });
    if (r) { r.status = 'allotted'; r.allottedTo = who.id; r.allottedBy = me().id; r.allottedAt = L.todayISO(); }
    S.mirrorSpeech(p);
    S.audit('Allotted case', p.id, 'to ' + who.name);
    const a = S.latestAssessment(p.id) || {};
    if (who.id !== me().id) S.send(who.id, { kind: 'allotted', patientId: p.id, link: isStudentCase(p) ? '#/cases/' + p.id : '#/patients/' + p.id,
      subject: 'New case allotted – ' + pseud(p), body: [L.caseLabel(p), a.diagnosis, a.recommendations, (p.sessionsAllotted || 12) + ' sessions allotted.'].filter(Boolean).join('\n') });
    toast('Allotted to ' + who.name);
  }

  /* ---------- privacy & settings ---------- */

  const SOURCE_URL = 'https://github.com/meena-uma-ram/Speech-therapy';

  /* The licence card on the Privacy page: proprietary licence, and the author credit stays visible (LICENSE section 3(h), NOTICE). */
  function licenceSection() {
    const src = S.serverInfo().source || SOURCE_URL;
    return '<section class="card"><h2>Licence</h2>' +
      '<p><strong>TJS · Created by Meenakshi Ramesh.</strong> Copyright \u00a9 2026 Meenakshi Ramesh.</p>' +
      '<p class="small">TJS is <strong>proprietary software</strong>. All rights reserved. It is licensed, not sold, under the TJS Proprietary Licence. Without a paid licence you may only read the source and try the demo, with fake data, for up to 30 days. ' +
      'Using it with real patients, changing it, hosting it for others, copying or reselling it needs a licence signed by Meenakshi Ramesh.</p>' +
      '<p class="small"><strong>Keep the author\u2019s name.</strong> Every copy must keep the credit \u201cCreated by Meenakshi Ramesh\u201d on screen and the copyright notices in the code. The names TJS and TJS Pay are not licensed for anyone else\u2019s use.</p>' +
      '<p class="small"><a href="LICENSE" target="_blank" rel="noopener">Full licence text</a> · <a href="NOTICE" target="_blank" rel="noopener">Notices and third-party components</a> · Licences: <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">' + esc(src) + '</a></p>' +
      '<p class="small muted">Unless your licence agreement says otherwise, it comes with no warranty. The licence covers the software, not your clinic\u2019s records: those stay yours, and your obligations for them are set by data protection law.</p></section>';
  }

  /* What the clinic itself must do under the chosen country's law. Shown under the country setting, and redrawn as soon as another country is picked. */
  function orgDuties(code) {
    const rg = R.region(code), saved = (S.state.settings.region || 'IN') === code;
    return '<h2>Your organisation\'s part · ' + esc(rg.name) + '</h2>' + (saved ? '' : '<div class="callout warn"><strong>Not saved yet.</strong><span>Press Save settings to switch to ' + esc(rg.name) + '.</span></div>') +
      '<p class="small">TJS is designed to help you meet <strong>' + esc(rg.law) + '</strong>, but cannot do it alone. Your clinic or university, as the organisation responsible for the data, still needs to:</p><ul class="small plain">' +
      rg.duties.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') +
      '<li><strong>Breaches:</strong> ' + esc(rg.breach) + '</li>' +
      '<li><strong>Patients can complain to:</strong> ' + esc(rg.authority) + '.</li></ul>' +
      (rg.minRetentionYears && (Number(S.state.settings.retentionYears) || 0) < rg.minRetentionYears
        ? '<div class="callout warn"><strong>Retention too short.</strong><span>Records are kept ' + esc(S.state.settings.retentionYears) + ' years; ' + esc(rg.name) + ' requires at least ' + rg.minRetentionYears + '. Change it in Settings above.</span></div>' : '') +
      (rg.ai && rg.ai.length ? '<h3>Artificial intelligence</h3><ul class="small plain">' + rg.ai.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' : '') +
      (rg.upcoming && rg.upcoming.length ? '<h3>Coming up</h3><ul class="small plain">' + rg.upcoming.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="small muted">Draft guidance, last checked against the law in ' + esc(R.CHECKED) + ': have a lawyer in ' + esc(rg.name === 'Another country' ? 'your country' : rg.name) + ' confirm it. Change the country in Settings above.</p>' +
      '<p class="small"><strong>What you can truthfully say:</strong> “Patient data is erased from live systems on request or at the end of the retention period, and made permanently unreadable in backups through per-patient encryption keys.”</p>';
  }

  function viewPrivacy() {
    const st = S.state, set = st.settings, u = me();
    const lockOn = S.hasPassphrase();
    const due = st.patients.filter(function (p) { return L.isPastRetention(p, set.retentionYears); });
    // Who sees what here. The Administrator (or a director who runs administration) changes the clinic's settings, security
    // and privacy; the director sees them all and changes nothing; department heads make backups and change reminders;
    // everyone else has only their own account.
    const isLead = L.runsAdmin(u), sec = L.seesSecurity(u), head = L.isDeptHead(u), dir = L.isOrgLead(u);
    const srv = S.isServer(), info = S.serverInfo();
    if (!sec && !head) return viewMyAccount();
    let html = '<header class="page-head"><div><h1>' + (sec ? (isLead ? 'Security &amp; settings' : 'Security &amp; privacy') : 'Settings') + '</h1><p class="muted">' +
      (sec ? 'Privacy by design for patient data ' + (srv ? 'on your clinic\u2019s server' : 'on this device') + ' · ' + esc(region().name) + ': ' + esc(region().law)
        : 'Your account, your department\u2019s backups, reminders and fees') + '</p></div></header>';

    if (dir || isLead) html += '<section class="card"><div class="card-head"><h2>Clinic structure</h2><a class="btn btn-sm" href="#/structure">Open</a></div>' + structureSummary(L.teamPlan(Object.assign({}, L.teamAnswers(st, dir ? u : (st.users.find(L.isOrgLead) || {})), { existing: { reception: true, office: true, hr: true } }), S.departments())) + '</section>';
    html += myMenuSection();
    if (sec) html += modulesSection();
    if (sec) html += storageSection();
    if (sec || head) html += messagingSection();
    if (sec || head) html += mailSection();
    if (sec) html += paySection();
    if (!sec) return html + displaySection() + headBackupSection() + servicesSection() + licenceSection();
    html += '<section class="card"><h2>How patient data is protected</h2><ul class="safeguards">' +
      (srv ? '<li>' + tick(true) + '<div><strong>Stays on your clinic\u2019s server.</strong> Records go only between this browser and the clinic computer, never to the app\u2019s makers or other websites. This device keeps nothing once you sign out.</div></li>' +
        '<li>' + tick(info.encryptedAtRest) + '<div><strong>Encrypted at rest on the server</strong> ' + (info.encryptedAtRest ? '(AES-256-GCM).' : '– not yet. Start the server with THERAPY_DATA_PASSPHRASE set, and turn on full-disk encryption.') + '</div></li>' +
        '<li>' + tick(info.https) + '<div><strong>Encrypted in transit</strong> ' + (info.https ? 'with HTTPS.' : '– only if you connect through the clinic VPN (Tailscale/WireGuard encrypt everything). Add HTTPS for the browser too.') + '</div></li>' +
        '<li>' + tick(true) + '<div><strong>Checked on the server.</strong> The server sends each person only the records their role may see and refuses changes they may not make.</div></li>'
      : '<li>' + tick(true) + '<div><strong>Stays on this device.</strong> Nothing is uploaded, and the app makes no requests to other websites (no web fonts, analytics or trackers).</div></li>' +
        (S.isDemo() && !lockOn
          ? '<li>' + neutral() + '<div><strong>Encrypted at rest:</strong> not needed for the demo\u2019s fake data. In your clinic workspace a passphrase is <strong>required</strong> before any patient can be added (AES-256).</div></li>'
          : '<li>' + tick(lockOn) + '<div><strong>Encrypted at rest</strong> ' + (lockOn ? 'with your passphrase (AES-256). Locks after ' + esc(set.autoLockMinutes) + ' minutes idle.' : '– not yet. Set a passphrase below.') + '</div></li>')) +
      (srv ? '<li>' + tick(true) + '<div><strong>Individual sign-in and need-to-know access, enforced by the server.</strong> Supervisors see all diagnostics and therapy patients; each clinician receives only their own patients, plus sessions they cover or are invited to.</div></li>'
        : '<li>' + caution() + '<div><strong>Individual sign-in and need-to-know screens – on one shared device, not a security barrier.</strong> Each person\u2019s screens show only their own patients. But on one device all records are stored together, and anyone who can unlock this browser, or use its developer tools, can read them. For real separation between staff, run the clinic server.</div></li>') +
      '<li>' + tick(true) + '<div><strong>Pseudonymised coursework.</strong> Lesson plans and reports use the case code and initials.</div></li>' +
      '<li>' + tick(true) + '<div><strong>Consent ledger.</strong> Each answer per purpose, who gave it, in which language and notice version, how they confirmed it. Entries are sealed and never edited; withdrawal takes effect straight away.</div></li>' +
      '<li>' + tick(true) + '<div><strong>Access log</strong> of who opened, changed, shared or erased each record, seen only by the Administrator and the director.</div></li>' +
      '<li>' + tick(due.length === 0) + '<div><strong>Retention:</strong> discharged records ' + (set.autoErase ? 'are erased automatically' : 'are flagged for erasure') + ' ' + esc(set.retentionYears) + ' years after therapy ends' + (due.length ? ' – <strong>' + due.length + ' due now</strong>' : '') + '.</div></li>' +
      '<li>' + tick(true) + '<div><strong>Crypto-shredding.</strong> Each patient has their own key, and backups store each patient encrypted with it. Erasing a patient destroys the key, so every earlier backup becomes unreadable for that patient. Each erasure leaves a deletion receipt.</div></li>' +
      '</ul><p class="small muted">Everyone signs in with their own password, stored only as a salted hash, and is signed out after ' + esc(set.autoLockMinutes) + ' minutes idle. ' +
      (srv ? 'Sign-ins, record views and changes are also logged on the server (access.log), out of reach of this browser.' : 'This protects records on a shared clinic computer. For staff on separate devices, run the clinic server (see docs/SERVER-SETUP.md).') + '</p></section>';

    html += '<section class="card"><h2>Encryption &amp; lock</h2>';
    if (srv) html += '<p class="small">Nothing is stored on this device, so there is nothing to encrypt here. Encryption of the records is set on the clinic server ' + (info.encryptedAtRest ? '(on).' : '(<strong>off</strong>).') + ' You are signed out after ' + esc(set.autoLockMinutes) + ' minutes idle.</p>';
    else if (!S.cryptoAvailable()) html += '<p class="muted">This browser cannot encrypt data here. Open the app over https or from a file in an up-to-date browser.</p>';
    else if (!lockOn) {
      html += '<form id="pass-form"><p class="small">Choose a passphrase of at least 10 characters. If it is lost, the data cannot be recovered, so keep a backup.</p>' +
        '<div class="grid-2"><label>Passphrase<input type="password" name="pass" minlength="10" autocomplete="new-password" required></label>' +
        '<label>Repeat passphrase<input type="password" name="pass2" minlength="10" autocomplete="new-password" required></label></div>' +
        '<p class="form-error" id="pass-error" hidden></p><div class="actions"><button class="btn btn-primary" type="submit">Encrypt data on this device</button></div></form>';
    } else {
      html += '<div class="actions wrap"><button class="btn" data-action="lock-now">Lock now</button><button class="btn btn-danger" data-action="remove-pass">Remove encryption</button></div>';
    }
    html += '</section>';

    html += '<form class="card" id="settings-form"><h2>Settings</h2>' +
      '<label class="check"><input type="checkbox" name="hideNames"' + (set.hideNames ? ' checked' : '') + '> Hide patient names on screen (show case code and initials)</label>' +
      (srv && !isLead ? '<p class="small muted">Clinic-wide settings are shared by everyone, so only the Administrator can change them.</p>' : '') +
      '<div class="grid-3"><label>Sign out / lock after (minutes idle)<input type="number" min="1" max="120" name="autoLockMinutes" value="' + esc(set.autoLockMinutes) + '"' + (srv && !isLead ? ' disabled' : '') + '></label>' +
      '<label>Keep records after therapy ends (years)<input type="number" min="0" max="30" name="retentionYears" value="' + esc(set.retentionYears) + '"' + (isLead ? '' : ' disabled') + '></label>' +
      '<label>Name used to sign family reports<input name="therapistName" value="' + esc(set.therapistName) + '"' + (srv && !isLead ? ' disabled' : '') + '></label></div>' +
      '<div class="grid-2"><label>Country (privacy law, authority, guardianship, consent languages)<select name="region"' + (isLead ? '' : ' disabled') + '>' +
      Object.keys(R.REGIONS).map(function (k) { return opt(k, R.REGIONS[k].name, (set.region || 'IN') === k); }).join('') + '</select></label>' +
      '<label>Contact for privacy questions (shown in notices)<input name="privacyContact" value="' + esc(set.privacyContact || '') + '" placeholder="e.g. privacy@yourclinic.in or the clinic phone"' + (isLead ? '' : ' disabled') + '></label></div>' +
      '<div class="grid-4">' + [['dayStart', 'Day starts'], ['lunchStart', 'Lunch from'], ['lunchEnd', 'Lunch until'], ['dayEnd', 'Day ends']].map(function (f) {
        return '<label>' + f[1] + '<input type="time" name="' + f[0] + '" value="' + esc(set[f[0]]) + '"' + (srv && !isLead ? ' disabled' : '') + '></label>';
      }).join('') + '</div>' +
      (isLead ? '<label>Who can open a patient\u2019s record (every department\u2019s reports, goals and sessions; each department still edits only its own)<select name="recordSharing">' +
        opt('team', 'Care team: departments caring for the patient, or asked to (recommended)', (set.recordSharing || 'team') === 'team') +
        opt('clinic', 'Whole clinic: every department\u2019s clinicians and heads (students: only their cases)', set.recordSharing === 'clinic') + '</select></label>' : '') +
      (isLead ? '<label class="check"><input type="checkbox" name="autoErase"' + (set.autoErase ? ' checked' : '') + '> Erase records automatically when the retention period ends (checked daily; each erasure issues a receipt)</label>' : '') +
      '<div class="actions"><button class="btn btn-primary" type="submit">Save settings</button></div></form>';
    html += '<section class="card" id="org-duties" aria-live="polite">' + orgDuties(set.region || 'IN') + '</section>';

    if (due.length && isLead) {
      html += '<section class="card"><h2>Due for erasure</h2><ul class="list flat">' + due.map(function (p) {
        return '<li><div class="row"><div><strong>' + esc(pseud(p)) + '</strong><div class="muted small">Discharged ' + esc(L.formatDate(p.dischargedAt)) + '</div></div>' +
          (L.pendingApproval(st, 'erasure', p.id) ? '<span class="badge badge-warn">Waiting for the director</span>' : '<button class="btn btn-sm btn-danger" data-action="erase" data-reason="Retention period ended" data-id="' + p.id + '">' + (L.needsApproval(u, S.state.settings) ? 'Ask to erase' : 'Erase') + '</button>') + '</div></li>';
      }).join('') + '</ul></section>';
    }

    // The Administrator never opens a patient's record: they see who it is, to ask for an erasure. Copying a record is for those who see it.
    const vis = u.role === 'manager' ? st.patients.filter(function (p) { return !p.deletionTest; }) : visiblePatients();
    html += '<section class="card"><h2>Requests from patients</h2><p class="small muted">' + (u.role === 'manager' ? 'Right of access and portability: the clinician or department head copies the record for the person. ' : 'Right of access and portability: copy everything held about a person. ') +
      'Right to erasure: delete the record and all linked notes' + (dir && isLead ? '' : ', once the director approves') + '.</p>' +
      '<div class="filters"><select id="sar-patient" aria-label="Patient">' + vis.map(function (p) { return opt(p.id, pseud(p) + ' – ' + nm(p)); }).join('') + '</select>' +
      (u.role === 'manager' ? '' : '<button class="btn" data-action="copy-record">Copy full record</button>') +
      (isLead ? '<button class="btn btn-danger" data-action="erase-selected">' + (L.needsApproval(u, S.state.settings) ? 'Ask to erase record' : 'Erase record') + '</button>' : '') + '</div></section>';

    html += servicesSection();
    if (sec) html += '<section class="card"><h2>Departments and people</h2><p class="small">Departments, accounts and passwords are on the <a href="#/people">People</a> page.</p></section>';

    // The access log is for the Administrator and the director only (on the clinic server it is never even sent to anyone else).
    const log = sec ? st.audit.slice(-80).reverse() : [];
    if (sec) html += '<section class="card"><div class="card-head"><h2>Access log</h2><button class="btn btn-sm" data-action="copy-audit">Copy log</button></div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th></tr></thead><tbody>' +
      log.map(function (e) {
        return '<tr><td class="nowrap">' + esc(fmtStamp(e.at)) + '</td><td>' + esc(e.user) + '</td><td>' + esc(e.action) + (e.detail ? ' <span class="muted">(' + esc(e.detail) + ')</span>' : '') + '</td><td>' + esc(e.target || '') + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="small muted">Showing the latest ' + log.length + ' of ' + st.audit.length + ' entries.</p></section>';

    // Making a backup needs the records, so on a clinic server the director (whole clinic) and department heads (their own) make them; the Administrator keeps the key file.
    const canBackup = !srv || dir || head;
    html += '<section class="card"><h2>Backups &amp; keys</h2>' +
      (srv ? '<p class="small"><strong>On the clinic server</strong>, back up with this button rather than by copying the data folder: copies of the folder hold every patient, and keep erased patients readable.</p>' : '') +
      (staleKeyFile() ? '<div class="callout warn"><strong>Replace your key file.</strong><span>A patient was erased after your last key file was made. Make a new key file now and destroy the old ones, or the erased patient can still be opened from old backups.</span></div>' : '') +
      '<p class="small">The <strong>whole backup is encrypted</strong> with a backup password you choose. Inside, <strong>each patient is encrypted again with their own key</strong>. The keys are never put in a backup: they stay ' + (srv ? 'on the server' : 'on this device') + ', with the key file as the recovery copy. Erasing a patient destroys their key, so later restores can\u2019t read them – as long as no key file made before the erasure is kept.</p>' +
      (canBackup ? '<div class="actions wrap"><button class="btn btn-primary" data-action="make-backup">Create backup</button><button class="btn" data-action="export">Download backup</button>' +
        (isLead ? '<label class="btn">Restore backup or key file<input type="file" accept="application/json,.json" id="import-file" hidden></label>' : '') + '</div>'
        : '<p class="small">You don\u2019t open patients\u2019 records, so the director (whole clinic) or a department head (their department) makes the backups. You keep the key file.</p>') +
      '<div id="backup-out"></div>' +
      '<p class="small muted">Patient keys ' + (srv ? 'on the clinic server' : 'on this device') + ': ' + S.keyCount() + '. To restore on another device you also need the <strong>key file</strong>. It is the master copy of the keys, like a cloud key management service, so keep it in one secure place separate from backups. Replace it after every erasure: an old key file can still open erased patients in old backups.</p>' +
      (isLead ? '<div class="actions wrap"><button class="btn btn-sm" data-action="copy-keys">Copy key file</button></div>' : '') + '</section>';

    if (sec) {
      const receipts = (st.deletionReceipts || []).slice().reverse();
      html += '<section class="card"><div class="card-head"><h2>Deletion receipts</h2>' + (receipts.length ? '<button class="btn btn-sm" data-action="copy-receipts">Copy receipts</button>' : '') + '</div>' +
        '<p class="small muted">Proof of each erasure without keeping the data: receipt number, case code, date, who erased it and why.</p>' +
        (receipts.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Receipt</th><th>Case</th><th>Erased</th><th>By</th><th>Reason</th><th>Backups</th></tr></thead><tbody>' + receipts.map(function (r) {
          return '<tr><td class="nowrap"><code>' + esc(r.id) + '</code>' + (r.test ? ' <span class="badge">Test</span>' : '') + '</td><td class="nowrap">' + esc(r.caseCode) + '</td><td class="nowrap">' + esc(fmtStamp(r.erasedAt)) + '</td><td>' + esc(r.erasedBy) + '</td><td>' + esc(r.reason) + '</td><td class="small">' + esc(r.keyDestroyed) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted small">No erasures yet.</p>') +
        (isLead ? '<div class="actions wrap"><button class="btn" data-action="deletion-test">Run deletion test</button>' + (set.autoErase ? '' : '<button class="btn" data-action="run-retention">' + (L.needsApproval(u, S.state.settings) ? 'Ask to apply the retention rule' : 'Apply retention rule now') + '</button>') + '</div>' : '') +
        '<div id="deletion-test-out"></div></section>';
    }


    if (S.isDemo() && !srv && isLead) {
      html += '<section class="card"><h2>Demo</h2><p class="small">This is the demo workspace: fake data only, kept apart from your clinic\u2019s real records.</p><div class="actions wrap">' +
        '<button class="btn" data-action="fake-patients">+ Generate fake patients</button><button class="btn" data-action="reset-demo">Reset demo</button>' +
        '<button class="btn" data-action="choose-workspace" data-ws="clinic">Go to my clinic</button></div></section>';
    } else if (isLead && !srv) {
      html += '<section class="card"><h2>Start over</h2><div class="actions wrap">' +
        '<button class="btn btn-danger" data-action="clear-all">Delete all patient data</button>' +
        '<button class="btn btn-danger" data-action="clean-start">Clean start: delete everything, including all accounts</button></div>' +
        '<p class="small muted">To show TJS to someone, use the demo instead: <button class="link" data-action="choose-workspace" data-ws="demo">open the demo</button>. It never touches these records.</p></section>';
    } else if (isLead && srv && S.isDemo()) {
      html += '<section class="card"><h2>Demo server</h2><p class="small"><strong>This server runs the demo: fake data only.</strong></p><div class="actions wrap"><button class="btn" data-action="fake-patients">+ Generate fake patients</button></div></section>';
    }
    html += licenceSection();
    return html;
  }

  /* Everyone's own account: their menu, how names show, locking this device. Nothing about the clinic's security. */
  function viewMyAccount() {
    const u = me();
    return '<header class="page-head"><div><h1>My account</h1><p class="muted">' + esc(u.name) + ' · ' + esc(title(u)) + (u.deptId ? ' · ' + esc(deptName(u.deptId)) : '') + '</p></div></header>' +
      myMenuSection() + displaySection() + licenceSection();
  }
  function displaySection() {
    const u = me();
    return '<form class="card" id="display-form"><h2>On this device</h2>' +
      (u.role === 'hr' || u.role === 'manager' ? '' : '<label class="check"><input type="checkbox" name="hideNames"' + (S.state.settings.hideNames ? ' checked' : '') + '> Hide patient names on screen (show case code and initials)</label>') +
      '<p class="small muted">You are signed out after ' + esc(S.state.settings.autoLockMinutes) + ' minutes idle.</p>' +
      '<div class="actions wrap">' + (u.role === 'hr' || u.role === 'manager' ? '' : '<button class="btn btn-primary" type="submit">Save</button>') + (S.hasPassphrase() ? '<button class="btn" type="button" data-action="lock-now">Lock now</button>' : '') + '</div></form>';
  }
  /* A department head backs up their department's records if they want to. */
  function headBackupSection() {
    return '<section class="card"><h2>Backups</h2><p class="small">A backup holds the records you can see' + (S.isServer() ? ' (your department\u2019s)' : '') + ', encrypted with a backup password you choose, and each patient again with their own key. ' +
      'The Administrator keeps the key file that opens them.</p><div class="actions wrap"><button class="btn btn-primary" data-action="make-backup">Create backup</button><button class="btn" data-action="export">Download backup</button></div><div id="backup-out"></div></section>';
  }

  /* ---------- actions & form handlers for the workflow ---------- */

  const ACTIONS = {
    'start-assessment': function (el) {
      const a = S.upsert('assessments', { patientId: el.dataset.patient, assessorId: me().id, date: L.todayISO(), status: 'draft' });
      go('#/assessment/' + a.id);
    },
    'allot': function (el) { allotForm(el.dataset.patient); },
    'take-case': function (el) {
      const p = S.patient(el.dataset.patient);
      const check = L.canAllot(p, me());
      if (!check.ok) { toast(check.reason); return; }
      assignCase(p, me(), ''); S.save(); render();
    },
    'new-doc': function (el) { newDoc(el.dataset.type, el.dataset.patient, el.dataset.appt); },
    'copy-doc': function (el) {
      const d = S.doc(el.dataset.id), p = S.patient(d.patientId);
      // Taking coursework out of TJS (portfolio, university submission) is a teaching use, so it needs teaching consent.
      if (!(p.consent && p.consent.teaching)) { toast('No consent for teaching use: this coursework can be reviewed here but not copied out.'); return; }
      S.audit('Copied coursework for teaching use', p.id, docName(d));
      copyText(docText(d));
    },
    'toggle-names': function () { S.state.settings.hideNames = !S.state.settings.hideNames; S.save(); render(); },
    'lock-now': function () { S.audit('Locked'); S.lock().then(render); },
    'remove-pass': function () {
      ask('Remove encryption? Patient data will be stored unencrypted on this device.', 'Remove encryption').then(function (ok) {
        if (!ok) return;
        S.removePassphrase().then(function () { S.audit('Removed encryption'); render(); toast('Encryption removed'); });
      });
    },
    'copy-record': function () {
      const pid = document.getElementById('sar-patient').value;
      if (!pid) return;
      S.audit('Copied full record (access request)', pid);
      copyText(JSON.stringify(S.patientRecord(pid), null, 2));
    },
    'erase-selected': function () { eraseRecord(document.getElementById('sar-patient').value); },
    'erase': function (el) { eraseRecord(el.dataset.id, el.dataset.reason); },
    'discharge': function (el) {
      const p = S.patient(el.dataset.id);
      if (p.status === 'discharged') { p.status = 'active'; p.dischargedAt = null; S.audit('Reopened case', p.id); }
      else { p.status = 'discharged'; p.dischargedAt = L.todayISO(); S.audit('Discharged', p.id); }
      S.mirrorSpeech(p);
      S.save(); render();
    },
    'remove-user': function (el) { if (!L.canManageAccount(me(), S.user(el.dataset.id))) { toast('Only the Administrator or their supervisor can remove this account.'); return; } S.remove('users', el.dataset.id); render(); },
    'copy-audit': function () {
      if (!L.seesSecurity(me())) return;
      copyText(S.state.audit.map(function (e) { return [e.at, e.user, e.action, e.target, e.detail].join('\t'); }).join('\n'));
    }
  };

  Object.assign(ACTIONS, {
    'make-backup': function () {
      backupPassword(function (pw) {
        return S.exportBackup(pw).then(function (text) {
          S.audit('Created backup');
          document.getElementById('backup-out').innerHTML = '<p class="small">Backup created and encrypted with your backup password; ' + S.state.patients.length + ' patients inside, each also encrypted with their own key. Copy it into your organisation\'s secure storage.</p>' +
            '<textarea id="backup-text" rows="5" readonly>' + esc(text) + '</textarea><div class="actions wrap"><button class="btn btn-sm" data-action="copy-backup">Copy backup</button></div>';
        });
      });
    },
    'copy-keys': function () { S.audit('Copied key file'); copyText(S.exportKeyFile()); render(); },
    'copy-receipts': function () {
      copyText(S.state.deletionReceipts.map(function (r) { return [r.id, r.caseCode, r.erasedAt, r.erasedBy, r.reason, r.keyDestroyed].join('\t'); }).join('\n'));
    },
    'run-retention': function () {
      // The Administrator asks the director to approve each erasure; a director running administration applies the rule.
      if (L.needsApproval(me(), S.state.settings)) {
        const due = S.state.patients.filter(function (p) { return L.isPastRetention(p, S.state.settings.retentionYears) && !p.legalHold && !L.pendingApproval(S.state, 'erasure', p.id); });
        due.forEach(function (p) { askApproval('erasure', p.id, pseud(p), 'Retention period ended (' + S.state.settings.retentionYears + ' years after discharge)'); });
        toast(due.length ? due.length + ' erasure' + (due.length === 1 ? '' : 's') + ' sent to the director for approval' : 'No records have passed the retention period');
        render();
        return;
      }
      const r = S.runRetention();
      toast(r.length ? r.length + ' record' + (r.length === 1 ? '' : 's') + ' erased by the retention rule' : 'No records have passed the retention period');
      render();
    },
    'deletion-test': function () { runDeletionTest(); }
  });

  /*
   * Deletion test: create a fake patient, back it up, erase it, then check every place data lives on this device
   * and confirm the earlier backup can no longer be read for that patient.
   */
  /* Ask for the backup password (twice when making a backup), then run `then(password)`, which returns a promise. */
  function backupPassword(then, restoring) {
    openModal(restoring ? 'Open encrypted backup' : 'Backup password',
      '<p class="small">' + (restoring ? 'Enter the password this backup was made with.' : 'The whole backup file is encrypted with this password. Keep it apart from the backup and from the key file. Without it, the backup cannot be opened.') + '</p>' +
      '<label>Backup password<input type="password" name="b1" minlength="' + (restoring ? 1 : 10) + '" required autocomplete="' + (restoring ? 'current-password' : 'new-password') + '"></label>' +
      (restoring ? '' : '<label>Repeat password<input type="password" name="b2" minlength="10" required autocomplete="new-password"></label>'),
    function (fd) {
      if (!restoring && fd.get('b1') !== fd.get('b2')) { toast('The passwords don\u2019t match.'); return false; }
      then(fd.get('b1')).catch(function (e) { toast((restoring ? 'Could not restore: ' : 'Could not make the backup: ') + e.message); });
    });
  }

  /* A patient was erased after the last key file was made, so that key file may hold an erased patient's key. */
  function staleKeyFile() {
    const ex = S.state.settings.keyFileExports || [];
    const last = ex[ex.length - 1];
    return !!last && (last.version || 0) < (S.state.settings.keysetVersion || 0);
  }

  function runDeletionTest() {
    const out = document.getElementById('deletion-test-out');
    out.innerHTML = '<p class="small muted">Running…</p>';
    const marker = 'Deletion-Test ' + Math.random().toString(36).slice(2, 8);
    const pid = 'p_test_' + Date.now().toString(36);
    S.upsert('patients', { id: pid, name: marker, caseCode: 'TEST-' + pid.slice(-4).toUpperCase(), deletionTest: true, status: 'discharged', ageGroup: 'Adult', condition: 'Test',
      consent: { therapy: true }, sessionsAllotted: 1, dischargedAt: L.todayISO(), notes: marker });
    S.upsert('goals', { patientId: pid, title: marker, specific: marker, status: 'active', materialIds: [] });
    S.upsert('appointments', { patientId: pid, date: L.todayISO(), time: '07:00', duration: 30, goalIds: [], status: 'attended', reschedules: [], observers: [] });
    S.upsert('logs', { patientId: pid, date: L.todayISO(), entries: [], notes: marker, homework: '' });
    S.send(me().id, { kind: 'note', patientId: pid, subject: 'Test message', body: marker });
    S.audit('Deletion test: created test patient', pid);
    let backup, file, receipt, testFile;
    const pw = 'test-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    S.addFile(new File(['%PDF-1.4 ' + marker], 'deletion-test.pdf', { type: 'application/pdf' }), { patientId: pid, category: 'Scanned report', note: marker }).then(function (m) {
      testFile = m;
      return S.exportBackup(pw);
    }).then(function (text) {
      file = text;
      return S.openBackup(text, pw);
    }).then(function (inner) {
      backup = inner;
      receipt = S.erasePatient(pid, 'Deletion test', null, true);
      return S.flush();
    }).then(function () {
      const bundle = backup.patients.find(function (b) { return b.pid === pid; });
      let stored = false;
      return (S.isServer() ? Promise.resolve(false) : new Promise(function (r) { setTimeout(r, 300); }).then(function () { return S.fileStoredHere(testFile.id); })).then(function (x) { stored = x; return S.openBundle(bundle); }).then(function (readable) {
        const live = JSON.stringify(Object.assign({}, S.state, { deletionReceipts: [] }));
        const checks = [
          ['Test patient was in the backup before erasure', !!bundle],
          ['Gone from live records (patients, goals, sessions, logs, messages, access log)', live.indexOf(pid) < 0 && live.indexOf(marker) < 0],
          ['Not in this device\'s stored data', S.rawStorage().indexOf(marker) < 0],
          ['Patient key destroyed', !S.hasKey(pid)],
          ['Attached file removed from the file store', !stored],
          ['The earlier backup can no longer be read for this patient', readable === null],
          ['Name not readable anywhere in the backup, even after opening it with the backup password', JSON.stringify(backup).indexOf(marker) < 0],
          ['The backup file itself is encrypted (no names or case codes readable without the password)', file.indexOf(marker) < 0 && file.indexOf('TEST-') < 0],
          ['Deletion receipt issued (' + receipt.id + ')', S.state.deletionReceipts.some(function (r) { return r.id === receipt.id; })]
        ];
        const pass = checks.every(function (c) { return c[1]; });
        S.audit('Deletion test ' + (pass ? 'passed' : 'FAILED'));
        out.innerHTML = '<div class="callout ' + (pass ? 'ok' : 'warn') + '"><strong>Deletion test ' + (pass ? 'passed' : 'failed') + '</strong><ul class="plain">' +
          checks.map(function (c) { return '<li>' + tick(c[1]) + ' ' + esc(c[0]) + '</li>'; }).join('') + '</ul></div>';
      });
    }).catch(function (e) { out.innerHTML = '<p class="form-error">The test could not run: ' + esc(e.message) + '</p>'; });
  }

  function eraseRecord(pid, reason) {
    const p = S.patient(pid);
    if (!p) return;
    // The Administrator asks; the director approves, and the approval erases the record.
    if (L.needsApproval(me(), S.state.settings)) {
      if (L.pendingApproval(S.state, 'erasure', pid)) { toast('Already waiting for the director\u2019s approval.'); return; }
      openModal('Ask to erase ' + pseud(p),
        '<p class="small">The director is asked to approve. Once approved, the whole record is erased: assessments, sessions, notes, coursework and files, and the patient\u2019s key, so earlier backups can no longer be read for this patient.</p>' +
        '<label>Why (for example, the family\u2019s written request, or the retention period has ended)<textarea name="why" rows="3" required>' + esc(reason || '') + '</textarea></label>',
        function (fd) {
          askApproval('erasure', pid, pseud(p), fd.get('why').trim());
          S.audit('Asked to erase record', pid);
          toast('Sent to the director for approval');
          render();
        });
      return;
    }
    ask('Erase all data for ' + pseud(p) + '? This removes the record, assessments, sessions, notes, coursework and files from this device and destroys the patient\'s key, so earlier backups can no longer be read for this patient. It cannot be undone.', 'Erase').then(function (ok) {
      if (!ok) return;
      const r = S.erasePatient(pid, reason || 'Erasure request');
      toast('Erased · deletion receipt ' + r.id);
      go('#/patients');
      render();
    });
  }

  /* ---------- approvals: the Administrator (or a department head) asks, the director decides ---------- */

  function askApproval(kind, refId, summary, reason) {
    const r = L.requestApproval(S.state, { kind: kind, refId: refId, summary: summary, reason: reason }, me());
    if (r.error) { toast(r.error); return null; }
    S.upsert('approvals', r.approval);
    S.state.users.filter(function (x) { return L.canApprove(x, S.state.settings, kind) && x.id !== me().id; }).forEach(function (d) {
      S.send(d.id, { kind: 'note', link: '#/approvals', subject: 'For your approval: ' + L.APPROVAL_KINDS[kind].toLowerCase(), body: summary + (reason ? '\n' + reason : '') + '\nAsked by ' + me().name + '.' });
    });
    return r.approval;
  }
  function approvalTarget(a) {
    if (a.kind === 'staff') return S.user(a.refId);
    if (a.kind === 'department') return S.dept(a.refId);
    if (a.kind === 'erasure') return S.patient(a.refId);
    return null;
  }
  /* The director's answer, and what it does: an account can sign in, a department opens, a record is erased. */
  function decide(a, approve, note) {
    const r = L.decideApproval(a, approve, note, me(), S.state.settings);
    if (r.error) { toast(r.error); return; }
    const x = approvalTarget(a);
    S.upsert('approvals', r.approval);
    S.audit((approve ? 'Approved: ' : 'Declined: ') + L.APPROVAL_KINDS[a.kind].toLowerCase(), a.kind === 'erasure' ? a.refId : null, a.summary + (note ? ' · ' + note : ''));
    if (a.requestedBy && a.requestedBy !== me().id) S.send(a.requestedBy, { kind: 'note', link: '#/approvals', subject: (approve ? 'Approved: ' : 'Not approved: ') + a.summary, body: approve ? 'The director approved this.' + (note ? '\n' + note : '') : 'The director did not approve this.\n' + note });
    if (approve && x && a.kind === 'staff') { delete x.pending; S.upsert('users', x); }
    if (approve && x && a.kind === 'department') { delete x.pending; x.active = true; S.upsert('departments', x); }
    // The approval reaches the server first, so the server lets the erasure through.
    if (approve && x && a.kind === 'erasure') {
      S.save();
      Promise.resolve(S.flush ? S.flush() : null).then(function () {
        const rc = S.erasePatient(a.refId, 'Erasure approved by the director: ' + (a.reason || 'request'));
        toast('Erased · deletion receipt ' + rc.id);
        render();
      });
      return;
    }
    S.save();
    toast(approve ? 'Approved' : 'Declined');
    render();
  }
  Object.assign(ACTIONS, {
    'approve': function (el) {
      const a = S.state.approvals.find(function (x) { return x.id === el.dataset.id; });
      if (!a) return;
      if (a.kind === 'erasure') {
        ask('Approve erasing ' + a.summary + '? The whole record is erased now, with a deletion receipt. It cannot be undone.', 'Approve and erase').then(function (ok) { if (ok) decide(a, true, ''); });
      } else decide(a, true, '');
    },
    'decline': function (el) {
      const a = S.state.approvals.find(function (x) { return x.id === el.dataset.id; });
      if (!a) return;
      openModal('Decline: ' + a.summary, '<label>Reason (sent to ' + esc(userName(a.requestedBy)) + ')<textarea name="note" rows="3" required></textarea></label>', function (fd) { decide(a, false, fd.get('note')); });
    },
    'also-admin': function () {
      const u = S.user(me().id);
      if (!u || !L.isOrgLead(u)) return;
      const on = !u.alsoAdmin;
      if (!on && !S.state.users.some(function (x) { return x.role === 'manager' && !x.pending; })) { toast('Add an Administrator (People) before you hand over administration.'); return; }
      ask(on ? 'Run administration yourself as well? You will manage accounts, departments, settings, finance and security, and you won\u2019t need to approve your own changes.' : 'Hand administration to the Administrator? You will oversee and approve, and change nothing yourself.', on ? 'Run administration' : 'Hand over').then(function (ok) {
        if (!ok) return;
        u.alsoAdmin = on;
        S.upsert('users', u);
        S.audit(on ? 'Director runs administration' : 'Director handed administration to the Administrator');
        render();
      });
    }
  });

  function viewApprovals() {
    const u = me(), set = S.state.settings, lead = L.isOrgLead(u);
    const decides = function (a) { return L.canApprove(u, set, a.kind) && (lead || a.requestedBy !== u.id); };
    const all = (S.state.approvals || []).slice().sort(function (a, b) { return (b.requestedAt || '').localeCompare(a.requestedAt || ''); });
    const open = all.filter(function (a) { return a.status === 'pending'; }), done = all.filter(function (a) { return a.status !== 'pending'; }).slice(0, 30);
    const item = function (a) {
      return '<li><div class="row"><div><span class="chip">' + esc(L.APPROVAL_KINDS[a.kind] || a.kind) + '</span> <strong>' + esc(a.summary) + '</strong>' +
        (a.reason ? '<div class="small">' + esc(a.reason) + '</div>' : '') +
        '<div class="muted small">' + esc(userName(a.requestedBy)) + ' · ' + esc(fmtStamp(a.requestedAt)) +
        (a.status !== 'pending' ? ' · ' + (a.status === 'approved' ? 'Approved' : 'Declined') + ' by ' + esc(userName(a.decidedBy)) + (a.note ? ' · ' + esc(a.note) : '') : '') + '</div></div>' +
        '<div class="head-actions">' + (a.status === 'pending' ? (decides(a) ? '<button class="btn btn-sm btn-primary" data-action="approve" data-id="' + a.id + '">' + (a.kind === 'erasure' ? 'Approve and erase' : 'Approve') + '</button><button class="btn btn-sm btn-ghost" data-action="decline" data-id="' + a.id + '">Decline</button>'
          : '<span class="badge badge-warn">Waiting</span>') : '<span class="badge ' + (a.status === 'approved' ? 'badge-good' : 'badge-muted') + '">' + (a.status === 'approved' ? 'Approved' : 'Declined') + '</span>') + '</div></div></li>';
    };
    const dep = set.deputyApproverId ? S.user(set.deputyApproverId) : null;
    let html = '<header class="page-head"><div><h1>Approvals</h1><p class="muted">' + (set.approvals === false ? 'Approvals are off: changes take effect directly.' : 'New staff, new departments, erasures.' + (dep ? ' Deputy: ' + esc(dep.name) + ' (not erasures).' : '')) + '</p></div>' +
      (lead ? '<div class="head-actions"><a class="btn btn-ghost" href="#/structure">Clinic structure</a></div>' : '') + '</header>';
    html += '<section class="card"><h2>Waiting (' + open.length + ')</h2>' + (open.length ? '<ul class="list flat">' + open.map(item).join('') + '</ul>' : '<p class="muted small">None.</p>') + '</section>';
    if (payConnected() && (lead || L.runsAdmin(u))) html += '<section class="card"><p class="small">Budgets and money requests: <a href="#/billing">' + (lead ? 'Billing &amp; finance' : 'Finance') + '</a>.</p></section>';
    html += '<section class="card"><h2>Decided</h2>' + (done.length ? '<ul class="list flat">' + done.map(item).join('') + '</ul>' : '<p class="muted small">None.</p>') + '</section>';
    return html;
  }
  /* ---------- clinic structure: setup's "Your team" step, and Settings → Clinic structure ---------- */
  const DEPT_CODES = { audiology: 'AUD', ot: 'OT', pt: 'PT', avt: 'AVT', bt: 'BT', sped: 'SPED' };
  function radios(name, val, options) {
    return '<div class="choice-row">' + options.map(function (o) {
      return '<label class="choice"><input type="radio" name="' + name + '" value="' + o[0] + '"' + (val === o[0] ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>';
    }).join('') + '</div>';
  }
  function personInputs(key, when) {
    return '<div class="grid-2 when" data-when="' + when + '"><label>Name<input name="' + key + 'Name" autocomplete="off"></label><label>Email<input type="email" name="' + key + 'Email" autocomplete="off"></label></div>';
  }
  function viewStructure() {
    const u = me(), setup = parseHash().params.setup === '1', st = S.state;
    const lead = L.isOrgLead(u), admin = L.runsAdmin(u);
    const a = L.teamAnswers(st, lead ? u : (st.users.find(L.isOrgLead) || {}));
    const has = function (role) { return st.users.some(function (x) { return x.role === role && !x.pending; }); };
    const depts = S.departments();
    const job = function (title, name, val, opts, extra) { return '<fieldset class="q"><legend>' + title + '</legend>' + radios(name, val, opts) + (extra || '') + '</fieldset>'; };
    const existing = function (role, label) { return has(role) ? '<p class="small muted when" data-when="' + label + '">Already: ' + esc(st.users.filter(function (x) { return x.role === role; }).map(function (x) { return x.name; }).join(', ')) + '</p>' : ''; };
    if (!lead) {
      // The Administrator sees the structure, and changes people under People.
      return '<header class="page-head"><div><h1>Clinic structure</h1></div></header><section class="card">' + structureSummary(L.teamPlan(Object.assign({}, a, { existing: { reception: true, office: true, hr: true } }), depts)) + '</section>';
    }
    let h = '<header class="page-head"><div><h1>' + (setup ? 'Your team' : 'Clinic structure') + '</h1><p class="muted">Who does each job. Change it any time as the clinic grows.</p></div>' +
      (setup ? '' : '<div class="head-actions"><a class="btn btn-ghost" href="#/privacy">Settings</a></div>') + '</header>';
    h += '<form id="structure-form" class="card structure">';
    h += '<fieldset class="q"><legend>Do you see patients yourself?</legend>' + radios('sees', a.sees, [['most', 'Yes, most days'], ['some', 'Sometimes'], ['no', 'No, I run the clinic'], ['business', 'No, I am not a clinician']]) +
      '<label class="when" data-when="sees=most,some">Your department<select name="treatsIn">' + opt('', '—') + depts.map(function (d) { return opt(d.id, d.name, d.id === a.treatsIn); }).join('') + '</select></label>' +
      '<p class="small muted when" data-when="sees=business">You see reports and approvals, not clinical records.</p></fieldset>';
    if (setup) {
      h += '<fieldset class="q"><legend>Departments</legend><div class="choice-row">' + Object.keys(L.DISCIPLINES).filter(function (k) { return k !== 'medical'; }).map(function (k) {
        const on = depts.some(function (d) { return d.discipline === k; });
        return '<label class="choice"><input type="checkbox" name="disc" value="' + k + '"' + (on ? ' checked' : '') + '><span>' + esc(L.DISCIPLINES[k].label) + '</span></label>';
      }).join('') + '</div><p class="small muted">Doctors’ departments: add later under People.</p></fieldset>';
    }
    h += '<fieldset class="q"><legend>How many people work here, including you?</legend>' + radios('size', a.size || (setup ? '1-5' : ''), Object.keys(L.CLINIC_SIZES).map(function (k) { return [k, L.CLINIC_SIZES[k]]; })) + '</fieldset>';
    h += '<h2>Who does these jobs?</h2>';
    h += job('Reception: registering, booking, check-in', 'reception', a.reception, [['me', 'Me'], ['other', 'Someone else'], ['none', 'Nobody: clinicians do']], has('admin') ? existing('admin', 'reception=other') : personInputs('reception', 'reception=other'));
    h += job('Billing and payments', 'billing', a.billing, [['me', 'Me'], ['desk', 'Front desk'], ['none', 'Not in TJS']]);
    h += job('Running the office: accounts, settings, finance', 'office', a.office, [['me', 'Me'], ['other', 'An Administrator']], has('manager') ? existing('manager', 'office=other') : personInputs('office', 'office=other'));
    h += job('HR: staff files, leave, attendance', 'hr', a.hr, [['me', 'Me'], ['office', 'The Administrator'], ['other', 'An HR person'], ['none', 'Not in TJS']], has('hr') ? existing('hr', 'hr=other') : personInputs('hr', 'hr=other'));
    h += job('Heading departments', 'heads', a.heads, [['me', 'Me'], ['other', 'A head per department']],
      '<div class="when" data-when="heads=other">' + depts.map(function (d) {
        const hd = st.users.filter(function (x) { return x.role === 'supervisor' && x.deptId === d.id; });
        return hd.length ? '<p class="small">' + esc(d.name) + ': ' + esc(hd.map(function (x) { return x.name; }).join(', ')) + '</p>'
          : '<div class="grid-3"><span class="small">' + esc(d.name) + '</span><label>Name<input name="head:' + d.id + ':name" autocomplete="off"></label><label>Email<input type="email" name="head:' + d.id + ':email" autocomplete="off"></label></div>';
      }).join('') + '</div>');
    h += '<fieldset class="q when" data-when="office=other|heads=other"><legend>Should their changes need your approval?</legend><p class="small muted">New staff, new departments, erasing a record.</p>' +
      radios('approvals', a.approvals === false ? 'no' : st.settings.approvals === undefined && !setup ? 'yes' : a.approvals ? 'yes' : 'no', [['yes', 'Yes'], ['no', 'No']]) +
      (setup ? '' : '<label>Deputy approver (not erasures)<select name="deputy">' + opt('', 'None') + st.users.filter(function (x) { return !L.isOrgLead(x) && !x.pending && ['supervisor', 'manager'].indexOf(x.role) >= 0; }).map(function (x) { return opt(x.id, x.name + ' · ' + title(x), x.id === st.settings.deputyApproverId); }).join('') + '</select></label>') + '</fieldset>';
    if (setup) h += '<fieldset class="q"><legend>Branches</legend>' + radios('branches', 'one', [['one', 'One place'], ['more', 'More than one']]) +
      '<label class="when" data-when="branches=more">Names, one per line<textarea name="branchNames" rows="3" placeholder="Anna Nagar&#10;Velachery"></textarea></label></fieldset>';
    if (!admin) h += '<p class="small muted">The Administrator adds people and switches modules. Here you change your own jobs and approvals.</p>';
    h += '<p class="form-error" id="structure-error" hidden></p><div class="actions">' + (setup ? '<a class="btn btn-ghost" href="#/">Skip</a>' : '') + '<button class="btn btn-primary" type="submit">' + (setup ? 'Finish' : 'Save') + '</button></div></form>';
    if (structureResult) { h = '<section class="card"><h2>Saved</h2>' + structureSummary(structureResult.plan) + invitesList(structureResult.invites) + '</section>' + h; structureResult = null; }
    return h;
  }
  let structureResult = null;
  function structureSummary(plan) {
    if (!plan || plan.error) return '';
    return '<dl class="summary-dl">' + plan.summary.map(function (x) { return '<div><dt>' + esc(x.who) + '</dt><dd>' + esc(x.what) + '</dd></div>'; }).join('') + '</dl>';
  }
  function invitesList(inv) {
    if (!inv || !inv.length) return '';
    return '<div class="callout"><strong>Sign-in details (shown once)</strong><ul class="plain small">' + inv.map(function (x) { return '<li>' + esc(x.name) + ': <code>' + esc(x.email) + '</code> · temporary password <code>' + esc(x.pass) + '</code></li>'; }).join('') + '</ul></div>';
  }
  /* Show only the follow-up fields that apply to the answers given. */
  function syncWhen(form) {
    if (!form) return;
    const val = function (n) { const c = form.querySelector('[name="' + n + '"]:checked'); return c ? c.value : ''; };
    form.querySelectorAll('.when').forEach(function (el) {
      el.hidden = !el.dataset.when.split('|').some(function (cond) { const kv = cond.split('='); return kv[1].split(',').indexOf(val(kv[0])) >= 0; });
    });
  }
  document.addEventListener('change', function (ev) { if (ev.target.form && ev.target.form.id === 'structure-form') syncWhen(ev.target.form); });
  function readStructure(form) {
    const val = function (n) { const c = form.querySelector('[name="' + n + '"]:checked'); return c ? c.value : ''; };
    const txt = function (n) { const el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
    const heads = {};
    form.querySelectorAll('input[name^="head:"][name$=":name"]').forEach(function (el) { const id = el.name.split(':')[1]; heads[id] = { name: el.value.trim(), email: txt('head:' + id + ':email') }; });
    const has = function (role) { return S.state.users.some(function (x) { return x.role === role && !x.pending; }); };
    return { sees: val('sees'), treatsIn: txt('treatsIn'), size: val('size'), reception: val('reception'), billing: val('billing'), office: val('office'), hr: val('hr'), heads: val('heads'),
      approvals: val('approvals') ? val('approvals') === 'yes' : null, existing: { reception: has('admin'), office: has('manager'), hr: has('hr') },
      people: { reception: { name: txt('receptionName'), email: txt('receptionEmail') }, office: { name: txt('officeName'), email: txt('officeEmail') }, hr: { name: txt('hrName'), email: txt('hrEmail') }, heads: heads } };
  }
  const submitStructure = function (form) {
    const err = document.getElementById('structure-error');
    const fail = function (m) { err.textContent = m; err.hidden = false; };
    const setup = parseHash().params.setup === '1', u = S.user(me().id), admin = L.runsAdmin(u), set = S.state.settings;
    const ans = readStructure(form);
    if (!ans.sees || !ans.reception || !ans.billing || !ans.office || !ans.hr || !ans.heads) return fail('Answer each question.');
    // Departments first (setup), so heads and "your department" can point at them.
    if (setup) {
      const want = Array.prototype.map.call(form.querySelectorAll('[name=disc]:checked'), function (x) { return x.value; });
      S.departments(true).forEach(function (d) { if (d.discipline !== 'medical' && want.indexOf(d.discipline) < 0 && d.active !== false) S.upsert('departments', Object.assign({}, d, { active: false })); });
      want.forEach(function (k) {
        const d = S.departments(true).find(function (x) { return x.discipline === k; });
        if (d) { if (d.active === false) S.upsert('departments', Object.assign({}, d, { active: true })); }
        else S.upsert('departments', { id: L.uid('dep'), name: L.DISCIPLINES[k].label, code: DEPT_CODES[k] || k.toUpperCase(), discipline: k, specialty: '', active: true });
      });
    }
    const plan = L.teamPlan(ans, S.departments());
    if (plan.error) return fail(plan.error);
    if (!admin && plan.accounts.length) return fail('The Administrator adds people. Choose existing people, or ask them.');
    if (ans.office === 'other' && !ans.existing.office && !plan.accounts.some(function (x) { return x.role === 'manager'; })) return fail('Give a name and email for the Administrator.');
    // Their own account.
    const mine = { directorAccess: plan.director.directorAccess, treatsIn: plan.director.treatsIn, registers: plan.director.registers, bills: plan.director.bills, hr: plan.director.hr };
    if (plan.director.alsoAdmin || ans.existing.office || plan.accounts.some(function (x) { return x.role === 'manager'; })) mine.alsoAdmin = plan.director.alsoAdmin;
    const invites = [];
    const after = [];
    plan.accounts.forEach(function (x) {
      if (S.state.users.some(function (y) { return (y.email || '').toLowerCase() === x.email.toLowerCase(); })) return;
      const nu = S.upsert('users', { name: x.name, email: x.email, role: x.role, deptId: x.deptId || '', hr: !!x.hr });
      const pass = tempPassword();
      invites.push({ name: nu.name, email: nu.email, pass: pass });
      after.push(S.setPassword(nu.id, pass, true));
      S.audit('Created account', null, nu.name);
    });
    // An Administrator already there takes on HR.
    if (plan.director.officeHr && admin) S.state.users.filter(function (y) { return y.role === 'manager'; }).forEach(function (y) { if (!y.hr) S.upsert('users', Object.assign({}, y, { hr: true })); });
    S.upsert('users', Object.assign({}, u, mine.alsoAdmin === false && !S.state.users.some(function (y) { return y.role === 'manager'; }) ? Object.assign(mine, { alsoAdmin: true }) : mine));
    set.approvals = plan.settings.approvals;
    set.clinicSize = plan.settings.clinicSize;
    const dep = form.querySelector('[name=deputy]');
    if (dep) set.deputyApproverId = plan.settings.approvals ? dep.value : '';
    if (admin) {
      set.modules = Object.assign({}, set.modules || {}, { billing: plan.modules.billing !== false, hr: plan.modules.hr !== false });
      if (setup && form.querySelector('[name=branches]:checked') && form.querySelector('[name=branches]:checked').value === 'more') {
        form.querySelector('[name=branchNames]').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (name) {
          if (!S.branches().some(function (b) { return b.name.toLowerCase() === name.toLowerCase(); })) S.upsert('branches', { id: L.uid('br'), name: name, code: name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), address: '', phone: '', active: true });
        });
      }
    }
    S.audit('Changed the clinic structure', null, plan.summary.map(function (x) { return x.who + ': ' + x.what; }).join(' · '));
    S.save();
    Promise.all(after).then(function () {
      structureResult = { plan: plan, invites: invites };
      if (setup) go('#/structure'); else render();
      toast('Saved');
    });
  };

  function structureCard() {
    const tips = L.structureSuggestions(S.state, me());
    if (!tips.length) return '';
    return '<section class="card"><div class="card-head"><h2>Clinic structure</h2><a class="btn btn-sm btn-ghost" href="#/structure">Review \u203a</a></div><ul class="plain small">' + tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></section>';
  }
  function approvalsCard() {
    const u = me();
    const dec = function (a) { return L.canApprove(u, S.state.settings, a.kind) && (L.isOrgLead(u) || a.requestedBy !== u.id); };
    if (!(L.isOrgLead(u) || L.runsAdmin(u) || L.canApprove(u, S.state.settings, 'staff'))) return '';
    const open = (S.state.approvals || []).filter(function (a) { return a.status === 'pending' && (dec(a) || a.requestedBy === u.id); });
    if (!open.length) return '';
    return '<section class="card"><div class="card-head"><h2>' + (open.some(dec) ? 'For your approval' : 'Waiting for approval') + ' (' + open.length + ')</h2><a class="btn btn-sm btn-ghost" href="#/approvals">Approvals \u203a</a></div><ul class="list flat">' +
      open.slice(0, 5).map(function (a) { return '<li><span class="chip">' + esc(L.APPROVAL_KINDS[a.kind]) + '</span> ' + esc(a.summary) + '</li>'; }).join('') + '</ul></section>';
  }

  const SUBMITS = {
    'assessment-form': function (form, intent) { submitAssessment(form, intent); },
    'doc-form': function (form, intent) { submitDoc(form, intent); },
    'review-form': function (form, intent) { submitReview(form, intent); },
    'unlock-form': function (form) {
      const err = document.getElementById('unlock-error');
      S.unlock(form.querySelector('[name=pass]').value).then(function () {
        S.audit('Unlocked'); lastActivity = Date.now(); render();
      }, function (e) { err.textContent = e.message; err.hidden = false; });
    },
    'pass-form': function (form) {
      const a = form.querySelector('[name=pass]').value, b = form.querySelector('[name=pass2]').value;
      const err = document.getElementById('pass-error');
      if (a !== b) { err.textContent = 'The passphrases don\'t match.'; err.hidden = false; return; }
      S.setPassphrase(a).then(function () { S.audit('Turned on encryption'); render(); toast('Data is now encrypted on this device'); });
    },
    'user-form': function (form) {
      const name = form.querySelector('[name=name]').value.trim();
      if (!name) return;
      S.upsert('users', { name: name, role: form.querySelector('[name=role]').value, year: form.querySelector('[name=year]').value.trim() });
      render(); toast(name + ' added');
    }
  };

  /* Auto-lock after inactivity when encryption is on. */
  let lastActivity = Date.now();
  ['click', 'keydown', 'pointermove', 'touchstart'].forEach(function (t) {
    document.addEventListener(t, function () { lastActivity = Date.now(); }, { passive: true });
  });
  setInterval(function () {
    if (S.isLocked() || !S.currentUser()) return;
    const mins = Number(S.state.settings.autoLockMinutes) || 10;
    if (Date.now() - lastActivity < mins * 60000) return;
    if (modal.open) modal.close();
    Promise.resolve(S.signOut()).then(function () { if (S.hasPassphrase()) return S.lock(); }).then(render);
  }, 20000);

  let lastViewed = null;

  function statusPill(p) {
    const map = { requested: ['Requested – not registered', 'badge-warn'], waiting: ['Awaiting assessment', 'badge-warn'], referred: ['Referred – not allotted', 'badge-warn'], discharged: ['Discharged', 'badge-muted'] };
    const s = map[p.status];
    return s ? ' <span class="badge ' + s[1] + '">' + s[0] + '</span>' : '';
  }

  /* Lesson plan / session report status for a session held by a student. */
  function courseworkPanel(a, p) {
    if (!isStudentCase(p)) return '';
    const u = me();
    const author = u.id === p.assignedTo;
    const docs = S.docsForPatient(p.id).filter(function (d) { return d.appointmentId === a.id; });
    const cell = function (type, allowed, wait) {
      const list = docs.filter(function (d) { return d.type === type; });
      if (list.length) return list.map(docChip).join(' ');
      if (author && allowed) return '<button class="btn btn-sm" data-action="new-doc" data-type="' + type + '" data-patient="' + p.id + '" data-appt="' + a.id + '">Write</button>';
      return '<span class="muted small">' + (allowed ? 'Not started' : wait) + '</span>';
    };
    return '<section class="card coursework"><div class="card-head"><h2>Coursework for this session</h2><span class="muted small">' + esc(userName(p.assignedTo)) + ' · supervisor ' + esc(firstName(p.supervisorId)) + '</span></div>' +
      '<div class="doc-row"><strong>Lesson plan</strong><div>' + cell('lesson-plan', true) + '</div></div>' +
      '<div class="doc-row"><strong>Session report</strong><div>' + cell('session-report', a.date <= L.todayISO(), 'After the session') + '</div></div></section>';
  }

  /* What the front desk sees of a patient: registration, departments, consent. No clinical record. */
  function deskRecord(p) {
    return '<section class="card"><h2>Registration</h2><dl class="kv">' +
      '<div><dt>Case code</dt><dd>' + esc(p.caseCode) + '</dd></div>' +
      '<div><dt>Registered</dt><dd>' + esc(p.registeredAt ? L.formatDate(String(p.registeredAt).slice(0, 10)) : '—') + '</dd></div>' +
      '<div><dt>Date of birth</dt><dd>' + esc(p.dob ? L.formatDate(p.dob) : '—') + '</dd></div>' +
      '<div><dt>Contact</dt><dd>' + esc([p.guardian, p.contact].filter(Boolean).join(' · ') || '—') + '</dd></div>' +
      '</dl><p class="small muted">Clinical notes, assessments and goals are visible to the clinical team only.</p></section>' + consentSection(p);
  }

  function recordTab(p) {
    const a = S.latestAssessment(p.id);
    const r = S.referralFor(p.id);
    const manage = canManage(p) && me().role !== 'diagnostician';
    return '<section class="card"><h2>Case</h2><dl class="kv">' +
      '<div><dt>Case code</dt><dd>' + esc(p.caseCode) + '</dd></div>' +
      '<div><dt>Status</dt><dd>' + esc({ registered: 'Registered with a department', waiting: 'Awaiting assessment', referred: 'Referred, not yet allotted', active: 'In therapy', discharged: 'Discharged ' + (p.dischargedAt ? L.formatDate(p.dischargedAt) : '') }[p.status] || p.status) + '</dd></div>' +
      '<div><dt>Clinician</dt><dd>' + esc(p.assignedTo ? userName(p.assignedTo) : '—') + '</dd></div>' +
      '<div><dt>Supervisor</dt><dd>' + esc(p.supervisorId ? userName(p.supervisorId) : '—') + '</dd></div>' +
      '<div><dt>Assessment</dt><dd>' + (a ? '<a href="#/assessment/' + a.id + '">' + esc(L.formatDate(a.date, { day: 'numeric', month: 'short', year: 'numeric' })) + ' · ' + esc(a.diagnosis || 'draft') + '</a> by ' + esc(userName(a.assessorId)) : '—') + '</dd></div>' +
      '<div><dt>Referral</dt><dd>' + (r ? esc(r.priority) + ', ' + esc(L.formatDate(r.at, { day: 'numeric', month: 'short' })) + (r.status === 'pending' ? ' – awaiting allotment' : ' – allotted') : '—') + '</dd></div>' +
      '</dl></section>' +
      consentSection(p) + lettersSection(p) +
      (manage ? '<section class="card"><h2>Data requests</h2><div class="actions wrap"><button class="btn" data-action="copy-record-one" data-id="' + p.id + '">Copy full record</button>' +
        '<button class="btn" data-action="discharge" data-id="' + p.id + '">' + (p.status === 'discharged' ? 'Reopen case' : 'Discharge') + '</button>' +
        (L.isOrgLead(me()) ? '<button class="btn btn-danger" data-action="erase" data-id="' + p.id + '">Erase record</button>' : '') + '</div></section>' : '');
  }
  ACTIONS['copy-record-one'] = function (el) {
    S.audit('Copied full record (access request)', el.dataset.id);
    copyText(JSON.stringify(S.patientRecord(el.dataset.id), null, 2));
  };

  /* ---------- sign-in ---------- */

  let pendingNotice = false;
  let lastInvite = null;

  /* Demo sign-in, grouped: the organisation (director, front desk), then each department's supervisor, clinicians, students. */
  function demoAccountsList(accounts) {
    const rank = { supervisor: 0, therapist: 1, diagnostician: 1, student: 2, admin: 3 };
    const groups = [], byDept = {};
    accounts.forEach(function (a) {
      const key = a.deptId || '';
      if (!byDept[key]) { byDept[key] = { name: key ? a.dept || 'Department' : 'Organisation', list: [] }; groups.push(byDept[key]); }
      byDept[key].list.push(a);
    });
    groups.sort(function (a, b) { return (a.name === 'Organisation' ? -1 : 0) - (b.name === 'Organisation' ? -1 : 0); });
    return '<div class="demo-accounts"><p class="small"><strong>Demo accounts</strong> · password <code>' + esc(S.demoPassword) + '</code> · choose anyone</p>' +
      groups.map(function (g, i) {
        g.list.sort(function (a, b) { return (rank[a.role] || 0) - (rank[b.role] || 0); });
        return '<details class="demo-group"' + (i < 3 ? ' open' : '') + '><summary>' + esc(g.name) + ' <span class="muted small">' + g.list.length + '</span></summary><ul class="small">' +
          g.list.map(function (u) {
            return '<li><button type="button" class="link" data-action="demo-login" data-login="' + esc(u.login) + '">' + esc(u.name) + '</button> <span class="muted">' + esc(u.title || u.role) + '</span></li>';
          }).join('') + '</ul></details>';
      }).join('') + '</div>';
  }

  function loginScreen() {
    const info = S.serverInfo();
    const accounts = S.isServer() ? info.demoAccounts : S.state.seeded && S.state.users.map(function (u) { return { login: u.email || u.name, name: u.name, role: u.role, deptId: u.deptId || '', dept: u.deptId ? deptName(u.deptId) : '', title: title(u) }; });
    const demo = !!accounts;
    return '<div class="lock"><form id="login-form" class="card lock-card">' +
      '<h1>Sign in to TJS</h1><p class="muted">Each person signs in with their own account and sees only the patients they need.</p>' +
      (S.isServer() ? '<p class="small muted">Connected to ' + esc(info.clinic || 'your clinic') + '\u2019s server at ' + esc(location.host) + (info.https ? '' : ' (use only inside the clinic VPN)') + '.</p>' : '') +
      '<label>Email or name<input name="login" id="login-name" autocomplete="username" required></label>' +
      '<label>Password<input type="password" name="pass" autocomplete="current-password"></label>' +
      '<p class="form-error" id="login-error" hidden></p>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Sign in</button></div>' +
      (demo ? demoAccountsList(accounts) : '<p class="muted small">Forgotten your password? Ask your clinical supervisor to reset it.</p>') +
      (S.isServer() ? '' : '<p class="small"><button type="button" class="link" data-action="choose-workspace" data-ws="' + (S.isDemo() ? 'clinic' : 'demo') + '">' + (S.isDemo() ? 'Go to my clinic (real data) ›' : 'Open the demo (fake data) ›') + '</button></p>') +
      '</form></div>';
  }

  function newPasswordScreen(u) {
    return '<div class="lock"><form id="newpw-form" class="card lock-card">' +
      '<h1>Choose your password</h1><p class="muted">Welcome, ' + esc(u.name) + '. Set a password only you know before continuing.</p>' +
      '<label>New password<input type="password" name="p1" minlength="8" autocomplete="new-password" required></label>' +
      '<label>Repeat password<input type="password" name="p2" minlength="8" autocomplete="new-password" required></label>' +
      '<p class="form-error" id="newpw-error" hidden></p>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Save and continue</button></div></form></div>';
  }

  /* Unread messages pop up after signing in. */
  function showNotices() {
    const u = S.currentUser();
    if (!u) return;
    const unread = S.inbox(u.id).filter(function (m) { return !m.read; });
    if (!unread.length) return;
    const dlg = document.getElementById('notice');
    if (dlg.open) return;
    dlg.innerHTML = '<form method="dialog" class="confirm-form"><header class="notice-head"><h2>You have ' + unread.length + ' new message' + (unread.length === 1 ? '' : 's') + '</h2>' +
      '<button class="btn btn-ghost" value="later" aria-label="Close">✕</button></header>' +
      '<ul class="notice-list">' + unread.slice(0, 5).map(function (m) {
        return '<li><span class="kind kind-' + esc(m.kind) + '">' + esc(KIND_LABEL[m.kind] || 'Message') + '</span> <strong>' + esc(m.subject) + '</strong><div class="muted small">' + esc(userName(m.from)) + ' · ' + esc(fmtStamp(m.at)) + '</div></li>';
      }).join('') + '</ul><div class="actions"><button class="btn" value="later">Later</button> <button class="btn btn-primary" value="open">Open inbox</button></div></form>';
    // One handler at a time; closes with ✕, Later, Escape or a click outside.
    dlg.onclose = function () { dlg.onclose = null; if (dlg.returnValue === 'open') go('#/inbox'); };
    dlg.onclick = function (ev) { if (ev.target === dlg) dlg.close('later'); };
    dlg.returnValue = '';
    dlg.showModal();
    const later = dlg.querySelector('.actions [value=later]');
    if (later) later.focus();
  }

  /* ---------- access for covering and observing ---------- */

  function grants() {
    const u = S.currentUser();
    const g = {};
    if (!u) return g;
    S.state.appointments.forEach(function (a) {
      if (a.coverBy === u.id || (a.observers || []).some(function (o) { return o.userId === u.id && o.status === 'accepted'; })) g[a.patientId] = true;
    });
    return g;
  }
  function observing(a, uid) { return (a.observers || []).some(function (o) { return o.userId === uid && o.status === 'accepted'; }); }
  function supervisorsFor(p) {
    if (p && p.supervisorId) return [p.supervisorId];
    return S.state.users.filter(function (u) { return u.role === 'supervisor'; }).map(function (u) { return u.id; });
  }
  function canRunSession(a, p) {
    const u = me();
    if (!canEditRec('appointments', a)) return false;
    return L.isDeptHead(u) || L.clinicianFor(a, p) === u.id || p.assignedTo === u.id;
  }

  function apptBadges(a, p) {
    const u = me();
    let h = '';
    if (a.checkedInAt) h += '<span class="badge badge-good">Arrived ' + esc(L.formatTime(a.checkedInTime || '')) + '</span>';
    if (a.coverNeeded) h += '<span class="badge badge-warn">Needs cover</span>';
    if (a.coverBy) h += '<span class="badge badge-info">' + (a.coverBy === u.id ? 'You are covering' : 'Cover: ' + esc(firstName(a.coverBy))) + '</span>';
    if (observing(a, u.id)) h += '<span class="badge">Observing</span>';
    if ((a.reschedules || []).length) h += '<span class="badge">Rescheduled</span>';
    return h + meetingBadge(a);
  }

  function countsLine(p) {
    // Sessions allotted are speech therapy's: other departments' sessions don't count against them.
    const slt = L.deptByDiscipline(S.state, 'slp');
    const c = L.sessionCounts(S.appointmentsFor(p.id).filter(function (a) { return !slt || L.apptDept(S.state, a) === slt; }), p.sessionsAllotted);
    return '<span class="counts"><strong>' + c.attended + '</strong> of ' + c.allotted + ' sessions attended' +
      (c.missed ? ' · <span class="bad">' + c.missed + ' did not attend</span>' : '') +
      (c.cancelled ? ' · ' + c.cancelled + ' cancelled' : '') +
      (c.rescheduled ? ' · ' + c.rescheduled + ' rescheduled' : '') +
      ' · ' + c.upcoming + ' booked</span>';
  }

  /* Visits to one department: no allotment, just how many came, were missed and are booked. */
  function visitCounts(a, p) {
    const d = apptDeptId(a);
    const c = L.sessionCounts(S.appointmentsFor(p.id).filter(function (x) { return apptDeptId(x) === d; }), 0);
    return '<span class="counts"><strong>' + c.attended + '</strong> ' + (c.attended === 1 ? 'visit' : 'visits') + ' attended' +
      (c.missed ? ' · <span class="bad">' + c.missed + ' did not attend</span>' : '') + ' · ' + c.upcoming + ' booked</span>';
  }

  /* ---------- session tools: attendance, reschedule, invite ---------- */

  function sessionTools(a, p) {
    const run = canRunSession(a, p);
    const obs = (a.observers || []);
    const st = a.status;
    let h = '<section class="card session-tools"><div class="st-row"><div>' + (apptVisit(a) ? visitCounts(a, p) : countsLine(p)) + '</div>' +
      (run ? '<div class="head-actions"><button class="btn btn-sm" data-action="reschedule" data-id="' + a.id + '">Reschedule</button>' +
        '<button class="btn btn-sm" data-action="invite" data-id="' + a.id + '">Invite to observe</button></div>' : '') + '</div>';
    if (run) {
      h += '<div class="st-row"><span class="meta-label">Attendance</span><div class="seg-toggle" role="group" aria-label="Attendance">' +
        [['attended', 'Attended'], ['missed', 'Did not attend'], ['cancelled', 'Cancelled'], ['scheduled', 'Not yet']].map(function (x) {
          return '<button class="' + (st === x[0] || (x[0] === 'attended' && st === 'completed') ? 'on' : '') + '" data-action="attend" data-id="' + a.id + '" data-status="' + x[0] + '">' + x[1] + '</button>';
        }).join('') + '</div></div>';
    }
    if (a.coverBy || a.coverNeeded) {
      h += '<p class="small">' + (a.coverBy ? 'Covered by <strong>' + esc(userName(a.coverBy)) + '</strong> while ' + esc(userName(p.assignedTo)) + ' is on leave.' : '<span class="badge badge-warn">Needs cover</span> ' + esc(userName(p.assignedTo)) + ' is on leave.') + '</p>';
    }
    if (obs.length) {
      h += '<p class="small"><span class="meta-label">Invited</span> ' + obs.map(function (o) {
        return esc(userName(o.userId)) + ' (' + esc(o.role.toLowerCase()) + ', ' + esc({ invited: 'awaiting reply', accepted: 'accepted', declined: 'declined' }[o.status]) + ')';
      }).join(' · ') + '</p>';
    }
    if ((a.reschedules || []).length) {
      h += '<details class="small"><summary>Rescheduled ' + a.reschedules.length + ' time' + (a.reschedules.length === 1 ? '' : 's') + '</summary><ul class="plain">' +
        a.reschedules.map(function (r) {
          return '<li>' + esc(L.formatDate(r.fromDate, { day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(r.fromTime)) + ' → ' + esc(L.formatDate(r.toDate, { day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(r.toTime)) +
            ' · by <strong>' + esc(r.by) + '</strong>' + (r.reason ? ' – ' + esc(r.reason) : '') + ' <span class="muted">(recorded by ' + esc(userName(r.userId)) + ')</span></li>';
        }).join('') + '</ul></details>';
    }
    return h + '</section>';
  }

  function rescheduleForm(id) {
    const a = S.appointment(id), p = S.patient(a.patientId);
    const u = me();
    const defBy = u.role === 'supervisor' ? 'Supervisor' : 'Clinician';
    openModal('Reschedule session',
      '<p class="small">' + esc(pseud(p)) + ' · now ' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(a.time)) + '</p>' +
      '<div class="grid-2"><label>New date<input type="date" name="date" required value="' + esc(a.date) + '"></label>' +
      '<label>New time<input type="time" name="time" required value="' + esc(a.time) + '"></label></div>' +
      '<label>Rescheduled by<select name="by">' + L.RESCHEDULED_BY.map(function (b) { return opt(b, b, b === defBy); }).join('') + '</select></label>' +
      '<label>Reason<input name="reason" required placeholder="e.g. child unwell, clinician in training, room unavailable"></label>' +
      '<p class="small muted">The supervisor is told about every reschedule.</p>',
      function (fd) {
        const entry = { at: new Date().toISOString(), userId: u.id, by: fd.get('by'), reason: fd.get('reason').trim(),
          fromDate: a.date, fromTime: a.time, toDate: fd.get('date'), toTime: fd.get('time') };
        a.reschedules = (a.reschedules || []).concat([entry]);
        a.date = entry.toDate; a.time = entry.toTime;
        if (a.status !== 'cancelled') a.status = 'scheduled';
        S.audit('Rescheduled session', p.id, entry.by + ': ' + entry.reason);
        S.send(supervisorsFor(p).filter(function (x) { return x !== u.id; }), {
          kind: 'reschedule', patientId: p.id, link: '#/session/' + a.id,
          subject: 'Session rescheduled by ' + entry.by + ' – ' + pseud(p),
          body: L.formatDate(entry.fromDate) + ' ' + L.formatTime(entry.fromTime) + ' → ' + L.formatDate(entry.toDate) + ' ' + L.formatTime(entry.toTime) + '\nReason: ' + entry.reason
        });
        toast('Session moved; supervisor informed');
      });
  }

  function inviteForm(id) {
    const a = S.appointment(id), p = S.patient(a.patientId);
    const u = me();
    const taken = (a.observers || []).map(function (o) { return o.userId; }).concat([u.id, L.clinicianFor(a, p)]);
    const people = S.state.users.filter(function (x) { return x.role !== 'diagnostician' && taken.indexOf(x.id) < 0; });
    const form = openModal('Invite to this session',
      '<p class="small">' + esc(pseud(p)) + ' · ' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(a.time)) + '</p>' +
      (people.length ? '<label>Invite<select name="who" required>' + opt('', 'Choose…') + people.map(function (x) { return opt(x.id, x.name + ' – ' + title(x)); }).join('') + '</select></label>' +
        '<label>As<select name="role">' + ['Observe', 'Co-treat', 'Supervise'].map(function (r) { return opt(r, r); }).join('') + '</select></label>' +
        '<label>Message<textarea name="note" rows="2" placeholder="What would you like them to look at?"></textarea></label>' +
        '<p class="small muted">If they accept, they can open this patient\'s record for the session.</p>' : '<p class="muted">Everyone has already been invited.</p>'),
      function (fd) {
        if (!fd.get('who')) return false;
        a.observers = (a.observers || []).concat([{ userId: fd.get('who'), role: fd.get('role'), status: 'invited', by: u.id }]);
        S.send(fd.get('who'), {
          kind: 'invite', apptId: a.id, patientId: p.id, link: '#/session/' + a.id,
          subject: 'Invitation to ' + fd.get('role').toLowerCase() + ' – ' + pseud(p) + ', ' + L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.formatTime(a.time),
          body: fd.get('note').trim() || 'Would you join this session?'
        });
        S.audit('Invited ' + userName(fd.get('who')) + ' to ' + fd.get('role').toLowerCase(), p.id);
        toast('Invitation sent');
      });
    form.querySelector('[type=submit]').textContent = 'Send invitation';
  }

  /* ---------- inbox ---------- */

  const KIND_LABEL = { review: 'Review', submitted: 'To review', referral: 'Referral', allotted: 'New case', leave: 'Leave', cover: 'Cover', reschedule: 'Reschedule', invite: 'Invitation', attendance: 'Attendance', note: 'Message' };

  function viewInbox(id) {
    const u = me();
    const list = S.inbox(u.id);
    let html = '<header class="page-head"><div><h1>Inbox</h1><p class="muted">' + S.unread(u.id) + ' unread</p></div>' +
      '<div class="head-actions"><a class="btn" href="#/files-to-file">Files to file (' + unfiled().length + ')</a><button class="btn btn-primary" data-action="compose">New message</button></div></header>';
    if (id) {
      const m = list.find(function (x) { return x.id === id; });
      if (!m) return html + '<div class="empty"><p>Message not found.</p></div>';
      if (!m.read) { m.read = true; S.save(); }
      const a = m.apptId && S.appointment(m.apptId);
      const mine = a && (a.observers || []).find(function (o) { return o.userId === u.id; });
      html = '<a class="back" href="#/inbox">‹ Inbox</a><article class="card message"><div class="card-head"><div><span class="kind kind-' + esc(m.kind) + '">' + esc(KIND_LABEL[m.kind] || 'Message') + '</span>' +
        '<h1 class="msg-subject">' + esc(m.subject) + '</h1><p class="muted small">From ' + esc(userName(m.from)) + ' · ' + esc(fmtStamp(m.at)) + '</p></div></div>' +
        '<p class="pre">' + esc(m.body) + '</p><div class="actions wrap">' +
        (m.kind === 'invite' && mine && mine.status === 'invited' ? '<button class="btn btn-primary" data-action="invite-reply" data-appt="' + a.id + '" data-answer="accepted">Accept</button><button class="btn" data-action="invite-reply" data-appt="' + a.id + '" data-answer="declined">Decline</button>' : '') +
        (mine && mine.status !== 'invited' ? '<span class="badge">' + (mine.status === 'accepted' ? 'You accepted' : 'You declined') + '</span>' : '') +
        (m.link && (m.kind !== 'invite' || (mine && mine.status === 'accepted')) ? '<a class="btn btn-primary" href="' + esc(m.link) + '">Open</a>' : '') +
        (m.from ? '<button class="btn" data-action="compose" data-to="' + esc(m.from) + '" data-subject="' + esc('Re: ' + m.subject) + '">Reply</button>' : '') +
        '</div></article>';
      return html;
    }
    if (!list.length) return html + '<div class="empty"><p>No messages yet.</p></div>';
    return html + '<ul class="list inbox">' + list.map(function (m) {
      return '<li><a class="row' + (m.read ? '' : ' unread') + '" href="#/inbox/' + m.id + '"><div class="msg-main"><span class="kind kind-' + esc(m.kind) + '">' + esc(KIND_LABEL[m.kind] || 'Message') + '</span> ' +
        '<strong>' + esc(m.subject) + '</strong><div class="muted small msg-preview">' + esc(userName(m.from)) + ' – ' + esc((m.body || '').split('\n')[0]) + '</div></div>' +
        '<span class="muted small nowrap">' + esc(fmtStamp(m.at)) + '</span></a></li>';
    }).join('') + '</ul>';
  }

  function composeForm(to, subject) {
    const u = me();
    openModal('New message',
      '<label>To<select name="to" required>' + opt('', 'Choose…') + S.state.users.filter(function (x) { return x.id !== u.id; })
        .map(function (x) { return opt(x.id, x.name + ' – ' + title(x), x.id === to); }).join('') + '</select></label>' +
      '<label>Subject<input name="subject" required value="' + esc(subject || '') + '"></label>' +
      '<label>Message<textarea name="body" rows="5" required></textarea></label>' +
      '<p class="small muted">Refer to patients by case code and initials only.</p>',
      function (fd) {
        S.send(fd.get('to'), { kind: 'note', subject: fd.get('subject').trim(), body: fd.get('body').trim() });
        toast('Message sent');
      });
    modal.querySelector('[type=submit]').textContent = 'Send';
  }

  /* ---------- leave & cover ---------- */

  const LEAVE_REASONS = ['Annual leave', 'Sick leave', 'Study / exam', 'Conference / training', 'Placement elsewhere', 'Other'];

  function coverCtx(awayId) {
    return { users: S.state.users, patientsById: S.byId(S.state.patients), appts: S.state.appointments, leaves: S.state.leave, awayId: awayId };
  }

  function viewLeave() {
    const u = me(), st = S.state;
    const isSup = u.role === 'supervisor';
    const lead = L.isOrgLead(u);
    const to = L.leaveApprovers(st, u).map(userName).join(', ') || 'the director';
    let html = '<header class="page-head"><div><p class="eyebrow">' + esc(u.deptId ? deptName(u.deptId) : 'Organisation') + '</p><h1>Leave &amp; cover</h1><p class="muted">' +
      (lead ? 'Leave requests from department supervisors' : isSup ? 'Leave in your department, and cover from your own team' : 'Ask ' + esc(to) + ' for leave; cover comes from your department') + '</p></div></header>';
    if (lead) {
      const reqs = st.leave.filter(function (l) { return L.handlesLeaveOf(st, u, l.userId); }).sort(function (a, b) { return (a.status !== 'requested') - (b.status !== 'requested') || a.from.localeCompare(b.from); });
      return html + '<h2>Supervisors\u2019 leave</h2>' + (reqs.length ? reqs.map(function (l) {
        return '<article class="card"><div class="card-head"><div><strong>' + esc(userName(l.userId)) + '</strong> · ' + esc(title(S.user(l.userId))) + '<div class="muted small">' +
          esc(L.formatDate(l.from, { weekday: 'short', day: 'numeric', month: 'short' })) + (l.to !== l.from ? ' – ' + esc(L.formatDate(l.to, { weekday: 'short', day: 'numeric', month: 'short' })) : '') + ' · ' + esc(l.reason) + (l.note ? ' · ' + esc(l.note) : '') + '</div></div>' +
          (l.status === 'approved' ? '<span class="badge badge-good">Approved</span>' : l.status === 'declined' ? '<span class="badge badge-muted">Declined</span>'
            : '<div class="head-actions"><button class="btn btn-sm btn-primary" data-action="leave-answer" data-id="' + l.id + '" data-answer="approved">Approve</button><button class="btn btn-sm" data-action="leave-answer" data-id="' + l.id + '" data-answer="declined">Decline</button></div>') +
          '</div><p class="small muted">Cover for their sessions is arranged inside their department.</p></article>';
      }).join('') : '<div class="empty"><p>No leave requests from supervisors.</p></div>');
    }
    if (isSup) {
      html += '<form class="card" id="autocover-form"><label class="check"><input type="checkbox" name="autoCover"' + (st.settings.autoCover ? ' checked' : '') + '> ' +
        'Assign cover automatically as soon as you approve leave (free colleagues in the same department with the lightest day; students only with patient consent)</label>' +
        '<div class="actions"><button class="btn btn-sm" type="submit">Save</button></div></form>';
      const reqs = st.leave.filter(function (l) { return L.handlesLeaveOf(st, u, l.userId) || (l.userId === u.id && l.status !== 'requested' && l.status !== 'declined'); })
        .sort(function (a, b) { return (a.status === 'covered') - (b.status === 'covered') || a.from.localeCompare(b.from); });
      html += '<h2>Requests to you</h2>' + (reqs.length ? reqs.map(function (l) { return leaveCard(l, true); }).join('') : '<div class="empty"><p>No leave requests.</p></div>');
    }
    html += '<form id="leave-form" class="card"><h2>Request leave</h2><p class="small muted">Goes to ' + esc(to) + '.</p><div class="grid-3">' +
      '<label>From<input type="date" name="from" required value="' + L.addDays(L.todayISO(), 1) + '"></label>' +
      '<label>To<input type="date" name="to" required value="' + L.addDays(L.todayISO(), 1) + '"></label>' +
      '<label>Reason<select name="reason">' + LEAVE_REASONS.map(function (r) { return opt(r, r); }).join('') + '</select></label></div>' +
      '<label>Note for your supervisor<input name="note" placeholder="Optional"></label>' +
      '<div id="leave-preview">' + leavePreview(L.addDays(L.todayISO(), 1), L.addDays(L.todayISO(), 1)) + '</div>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Send request</button></div></form>';
    const mine = st.leave.filter(function (l) { return l.userId === u.id; }).sort(function (a, b) { return b.from.localeCompare(a.from); });
    if (mine.length) html += '<h2>Your leave</h2>' + mine.map(function (l) { return leaveCard(l, false); }).join('');
    return html;
  }

  function leavePreview(from, to) {
    const u = me();
    if (!from || !to || to < from) return '<p class="small muted">Choose the dates you will be away.</p>';
    const list = L.sessionsFor(u.id, S.state.appointments, S.byId(S.state.patients), from, to);
    if (!list.length) return '<p class="small muted">You have no ' + unitWord() + 's in these dates.</p>';
    return '<p class="small"><strong>' + units(list.length) + ' will need cover:</strong></p><ul class="plain needs-cover">' + list.map(function (a) {
      const p = S.patient(a.patientId);
      return '<li>' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(a.time)) + ' · ' + esc(nm(p)) + ' ' + caseTag(p) + '</li>';
    }).join('') + '</ul>';
  }

  function leaveStatusBadge(l, open) {
    if (l.status === 'requested') return '<span class="badge badge-warn">Waiting for approval</span>';
    if (l.status === 'declined') return '<span class="badge badge-muted">Declined</span>';
    return open ? '<span class="badge badge-warn">Approved · ' + open + ' need' + (open === 1 ? 's' : '') + ' cover</span>' : '<span class="badge badge-good">Approved · covered</span>';
  }
  function leaveCard(l, manage) {
    const appts = l.apptIds.map(function (id) { return S.appointment(id); }).filter(Boolean);
    const open = appts.filter(function (a) { return !a.coverBy; }).length;
    const ctx = coverCtx(l.userId);
    const approved = l.status === 'approved' || l.status === 'covered';
    if (manage && l.status === 'requested' && L.handlesLeaveOf(S.state, me(), l.userId)) {
      return '<article class="card leave-card"><div class="card-head"><div><strong>' + esc(userName(l.userId)) + '</strong> · ' + esc(title(S.user(l.userId))) + '<div class="muted small">' +
        esc(L.formatDate(l.from, { weekday: 'short', day: 'numeric', month: 'short' })) + (l.to !== l.from ? ' – ' + esc(L.formatDate(l.to, { weekday: 'short', day: 'numeric', month: 'short' })) : '') + ' · ' + esc(l.reason) + (l.note ? ' · ' + esc(l.note) : '') +
        ' · ' + appts.length + ' session' + (appts.length === 1 ? '' : 's') + ' in these dates</div></div>' +
        '<div class="head-actions"><button class="btn btn-sm btn-primary" data-action="leave-answer" data-id="' + l.id + '" data-answer="approved">Approve</button>' +
        '<button class="btn btn-sm" data-action="leave-answer" data-id="' + l.id + '" data-answer="declined">Decline</button></div></div></article>';
    }
    if (!approved) manage = false;
    return '<article class="card leave-card"><div class="card-head"><div><strong>' + esc(userName(l.userId)) + '</strong> · ' +
      esc(L.formatDate(l.from, { weekday: 'short', day: 'numeric', month: 'short' })) + (l.to !== l.from ? ' – ' + esc(L.formatDate(l.to, { weekday: 'short', day: 'numeric', month: 'short' })) : '') +
      '<div class="muted small">' + esc(l.reason) + (l.note ? ' · ' + esc(l.note) : '') + '</div></div>' +
      leaveStatusBadge(l, open) + '</div>' +
      (appts.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Booked</th><th>Patient</th><th>Cover</th></tr></thead><tbody>' + appts.map(function (a) {
        const p = S.patient(a.patientId);
        let cover;
        if (manage) {
          const cands = L.coverCandidates(a, ctx);
          if (a.coverBy && !cands.some(function (c) { return c.id === a.coverBy; })) cands.unshift(S.user(a.coverBy));
          cover = '<select class="cover-select" data-appt="' + a.id + '" data-leave="' + l.id + '" aria-label="Cover clinician">' + opt('', a.coverBy ? 'Remove cover' : 'Choose cover…') +
            cands.map(function (c, i) { return opt(c.id, c.name + ' – ' + title(c) + (i === 0 && !a.coverBy ? ' (suggested)' : ''), c.id === a.coverBy); }).join('') + '</select>' +
            (cands.length ? '' : '<div class="small bad">No one is free at this time.</div>');
        } else cover = a.coverBy ? esc(userName(a.coverBy)) : l.status === 'declined' ? '<span class="muted">—</span>' : '<span class="badge badge-warn">' + (approved ? 'Cover being arranged' : 'Waiting for approval') + '</span>';
        return '<tr class="' + (a.coverBy ? '' : 'row-warn') + '"><td class="nowrap"><a href="#/session/' + a.id + '">' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(a.time)) + '</a></td>' +
          '<td>' + esc(manage ? nm(p) : pseud(p)) + ' ' + caseTag(p) + '</td><td>' + cover + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="small muted">Nothing booked in these dates.</p>') +
      (manage && open && approved ? '<div class="actions"><button class="btn btn-primary btn-sm" data-action="auto-cover" data-id="' + l.id + '">Auto-assign cover</button></div>' : '') +
      '</article>';
  }

  function setCover(a, uid, leave) {
    const p = S.patient(a.patientId);
    a.coverBy = uid || null;
    a.coverNeeded = !uid;
    if (uid) {
      S.send(uid, { kind: 'cover', patientId: p.id, apptId: a.id, link: '#/session/' + a.id,
        subject: 'You are covering ' + pseud(p) + ' – ' + L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.formatTime(a.time),
        body: userName(p.assignedTo) + ' is on leave. The session plan, goals and materials are in the session page.' });
      S.audit('Assigned cover', p.id, 'to ' + userName(uid));
    }
    const all = leave.apptIds.map(function (id) { return S.appointment(id); }).filter(Boolean);
    const done = all.every(function (x) { return x.coverBy; });
    if (done && leave.status !== 'covered') {
      leave.status = 'covered';
      S.send(leave.userId, { kind: 'cover', link: '#/leave', subject: 'Cover arranged for your leave',
        body: all.map(function (x) { return L.formatDate(x.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.formatTime(x.time) + ' – ' + userName(x.coverBy); }).join('\n') });
    } else if (!done) leave.status = 'approved';
    S.save();
  }

  function autoCover(leave) {
    let n = 0;
    leave.apptIds.forEach(function (id) {
      const a = S.appointment(id);
      if (!a || a.coverBy) return;
      const who = L.pickCover(a, coverCtx(leave.userId));
      if (who) { setCover(a, who.id, leave); n++; }
    });
    return n;
  }

  /* ---------- people: invite & reset ---------- */

  function tempPassword() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const r = crypto.getRandomValues(new Uint8Array(10));
    return Array.prototype.map.call(r, function (x) { return chars[x % chars.length]; }).join('');
  }

  const JOB_LABELS = { registers: 'Registers patients', bills: 'Bills', hr: 'HR' };
  function jobChips(x) {
    return Object.keys(JOB_LABELS).filter(function (k) { return x[k]; }).map(function (k) { return ' <span class="chip">' + JOB_LABELS[k] + '</span>'; }).join('') + (x.id === S.state.settings.deputyApproverId ? ' <span class="chip">Deputy approver</span>' : '');
  }
  ACTIONS['user-jobs'] = function (el) {
    const x = S.user(el.dataset.id);
    const offer = Object.keys(JOB_LABELS).filter(function (k) { return !(k === 'registers' && (x.role === 'admin' || x.role === 'manager' || x.role === 'hr')) && !(k === 'hr' && x.role === 'hr') && !(k === 'bills' && x.role === 'admin'); });
    openModal('Jobs – ' + x.name, '<p class="small muted">' + esc(title(x)) + '. Extra jobs on the same account.</p>' + offer.map(function (k) { return '<label class="check"><input type="checkbox" name="' + k + '"' + (x[k] ? ' checked' : '') + '> ' + JOB_LABELS[k] + '</label>'; }).join(''),
      function (fd) {
        const v = {};
        offer.forEach(function (k) { v[k] = !!fd.get(k); });
        S.upsert('users', Object.assign({}, x, v));
        S.audit('Changed jobs', null, x.name + ': ' + offer.filter(function (k) { return v[k]; }).map(function (k) { return JOB_LABELS[k]; }).join(', '));
      });
  };
  function peopleSection() {
    const st = S.state, u = me();
    let html = '<section class="card"><h2>People &amp; sign-in</h2>';
    if (lastInvite) {
      html += '<div class="callout"><strong>Sign-in details for ' + esc(lastInvite.name) + '</strong><span>Email: <code>' + esc(lastInvite.email) + '</code> · Temporary password: <code>' + esc(lastInvite.pass) + '</code></span>' +
        '<span class="small muted">Share these in person or through your organisation\'s secure channel. They must choose a new password when they first sign in. This is shown only once.</span></div>';
      lastInvite = null;
    }
    const lead = L.runsAdmin(u), all = lead || L.isOrgLead(u), d = S.dept(u.deptId);
    // The Administrator and the director see everyone; a supervisor sees and manages their own department.
    const people = st.users.filter(function (x) { return all || x.deptId === u.deptId; });
    html += '<ul class="list flat">' + people.map(function (x) {
      const n = st.patients.filter(function (p) { return p.assignedTo === x.id; }).length + st.episodes.filter(function (e) { return e.assignedTo === x.id && e.status === 'active'; }).length;
      const may = x.id !== u.id && L.canManageAccount(u, x);
      return '<li><div class="row"><div><strong>' + esc(x.name) + '</strong><div class="muted small">' + esc(title(x)) + ' · ' + esc(x.deptId ? deptName(x.deptId) : x.role === 'supervisor' ? 'Whole organisation' : 'No department') + (multiBranch() ? ' · ' + esc(L.userBranchIds(x).map(branchName).join(' + ') || 'All branches') : '') + (x.year ? ' · ' + esc(x.year) : '') + (x.email ? ' · ' + esc(x.email) : '') + ' · ' + n + ' cases' + jobChips(x) +
        (x.pending ? ' · <span class="badge badge-warn">Waiting for the director\u2019s approval</span>' : x.mustChange ? ' · <span class="badge badge-warn">Invited</span>' : '') + '</div></div><div class="head-actions">' +
        (lead && (['admin', 'manager', 'hr'].indexOf(x.role) < 0 || multiBranch()) && L.canManageAccount(u, x) ? '<button class="btn btn-sm btn-ghost" data-action="user-dept" data-id="' + x.id + '">' + (multiBranch() ? 'Department & branch' : 'Department') + '</button>' : '') +
        (lead && x.id !== u.id && !L.isOrgLead(x) && ['student'].indexOf(x.role) < 0 && L.canManageAccount(u, x) ? '<button class="btn btn-sm btn-ghost" data-action="user-jobs" data-id="' + x.id + '">Jobs</button>' : '') +
        (L.seesHr(u) ? '<a class="btn btn-sm btn-ghost" href="#/staff/' + x.id + '">Staff file</a>' : '') +
        (may ? '<button class="btn btn-sm btn-ghost" data-action="reset-pw" data-id="' + x.id + '">Reset password</button>' : '') +
        (may && !n ? '<button class="btn btn-sm btn-ghost" data-action="remove-user" data-id="' + x.id + '">Remove</button>' : '') + '</div></div></li>';
    }).join('') + '</ul>';
    const roles = lead ? Object.keys(L.ROLES) : [d && d.discipline === 'slp-dx' ? 'diagnostician' : 'therapist'].concat(d && d.discipline === 'medical' ? [] : ['student']);
    const roleLabel = function (k) { return lead ? L.ROLES[k].label : title({ role: k, deptId: u.deptId }); };
    html += '<form id="user-form" class="add-user"><h3>' + (lead ? 'Add someone' : 'Add someone to ' + esc(d ? d.name : 'your department')) + '</h3><div class="grid-4"><label>Name<input name="name" required></label>' +
      '<label>Email<input type="email" name="email" required></label>' +
      '<label>Role<select name="role">' + roles.map(function (k) { return opt(k, roleLabel(k), k === roles[0]); }).join('') + '</select></label>' +
      '<label>Year / group<input name="year" placeholder="Students, e.g. Year 3"></label></div>' +
      (lead ? '<label>Department<select name="dept">' + opt('', 'None / whole organisation') + S.departments().map(function (x) { return opt(x.id, x.name); }).join('') + '</select></label>' : '<input type="hidden" name="dept" value="' + esc(u.deptId) + '">') +
      (multiBranch() ? '<label>Home branch<select name="branch">' + opt('', 'All branches') + S.branches().map(function (b) { return opt(b.id, b.name, b.id === (u.branchId || '')); }).join('') + '</select></label>' : '') +
      '<div class="actions"><button class="btn" type="submit">' + (L.needsApproval(u, S.state.settings) ? 'Create account and ask the director' : 'Create account') + '</button></div>' +
      (L.needsApproval(u, S.state.settings) ? '<p class="small muted">The account can sign in once the director approves it (Approvals).</p>' : '') + '</form></section>';
    if (!lead && !L.isDeptHead(u)) html = html.replace(/<form id="user-form"[\s\S]*<\/form>/, '');
    return html;
  }

  /* ---------- extra actions & forms ---------- */

  Object.assign(ACTIONS, {
    'demo-login': function (el) { document.getElementById('login-name').value = el.dataset.login; document.querySelector('#login-form [name=pass]').value = S.demoPassword; },
    'sign-out': function () {
      const st = clockState();
      if ((st === 'in' || st === 'break') && !ACTIONS['sign-out'].asked) {
        choose('Also time out now (' + L.formatTime(nowHM()) + ')?', [['cancel', 'Cancel'], ['no', 'Just sign out'], ['yes', 'Time out and sign out', true]]).then(function (v) {
          if (v === 'yes') clockOut();
          if (v === 'yes' || v === 'no') { ACTIONS['sign-out'].asked = true; ACTIONS['sign-out'](); ACTIONS['sign-out'].asked = false; }
        });
        return;
      }
      document.querySelectorAll('details.me-menu[open]').forEach(function (d) { d.open = false; });
      route = '#/'; lastViewed = null; mailStatus = null;
      // Reset the address too, so the next person's first link always navigates.
      try { history.replaceState(null, '', '#/'); } catch (e) { /* sandboxed frame */ }
      Promise.resolve(S.signOut()).then(render);
    },
    'reconnect': function () { S.reconnect().then(render); render(); },
    'compose': function (el) { composeForm(el.dataset.to, el.dataset.subject); },
    'reschedule': function (el) { rescheduleForm(el.dataset.id); },
    'invite': function (el) { inviteForm(el.dataset.id); },
    'attend': function (el) {
      const a = S.appointment(el.dataset.id), p = S.patient(a.patientId);
      a.status = el.dataset.status;
      S.audit('Marked ' + ({ attended: 'attended', missed: 'did not attend', cancelled: 'cancelled', scheduled: 'not yet held' }[a.status]), p.id);
      if (a.status === 'missed') {
        S.send(supervisorsFor(p).filter(function (x) { return x !== me().id; }), { kind: 'attendance', patientId: p.id, link: '#/session/' + a.id,
          subject: 'Did not attend – ' + pseud(p) + ', ' + L.formatDate(a.date, { day: 'numeric', month: 'short' }), body: 'Marked by ' + me().name + '.' });
      }
      render();
    },
    'invite-reply': function (el) {
      const a = S.appointment(el.dataset.appt), p = S.patient(a.patientId);
      const o = a.observers.find(function (x) { return x.userId === me().id; });
      o.status = el.dataset.answer;
      S.send(o.by, { kind: 'invite', patientId: p.id, link: '#/session/' + a.id,
        subject: me().name + ' ' + o.status + ' your invitation – ' + pseud(p), body: o.role + ' · ' + L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.formatTime(a.time) });
      S.audit((o.status === 'accepted' ? 'Accepted' : 'Declined') + ' invitation to ' + o.role.toLowerCase(), p.id);
      toast(o.status === 'accepted' ? 'Accepted – the session is on your schedule' : 'Declined');
      render();
    },
    'auto-cover': function (el) {
      const l = S.state.leave.find(function (x) { return x.id === el.dataset.id; });
      const n = autoCover(l);
      toast(n ? 'Cover assigned for ' + n + ' session' + (n === 1 ? '' : 's') : 'No one is free for the remaining sessions');
      render();
    },
    'reset-pw': function (el) {
      const x = S.user(el.dataset.id), pass = tempPassword();
      S.setPassword(x.id, pass, true).then(function () {
        S.audit('Reset password', null, x.name);
        lastInvite = { name: x.name, email: x.email || x.name, pass: pass };
        render();
      });
    }
  });

  Object.assign(SUBMITS, {
    'login-form': function (form) {
      const err = document.getElementById('login-error');
      S.signIn(form.querySelector('[name=login]').value, form.querySelector('[name=pass]').value).then(function () {
        lastActivity = Date.now(); lastViewed = null; route = '#/';
        noteSignIn(me().id);
        render();
        // Signing in is not timing in: ask once a day, then show unread messages.
        promptClockIn().then(function () { showNotices(); });
      }, function (e) { err.textContent = e.message; err.hidden = false; });
    },
    'newpw-form': function (form) {
      const a = form.querySelector('[name=p1]').value, b = form.querySelector('[name=p2]').value;
      const err = document.getElementById('newpw-error');
      if (a !== b) { err.textContent = 'The passwords don\'t match.'; err.hidden = false; return; }
      S.setPassword(me().id, a, false).then(function () { S.audit('Set own password'); pendingNotice = true; render(); });
    },
    'user-form': function (form) {
      const v = function (n) { return form.querySelector('[name=' + n + ']').value.trim(); };
      if (S.state.users.some(function (x) { return (x.email || '').toLowerCase() === v('email').toLowerCase(); })) { toast('Someone already uses that email.'); return; }
      const dsel = form.querySelector('[name=dept]');
      const bsel = form.querySelector('[name=branch]');
      const noDept = ['admin', 'hr', 'manager'].indexOf(v('role')) >= 0;
      const ask = L.needsApproval(me(), S.state.settings);
      const x = S.upsert('users', Object.assign({ name: v('name'), email: v('email'), role: v('role'), year: v('year'), deptId: noDept || !dsel ? '' : dsel.value, branchId: bsel ? bsel.value : '' }, ask ? { pending: true } : {}));
      if (ask) askApproval('staff', x.id, x.name + ' · ' + title(x) + (x.deptId ? ' · ' + deptName(x.deptId) : ''), '');
      const pass = tempPassword();
      S.setPassword(x.id, pass, true).then(function () {
        S.audit(ask ? 'Created account (waiting for approval)' : 'Created account', null, x.name);
        lastInvite = { name: x.name, email: x.email, pass: pass };
        render();
      });
    },
    'leave-form': function (form) {
      const u = me();
      const v = function (n) { return form.querySelector('[name=' + n + ']').value.trim(); };
      if (v('to') < v('from')) { toast('The end date is before the start date.'); return; }
      const appts = L.sessionsFor(u.id, S.state.appointments, S.byId(S.state.patients), v('from'), v('to'));
      const l = S.upsert('leave', { userId: u.id, from: v('from'), to: v('to'), reason: v('reason'), note: v('note'), status: 'requested', createdAt: new Date().toISOString(), apptIds: appts.map(function (a) { return a.id; }) });
      S.audit('Requested leave', null, v('from') + ' to ' + v('to'));
      const sups = L.leaveApprovers(S.state, u);
      S.send(sups, { kind: 'leave', link: '#/leave', subject: 'Leave request – ' + u.name + ', ' + L.formatDate(l.from, { weekday: 'short', day: 'numeric', month: 'short' }) + (l.to !== l.from ? ' to ' + L.formatDate(l.to, { weekday: 'short', day: 'numeric', month: 'short' }) : ''),
        body: l.reason + (l.note ? ' – ' + l.note : '') + '\n' + appts.length + ' session' + (appts.length === 1 ? '' : 's') + ' would need cover. Approve or decline it under Leave.' });
      toast(appts.length ? 'Sent to your supervisor – ' + appts.length + ' session' + (appts.length === 1 ? '' : 's') + ' flagged for cover' : 'Leave recorded');
      render();
    },
    'autocover-form': function (form) {
      S.state.settings.autoCover = form.querySelector('[name=autoCover]').checked;
      S.save(); toast('Saved');
    }
  });

  document.addEventListener('change', function (ev) {
    const t = ev.target;
    if (t.classList.contains('cover-select')) {
      const l = S.state.leave.find(function (x) { return x.id === t.dataset.leave; });
      setCover(S.appointment(t.dataset.appt), t.value, l);
      toast(t.value ? 'Cover assigned to ' + userName(t.value) : 'Cover removed');
      render();
    }
    if (t.id === 'dept-switch') { go(deptHash(t.value, 'in')); return; }
    if (t.id === 'branch-view') { setBranchView(t.value); render(); return; }
    if (t.id === 'currency-pick') { S.state.settings.currency = t.value; S.save(); S.audit('Changed currency', null, t.value); render(); return; }
    if (t.id === 'appt-dept') { const r0 = parseHash(); go('#/appointments?date=' + (r0.params.date || L.todayISO()) + (t.value ? '&dept=' + t.value : '')); return; }
    if (t.name === 'region' && t.closest('#settings-form')) document.getElementById('org-duties').innerHTML = orgDuties(t.value);
    if (t.closest('#leave-form') && (t.name === 'from' || t.name === 'to')) {
      const f = t.closest('#leave-form');
      document.getElementById('leave-preview').innerHTML = leavePreview(f.querySelector('[name=from]').value, f.querySelector('[name=to]').value);
    }
  });

  /* ---------- appointment reminders (SMS or WhatsApp Business) ---------- */

  function msgSettings() { return S.state.settings.messaging; }

  function reminderFields(p) {
    const r = p.reminders || { channel: 'default' };
    const ms = msgSettings();
    const clinicLabel = ms.channel === 'both' ? 'Clinic default (' + L.CHANNELS[ms.defaultChannel] + ')' : 'Clinic default (' + L.CHANNELS[ms.channel] + ')';
    const choices = [['default', clinicLabel]].concat(ms.channel === 'both' ? [['sms', 'SMS'], ['whatsapp', 'WhatsApp Business']] : []).concat([['none', 'No reminders']]);
    return '<fieldset class="pick consent"><legend>Appointment reminders</legend>' +
      '<div class="grid-2"><label>Mobile number<input type="tel" name="r_phone" placeholder="+91 98xxx xxxxx" value="' + esc(r.phone || '') + '"></label>' +
      '<label>Send by<select name="r_channel">' + choices.map(function (c) { return opt(c[0], c[1], (r.channel || 'default') === c[0]); }).join('') + '</select></label></div>' +
      (ms.channel !== 'both' ? '<p class="small muted">Your clinic sends reminders by ' + esc(L.CHANNELS[ms.channel]) + ' only. A supervisor can allow both in Privacy &amp; settings.</p>' : '') +
      '<p class="small">' + (r.optIn ? '✓ Agreed to reminders ' + esc(fmtStamp(r.optInAt)) : 'No agreement to reminders yet') + ' <span class="muted">– recorded with consent, not here.</span></p>' +
      '<p class="small muted">Reminders contain only the clinic name, date, time and a link – never names or health details.</p></fieldset>';
  }

  function readReminderFields(fd, p) {
    const old = p.reminders || {};
    return { phone: (fd.get('r_phone') || '').trim(), channel: fd.get('r_channel') || 'default', optIn: !!old.optIn, optInAt: old.optInAt || '', optInBy: old.optInBy || '' };
  }

  function reminderLine(p) {
    const pick = L.reminderChannel(p, msgSettings());
    return '<span class="meta-label">Reminders</span> ' + (pick.channel ? '<span class="chan chan-' + pick.channel + '">' + esc(L.CHANNELS[pick.channel]) + '</span> to ' + esc(L.maskPhone(p.reminders.phone)) +
      ' · opted in ' + esc(fmtStamp(p.reminders.optInAt)) : '<span class="muted">' + esc(pick.reason) + '</span>');
  }

  function reportTabs(current, date) {
    return '<nav class="tabs"><a class="tab' + (current === 'reports' ? ' active' : '') + '" href="#/reports?date=' + date + '">Family reports</a>' +
      '<a class="tab' + (current === 'reminders' ? ' active' : '') + '" href="#/reports?tab=reminders&date=' + date + '">Appointment reminders</a></nav>';
  }

  function reminderText(a, channel) {
    const ms = msgSettings();
    return L.fillTemplate(channel === 'whatsapp' ? ms.waTemplate : ms.smsTemplate, {
      clinic: ms.clinicName, day: L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }), date: L.formatDate(a.date, { day: 'numeric', month: 'short', year: 'numeric' }),
      time: L.formatTime(a.time), link: ms.portalLink, meeting: a.meetingUrl || ''
    });
  }

  function viewReminders(params) {
    const date = params.date || L.addDays(L.todayISO(), 1);
    const ms = msgSettings();
    const appts = visibleAppts(S.appointmentsOn(date)).filter(function (a) { return a.status === 'scheduled' && S.patient(a.patientId); });
    const rows = appts.map(function (a) {
      const p = S.patient(a.patientId);
      const pick = L.reminderChannel(p, ms);
      const rec = S.state.reminders.filter(function (r) { return r.apptId === a.id && r.date === a.date && r.time === a.time; }).slice(-1)[0];
      return { a: a, p: p, channel: pick.channel, reason: pick.reason, rec: rec, text: pick.channel ? reminderText(a, pick.channel) : '' };
    });
    const count = function (ch) { return rows.filter(function (r) { return r.channel === ch; }).length; };
    const skipped = rows.filter(function (r) { return !r.channel; }).length;
    const sent = rows.filter(function (r) { return r.rec && r.rec.status === 'sent'; }).length;
    let html = '<header class="page-head"><div><h1>Reports &amp; reminders</h1><p class="muted">Reminders for ' + esc(L.formatDate(date)) + '</p></div></header>' +
      reportTabs('reminders', date) + dateNav('reports', date).replace(/#\/reports\?date=/g, '#/reports?tab=reminders&date=').replace('data-nav="reports"', 'data-nav="reports-reminders"');
    html += '<div class="summary">' +
      '<div><span class="stat">' + count('sms') + '</span><span class="muted small">By SMS</span></div>' +
      '<div><span class="stat">' + count('whatsapp') + '</span><span class="muted small">By WhatsApp Business</span></div>' +
      '<div><span class="stat">' + skipped + '</span><span class="muted small">Not sent (no opt-in, number or choice)</span></div>' +
      '<div><span class="stat">' + sent + '/' + (rows.length - skipped) + '</span><span class="muted small">Marked sent</span></div></div>';
    html += '<p class="small muted">Clinic setting: <strong>' + esc(ms.channel === 'both' ? 'SMS or WhatsApp Business – each patient chooses' : L.CHANNELS[ms.channel] + ' only') + '</strong>' +
      (ms.provider ? ' via ' + esc(ms.provider) : '') + '. Sending needs the server version; until then, copy the list into your SMS or WhatsApp Business provider.</p>';
    if (!rows.length) return html + '<div class="empty"><p>No scheduled sessions on this day.</p></div>' + remindersHistory();
    html += '<div class="actions wrap">' +
      (count('sms') ? '<button class="btn" data-action="copy-reminders" data-channel="sms" data-date="' + date + '">Copy SMS list (' + count('sms') + ')</button>' : '') +
      (count('whatsapp') ? '<button class="btn" data-action="copy-reminders" data-channel="whatsapp" data-date="' + date + '">Copy WhatsApp list (' + count('whatsapp') + ')</button>' : '') +
      '<button class="btn btn-primary" data-action="mark-reminders" data-date="' + date + '">Mark all as sent</button></div>' +
      '<p class="small callout"><strong>The copied list holds patients\u2019 phone numbers.</strong> Paste it only into your SMS or WhatsApp Business provider. Don\u2019t paste it into chats, email or documents, and copy something else afterwards to clear the clipboard (on some devices the clipboard syncs to other devices or keeps a history).</p>';
    html += '<ul class="list reminders">' + rows.map(function (r) {
      const parts = r.channel === 'sms' ? L.smsParts(r.text) : null;
      return '<li><div class="row"><div class="msg-main"><strong>' + esc(L.formatTime(r.a.time)) + ' · ' + esc(nm(r.p)) + '</strong> ' +
        (r.channel ? '<span class="chan chan-' + r.channel + '">' + esc(L.CHANNELS[r.channel]) + '</span> <span class="muted small">' + esc(L.maskPhone(r.p.reminders.phone)) + '</span>' : '<span class="badge badge-muted">' + esc(r.reason) + '</span>') +
        (r.text ? '<div class="small reminder-text">' + esc(r.text) + (parts ? ' <span class="muted">(' + parts.chars + ' characters, ' + parts.parts + ' SMS)</span>' : '') + '</div>' : '') + '</div>' +
        '<div class="head-actions">' + (r.rec && r.rec.status === 'sent' ? '<span class="badge badge-good">Sent ' + esc(fmtStamp(r.rec.sentAt)) + '</span>' : r.channel ? '<button class="btn btn-sm" data-action="mark-reminder" data-id="' + r.a.id + '">Mark sent</button>' : '') +
        '</div></div></li>';
    }).join('') + '</ul>';
    return html + remindersHistory();
  }

  function recordReminder(a, channel) {
    const p = S.patient(a.patientId);
    S.state.reminders.push({ id: L.uid('rem'), patientId: p.id, apptId: a.id, date: a.date, time: a.time, channel: channel,
      status: 'sent', sentAt: new Date().toISOString(), by: me().id });
  }

  function messagingSection() {
    const ms = msgSettings();
    const warnS = L.templateWarnings(ms.smsTemplate), warnW = L.templateWarnings(ms.waTemplate);
    const sample = { date: L.addDays(L.todayISO(), 1), time: '10:30' };
    const prevS = reminderText(sample, 'sms'), prevW = reminderText(sample, 'whatsapp');
    const parts = L.smsParts(prevS);
    const radio = function (v, label, hint) {
      return '<label class="check radio"><input type="radio" name="channel" value="' + v + '"' + (ms.channel === v ? ' checked' : '') + '> <span><strong>' + label + '</strong><br><span class="muted small">' + hint + '</span></span></label>';
    };
    return '<form class="card" id="messaging-form"><h2>Appointment reminders</h2>' +
      '<p class="small">Choose how your clinic sends reminders. Reminders contain only the clinic name, date, time and a link to the secure portal.</p>' +
      '<fieldset class="pick channels"><legend>Send reminders by</legend>' +
      radio('sms', 'SMS only', 'Works on every phone. ' + region().sms) +
      radio('whatsapp', 'WhatsApp Business only', 'Through a WhatsApp Business provider, with an approved template. Not personal WhatsApp.') +
      radio('both', 'Both – each patient chooses', 'Patients pick SMS or WhatsApp in their details; others get the default below.') +
      '<label>Default when a patient hasn\'t chosen<select name="defaultChannel">' + opt('sms', 'SMS', ms.defaultChannel === 'sms') + opt('whatsapp', 'WhatsApp Business', ms.defaultChannel === 'whatsapp') + '</select></label></fieldset>' +
      '<div class="grid-3"><label>Clinic name in messages<input name="clinicName" value="' + esc(ms.clinicName) + '"></label>' +
      '<label>Portal link<input name="portalLink" value="' + esc(ms.portalLink) + '"></label>' +
      '<label>Provider (optional)<input name="provider" placeholder="e.g. your SMS or WhatsApp provider" value="' + esc(ms.provider) + '"></label></div>' +
      '<div class="grid-2 channel-cols"><div><h3>SMS</h3><div class="grid-2"><label>Sender ID (DLT header)<input name="smsSenderId" maxlength="6" value="' + esc(ms.smsSenderId) + '"></label>' +
      '<label>DLT template ID<input name="smsTemplateId" value="' + esc(ms.smsTemplateId) + '"></label></div>' +
      '<label>SMS template<textarea name="smsTemplate" rows="3">' + esc(ms.smsTemplate) + '</textarea></label>' +
      '<p class="small preview"><span class="meta-label">Preview</span> ' + esc(prevS) + ' <span class="muted">(' + parts.chars + ' characters, ' + parts.parts + ' SMS' + (parts.unicode ? ', Unicode' : '') + ')</span></p>' +
      warnS.map(function (w) { return '<p class="small bad">' + esc(w) + '</p>'; }).join('') + '</div>' +
      '<div><h3>WhatsApp Business</h3><label>Approved template name<input name="waTemplateName" value="' + esc(ms.waTemplateName) + '"></label>' +
      '<label>WhatsApp template<textarea name="waTemplate" rows="3">' + esc(ms.waTemplate) + '</textarea></label>' +
      '<p class="small preview"><span class="meta-label">Preview</span> ' + esc(prevW) + '</p>' +
      warnW.map(function (w) { return '<p class="small bad">' + esc(w) + '</p>'; }).join('') + '</div></div>' +
      '<p class="small muted">Placeholders: {clinic}, {day}, {date}, {time}, {link}, and {meeting} for the video-call link of online sessions. The SMS wording must match your DLT-approved template exactly, and the WhatsApp wording must match your approved template.</p>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Save reminder settings</button></div></form>';
  }

  function storageSection() {
    const rows = S.storageReport();
    const kb = function (n) { return n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KB'; };
    const srv = S.isServer();
    return '<section class="card"><h2>Where your data is stored</h2>' +
      (srv ? '<p class="small">The records are stored <strong>on your clinic\u2019s server</strong> (' + esc(location.host) + '), one shared copy for everyone. This browser holds what you may see only while you are signed in. Nothing goes to the app\u2019s makers or anyone else.</p>'
        : '<p class="small">Everything is stored <strong>only in this browser on this device</strong>. Nothing is sent to a server, to the app\'s makers, or to anyone else.</p>') +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>What</th><th>Where</th><th>Size</th><th>Encrypted</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + esc(r.what) + '</td><td class="small">' + esc(r.where) + '<div class="muted"><code>' + esc(r.key) + '</code></div></td><td class="nowrap">' + kb(r.bytes) + '</td><td>' + tick(r.encrypted) + '</td></tr>'; }).join('') +
      '<tr><td>Backups and the key file</td><td class="small">Wherever you save them. Keep them apart: patients in a backup can only be read with the key file.</td><td>—</td><td>' + tick(true) + ' <span class="small muted">patients</span></td></tr>' +
      '</tbody></table></div>' +
      (srv ? '<ul class="small plain"><li>Signing out, or closing the tab, clears the records from this device.</li><li>The server keeps an access log of sign-ins, record views and changes.</li></ul></section>'
        : '<ul class="small plain"><li>Each browser and device has its <strong>own separate copy</strong>: the downloaded file, the online link, Chrome and Edge on the same computer are all different.</li>' +
      '<li>Clearing this browser\'s site data deletes it. Make backups.</li>' +
      '<li>To share one set of records across staff devices, run the clinic server on one computer (see docs/SERVER-SETUP.md).</li></ul></section>');
  }

  Object.assign(ACTIONS, {
    'copy-reminders': function (el) {
      const date = el.dataset.date, ch = el.dataset.channel;
      const lines = visibleAppts(S.appointmentsOn(date)).filter(function (a) { return a.status === 'scheduled'; }).map(function (a) {
        const p = S.patient(a.patientId);
        return L.reminderChannel(p, msgSettings()).channel === ch ? '"' + p.reminders.phone + '","' + reminderText(a, ch).replace(/"/g, '""') + '"' : null;
      }).filter(Boolean);
      S.audit('Copied ' + L.CHANNELS[ch] + ' reminder list', null, lines.length + ' numbers');
      copyText('phone,message\n' + lines.join('\n'));
    },
    'mark-reminder': function (el) {
      const a = S.appointment(el.dataset.id);
      recordReminder(a, L.reminderChannel(S.patient(a.patientId), msgSettings()).channel);
      S.save(); render();
    },
    'mark-reminders': function (el) {
      let n = 0;
      visibleAppts(S.appointmentsOn(el.dataset.date)).filter(function (a) { return a.status === 'scheduled'; }).forEach(function (a) {
        const ch = L.reminderChannel(S.patient(a.patientId), msgSettings()).channel;
        const done = S.state.reminders.some(function (r) { return r.apptId === a.id && r.date === a.date && r.time === a.time && r.status === 'sent'; });
        if (ch && !done) { recordReminder(a, ch); n++; }
      });
      S.audit('Marked reminders sent', null, n + ' for ' + el.dataset.date);
      S.save(); toast(n + ' reminder' + (n === 1 ? '' : 's') + ' marked as sent'); render();
    }
  });

  Object.assign(SUBMITS, {
    'messaging-form': function (form) {
      const ms = msgSettings();
      const v = function (n) { const el = form.querySelector('[name=' + n + ']'); return el ? el.value.trim() : ''; };
      ms.channel = (form.querySelector('[name=channel]:checked') || {}).value || ms.channel;
      ['defaultChannel', 'clinicName', 'portalLink', 'provider', 'smsSenderId', 'smsTemplateId', 'smsTemplate', 'waTemplateName', 'waTemplate'].forEach(function (k) { ms[k] = v(k); });
      S.audit('Changed reminder settings', null, ms.channel === 'both' ? 'SMS or WhatsApp Business' : L.CHANNELS[ms.channel] + ' only');
      S.save(); toast('Reminder settings saved'); render();
    }
  });

  /* ---------- team calendar: colleagues' schedules side by side ---------- */

  const TEAM_PREF = 'speech-therapy-planner-team-';
  const TEAM_PX = 2;
  const ROLE_GROUPS = [['supervisor', 'Supervisors'], ['therapist', 'Therapists'], ['student', 'Students'], ['diagnostician', 'Diagnosticians']];

  // Who to show is remembered per person on this device.
  function teamPref() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(TEAM_PREF + me().id) || 'null'); } catch (e) { /* storage blocked */ }
    o = o || {};
    const ids = S.state.users.map(function (u) { return u.id; });
    let picked = Array.isArray(o.picked) ? o.picked.filter(function (id) { return ids.indexOf(id) >= 0; }) : (ids.length <= 6 ? ids : [me().id]);
    if (!picked.length) picked = [me().id];
    return { picked: picked, mode: o.mode === 'week' ? 'week' : 'day' };
  }
  function setTeamPref(p) { try { localStorage.setItem(TEAM_PREF + me().id, JSON.stringify(p)); } catch (e) { /* storage blocked */ } }
  function personClass(uid) { const i = S.state.users.findIndex(function (u) { return u.id === uid; }); return 'who-' + ((i < 0 ? 0 : i) % 8); }

  function awayOn(uid, date) {
    return S.state.leave.find(function (l) { return l.userId === uid && l.from <= date && date <= l.to && l.status !== 'declined' && l.status !== 'cancelled'; });
  }
  function canSeeEvent(e) { return me().role === 'supervisor' || (!e.busy && Sync.isAttendee(e, me().id)); }

  /* One person's day: sessions they run or observe, and meetings they attend. */
  function teamItems(uid, date) {
    const pm = S.byId(S.state.patients), items = [];
    S.state.appointments.forEach(function (a) {
      if (a.date !== date || a.status === 'cancelled') return;
      const runs = Sync.clinicianOf(a, pm) === uid;
      const obs = (a.observers || []).some(function (o) { return o.userId === uid && o.status === 'accepted'; });
      if (runs || obs) items.push({ kind: 'session', rec: a, time: a.time, duration: Number(a.duration) || 30, observing: !runs });
    });
    S.state.events.forEach(function (e) {
      if (e.date === date && (e.attendees || []).indexOf(uid) >= 0) items.push({ kind: 'event', rec: e, time: e.time, duration: Number(e.duration) || 30 });
    });
    return items;
  }

  function itemLabel(it) {
    if (it.kind === 'event') {
      const open = canSeeEvent(it.rec);
      return { title: open ? it.rec.title : 'Busy', sub: open ? (it.rec.meetingApp ? 'Meeting · ' + L.MEETING_APPS[it.rec.meetingApp].label : 'Meeting') : '', cls: 'tm-event',
        link: !open ? '' : it.rec.createdBy === me().id || me().role === 'supervisor' ? 'edit-event' : 'view-event' };
    }
    const a = it.rec, p = !a.busy && S.patient(a.patientId);
    if (p && canSee(p)) return { title: nm(p), sub: (it.observing ? 'Observing · ' : '') + L.caseLabel(p), cls: 'fam-' + L.conditionFamily(p.condition), href: '#/session/' + a.id };
    return { title: it.observing ? 'Observing' : a.busy ? 'Busy' : apptVisit(a) ? 'Visit' : 'Session', sub: a.room || '', cls: 'tm-busy' };
  }

  function viewTeam(params) {
    const date = params.date || L.todayISO();
    const pref = teamPref();
    const users = S.state.users.filter(function (u) { return u.role !== 'admin' && L.sameDepartment(me(), u); });
    const picked = users.filter(function (u) { return pref.picked.indexOf(u.id) >= 0; });
    const step = pref.mode === 'week' ? 7 : 1;
    const from = pref.mode === 'week' ? L.weekStart(date) : date;

    let html = '<header class="page-head"><div><h1>Team calendar</h1><p class="muted">' + esc(pref.mode === 'week' ? 'Week of ' + L.formatDate(from) : L.formatDate(date)) +
      (S.isServer() ? ' · live from the clinic server' : '') + '</p></div>' +
      '<div class="head-actions"><button class="btn btn-ghost" data-action="ics-mine" title="Your sessions and meetings for the next 12 weeks, for Google Calendar, Outlook or Apple Calendar">Export my calendar</button>' +
      '<button class="btn btn-primary" data-action="new-event" data-date="' + date + '" data-with="' + esc(pref.picked.join(',')) + '">+ Add meeting</button></div></header>';

    html += '<div class="toolbar"><div class="date-nav">' +
      '<a class="btn btn-ghost" href="#/team?date=' + L.addDays(date, -step) + '" aria-label="Previous">‹</a>' +
      '<input type="date" class="date-input" data-nav="team" value="' + date + '" aria-label="Choose date">' +
      '<a class="btn btn-ghost" href="#/team?date=' + L.addDays(date, step) + '" aria-label="Next">›</a>' +
      (date !== L.todayISO() ? '<a class="btn btn-ghost" href="#/team?date=' + L.todayISO() + '">Today</a>' : '') + '</div>' +
      '<div class="seg-toggle" role="group" aria-label="Calendar layout">' +
      ['day', 'week'].map(function (m) { return '<button class="' + (pref.mode === m ? 'on' : '') + '" data-action="team-mode" data-mode="' + m + '" aria-pressed="' + (pref.mode === m) + '">' + (m === 'day' ? 'Day' : 'Week') + '</button>'; }).join('') + '</div></div>';

    html += '<section class="card team-pick"><div class="card-head"><h2>Show schedules for</h2><div class="actions wrap">' +
      '<button class="btn btn-sm" data-action="team-set" data-ids="' + esc(users.map(function (u) { return u.id; }).join(',')) + '">Everyone</button>' +
      '<button class="btn btn-sm" data-action="team-set" data-ids="' + esc(me().id) + '">Only me</button>' +
      ROLE_GROUPS.filter(function (g) { return users.some(function (u) { return u.role === g[0]; }); }).map(function (g) {
        return '<button class="btn btn-sm" data-action="team-set" data-ids="' + esc(users.filter(function (u) { return u.role === g[0]; }).map(function (u) { return u.id; }).join(',')) + '">' + esc(g[1]) + '</button>';
      }).join('') + '</div></div><div class="pchips">' +
      users.map(function (u) {
        const on = pref.picked.indexOf(u.id) >= 0;
        return '<button class="pchip ' + personClass(u.id) + (on ? ' on' : '') + '" data-action="team-toggle" data-id="' + u.id + '" aria-pressed="' + on + '"><span class="dot" aria-hidden="true"></span>' +
          esc(u.id === me().id ? u.name + ' (you)' : u.name) + ' <span class="muted small">' + esc(title(u)) + '</span></button>';
      }).join('') + '</div>' +
      '<p class="small muted">Colleagues\' patients show only as <em>Session</em> or <em>Visit</em>; leave shows as <em>Away</em>.</p></section>';

    html += pref.mode === 'week' ? teamWeek(picked, from) : teamDay(picked, date);
    return html;
  }

  function teamDay(people, date) {
    const st = S.state.settings;
    const cols = people.map(function (u) {
      const items = teamItems(u.id, date);
      return { u: u, away: awayOn(u.id, date), lay: L.layoutDay(items, st.dayStart, st.dayEnd), items: items };
    });
    let start = L.toMinutes(st.dayStart), end = L.toMinutes(st.dayEnd);
    cols.forEach(function (c) { start = Math.min(start, c.lay.start); end = Math.max(end, c.lay.end); });
    const y = function (m) { return (m - start) * TEAM_PX; };
    const lunchS = L.toMinutes(st.lunchStart), lunchE = L.toMinutes(st.lunchEnd);
    const hours = [];
    for (let t = Math.ceil(start / 60) * 60; t < end; t += 60) hours.push(t);

    // Common free time for everyone shown who isn't away.
    const present = cols.filter(function (c) { return !c.away; });
    const busy = [];
    present.forEach(function (c) { c.lay.blocks.forEach(function (b) { busy.push({ start: b.start, end: b.end }); }); });
    const free = present.length ? L.freeSlots(busy, st.dayStart, st.dayEnd, 30, { start: st.lunchStart, end: st.lunchEnd }) : [];
    const withIds = present.map(function (c) { return c.u.id; }).join(',');
    let html = '<section class="card free-slots"><h2>Free for ' + (present.length === people.length ? 'everyone shown' : present.length + ' of ' + people.length + ' (others away)') + '</h2>' +
      (free.length ? '<div class="pchips">' + free.map(function (g) {
        return '<button class="slot-chip" data-action="new-event" data-date="' + date + '" data-time="' + L.fromMinutes(g.start) + '" data-end="' + L.fromMinutes(Math.min(g.end, g.start + 60)) + '" data-with="' + esc(withIds) + '">' +
          esc(L.formatTime(L.fromMinutes(g.start)) + '–' + L.formatTime(L.fromMinutes(g.end))) + '</button>';
      }).join('') + '</div><p class="small muted">Tap a time to book a meeting with everyone shown.</p>' : '<p class="small muted">No common free time of 30 minutes or more.</p>') + '</section>';

    html += '<div class="team-scroll"><div class="team-day" style="--cols:' + Math.max(cols.length, 1) + '">' +
      '<div class="team-gutter-head"></div>' +
      cols.map(function (c) {
        return '<div class="team-col-head ' + personClass(c.u.id) + '"><span class="dot" aria-hidden="true"></span><strong>' + esc(c.u.name) + '</strong>' +
          '<span class="muted small">' + esc(title(c.u)) + ' · ' + c.items.length + ' booked</span>' + (c.away ? '<span class="badge badge-warn">Away</span>' : '') + '</div>';
      }).join('') +
      '<div class="team-gutter" style="height:' + y(end) + 'px">' + hours.map(function (t) { return '<span style="top:' + y(t) + 'px">' + esc(L.formatTime(L.fromMinutes(t)).replace(':00', '')) + '</span>'; }).join('') + '</div>';
    html += cols.map(function (c) {
      let col = '<div class="team-col' + (c.away ? ' away' : '') + '" style="height:' + y(end) + 'px">' +
        hours.map(function (t) { return '<div class="team-hour" style="top:' + y(t) + 'px"></div>'; }).join('');
      if (lunchE > lunchS) col += '<div class="team-lunch" style="top:' + y(Math.max(lunchS, start)) + 'px;height:' + (Math.min(lunchE, end) - Math.max(lunchS, start)) * TEAM_PX + 'px"><span>Lunch</span></div>';
      if (c.away) col += '<div class="team-away"><span>Away' + (c.away.reason && (c.u.id === me().id || me().role === 'supervisor') ? ' · ' + esc(c.away.reason) : '') + '</span></div>';
      col += c.lay.blocks.map(function (b) {
        const it = b.appt, lab = itemLabel(it), h = (b.end - b.start) * TEAM_PX;
        const style = 'top:' + (y(b.start) + 1) + 'px;height:' + (h - 2) + 'px;left:calc(100% * ' + b.lane + ' / ' + b.lanes + ' + 2px);width:calc(100% / ' + b.lanes + ' - 4px)';
        const inner = '<span class="tm-time">' + esc(L.formatTime(L.fromMinutes(b.start))) + '–' + esc(L.formatTime(L.fromMinutes(b.end))) + '</span>' +
          '<strong class="tm-title">' + esc(lab.title) + '</strong>' + (lab.sub && h >= 70 ? '<span class="tm-sub">' + esc(lab.sub) + '</span>' : '');
        const cls = 'tm-block ' + lab.cls + (it.observing ? ' observing' : '') + (h < 56 ? ' compact' : '');
        if (lab.href) return '<a class="' + cls + '" href="' + lab.href + '" style="' + style + '">' + inner + '</a>';
        if (lab.link) return '<button class="' + cls + '" data-action="' + lab.link + '" data-id="' + it.rec.id + '" style="' + style + '">' + inner + '</button>';
        return '<div class="' + cls + '" style="' + style + '" title="Details are shown only to the people involved">' + inner + '</div>';
      }).join('');
      if (date === L.todayISO()) {
        const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
        if (mins >= start && mins <= end) col += '<div class="tt-now team-now" style="top:' + y(mins) + 'px" aria-hidden="true"></div>';
      }
      return col + '</div>';
    }).join('');
    html += '</div></div>';
    if (!people.length) html += '<p class="muted">Choose people above to see their schedules.</p>';
    return html;
  }

  function teamWeek(people, from) {
    const days = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return L.addDays(from, i); });
    let html = '<div class="table-wrap"><table class="tbl team-week"><thead><tr><th>Person</th>' + days.map(function (d) {
      return '<th class="' + (d === L.todayISO() ? 'today' : '') + '"><button class="link" data-action="team-day" data-date="' + d + '">' + esc(L.formatDate(d, { weekday: 'short', day: 'numeric', month: 'short' })) + '</button></th>';
    }).join('') + '</tr></thead><tbody>';
    html += people.map(function (u) {
      return '<tr><th class="' + personClass(u.id) + '"><span class="dot" aria-hidden="true"></span> ' + esc(u.name) + '</th>' + days.map(function (d) {
        const away = awayOn(u.id, d);
        const items = teamItems(u.id, d).sort(function (a, b) { return a.time.localeCompare(b.time); });
        return '<td class="' + (away ? 'away' : '') + '">' + (away ? '<span class="badge badge-warn">Away</span>' : '') + items.map(function (it) {
          const lab = itemLabel(it);
          const inner = '<span class="tm-time">' + esc(L.formatTime(it.time)) + '</span> ' + esc(lab.title);
          if (lab.href) return '<a class="tw-chip ' + lab.cls + '" href="' + lab.href + '">' + inner + '</a>';
          if (lab.link) return '<button class="tw-chip ' + lab.cls + '" data-action="' + lab.link + '" data-id="' + it.rec.id + '">' + inner + '</button>';
          return '<span class="tw-chip ' + lab.cls + '">' + inner + '</span>';
        }).join('') + (!away && !items.length ? '<span class="muted small">Free</span>' : '') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return html + '</tbody></table></div>';
  }

  function eventForm(id, d) {
    const e = id ? S.state.events.find(function (x) { return x.id === id; }) : null;
    const v = e || { title: '', date: d.date, time: d.time || '10:00', duration: d.duration || 30, attendees: d.with || [me().id], note: '' };
    const endT = L.fromMinutes(L.toMinutes(v.time) + (Number(v.duration) || 30));
    const body = '<label>What<input name="title" required maxlength="120" value="' + esc(v.title) + '" placeholder="e.g. Case conference, supervision, team meeting"></label>' +
      '<div class="grid-3"><label>Date<input type="date" name="date" required value="' + esc(v.date) + '"></label>' +
      '<label>From<input type="time" name="time" required value="' + esc(v.time) + '"></label>' +
      '<label>Until<input type="time" name="end" required value="' + esc(d.end || endT) + '"></label></div>' +
      '<fieldset class="checks"><legend>Who</legend>' + S.state.users.map(function (u) {
        return '<label class="check"><input type="checkbox" name="attendees" value="' + u.id + '"' + ((v.attendees || []).indexOf(u.id) >= 0 ? ' checked' : '') + '> ' + esc(u.name) + ' <span class="muted small">' + esc(title(u)) + '</span></label>';
      }).join('') + '</fieldset>' +
      meetingFields(v) +
      '<label>Note<textarea name="note" rows="2" placeholder="Agenda or room. No patient details: use the case code.">' + esc(v.note || '') + '</textarea></label>' +
      '<p class="small muted">People not invited see this only as <em>Busy</em>.</p>';
    const form = openModal(e ? 'Edit meeting' : 'New meeting', (e ? onlineBar(e, 'event') : '') + body, function (fd) {
      const online = readMeeting(fd);
      if (!online) return false;
      const start = L.toMinutes(fd.get('time')), stop = L.toMinutes(fd.get('end'));
      if (stop <= start) { toast('The end time is before the start time.'); return false; }
      const who = fd.getAll('attendees');
      if (!who.length) { toast('Choose at least one person.'); return false; }
      const saved = S.upsert('events', Object.assign({}, e || { createdBy: me().id, createdAt: new Date().toISOString() }, {
        title: fd.get('title').trim(), date: fd.get('date'), time: fd.get('time'), duration: stop - start, attendees: who, note: fd.get('note').trim()
      }, online));
      const when = L.formatDate(saved.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + L.formatTime(saved.time);
      const added = who.filter(function (uid) { return uid !== me().id && (!e || (e.attendees || []).indexOf(uid) < 0); });
      const joinLine = saved.meetingUrl ? '\nJoin on ' + L.MEETING_APPS[saved.meetingApp].label + ': ' + saved.meetingUrl : '';
      if (added.length) S.send(added, { kind: 'invite', link: '#/team?date=' + saved.date, subject: 'Meeting: ' + saved.title + ', ' + when, body: (saved.note || '') + joinLine + '\nFrom ' + me().name + '.' });
      const clashes = who.filter(function (uid) {
        return teamItems(uid, saved.date).some(function (it) { return !(it.kind === 'event' && it.rec.id === saved.id) && L.overlaps({ time: saved.time, duration: saved.duration }, { time: it.time, duration: it.duration }); });
      });
      toast(clashes.length ? 'Saved – clashes with ' + clashes.map(firstName).join(', ') : 'Meeting saved');
    }, e ? function () { S.remove('events', e.id); toast('Meeting deleted'); } : null);
    wireMeetingFields(form);
  }

  /* Invited, but not the organiser: the details, the join link and "add to calendar", without editing. */
  function eventInfo(id) {
    const e = S.state.events.find(function (x) { return x.id === id; });
    if (!e || !canSeeEvent(e)) return;
    const when = L.formatDate(e.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + L.formatTime(e.time) + '–' + L.formatTime(L.fromMinutes(L.toMinutes(e.time) + (Number(e.duration) || 30)));
    modal.innerHTML = '<div class="modal-form"><header><h2>' + esc(e.title) + '</h2><button type="button" class="btn btn-ghost" data-close aria-label="Close">✕</button></header>' +
      '<div class="modal-body"><p>' + esc(when) + ' ' + meetingBadge(e) + '</p>' + (e.note ? '<p class="small">' + esc(e.note) + '</p>' : '') +
      '<p class="small muted">With ' + esc((e.attendees || []).map(userName).join(', ')) + '. Organised by ' + esc(userName(e.createdBy)) + '.</p>' + onlineBar(e, 'event') + '</div>' +
      '<footer><span></span><button type="button" class="btn" data-close>Close</button></footer></div>';
    modal.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { modal.close(); }); });
    modal.showModal();
  }

  Object.assign(ACTIONS, {
    'team-toggle': function (el) {
      const p = teamPref(), i = p.picked.indexOf(el.dataset.id);
      if (i >= 0) p.picked.splice(i, 1); else p.picked.push(el.dataset.id);
      setTeamPref(p); render();
    },
    'team-set': function (el) { const p = teamPref(); p.picked = el.dataset.ids.split(',').filter(Boolean); setTeamPref(p); render(); },
    'team-mode': function (el) { const p = teamPref(); p.mode = el.dataset.mode; setTeamPref(p); render(); },
    'team-day': function (el) { const p = teamPref(); p.mode = 'day'; setTeamPref(p); go('#/team?date=' + el.dataset.date); },
    'new-event': function (el) {
      eventForm(null, { date: el.dataset.date || L.todayISO(), time: el.dataset.time, end: el.dataset.end, with: (el.dataset.with || me().id).split(',').filter(Boolean) });
    },
    'edit-event': function (el) { eventForm(el.dataset.id, {}); },
    'view-event': function (el) { eventInfo(el.dataset.id); },
    'ics': function (el) {
      const rec = el.dataset.kind === 'event' ? S.state.events.find(function (x) { return x.id === el.dataset.id; }) : S.appointment(el.dataset.id);
      if (rec) downloadIcs([el.dataset.kind === 'event' ? eventCalItem(rec) : apptCalItem(rec)], (el.dataset.kind === 'event' ? 'meeting-' : 'session-') + rec.date + '.ics');
    },
    'ics-mine': function () {
      const items = myCalendarItems(12);
      if (!items.length) { toast('Nothing booked for you in the next 12 weeks.'); return; }
      downloadIcs(items, 'tjs-my-calendar-' + L.todayISO() + '.ics');
      toast(items.length + ' entries – open the file to add them to Google Calendar, Outlook or Apple Calendar');
    }
  });

  /* ---------- consent: notice, per-purpose answers, confirmation, seal, receipt, withdrawal ---------- */

  const PICTO = {
    treatment: '<path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z"/>',
    records: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    students: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
    reports: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 7 8.5-7"/>',
    reminders: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l3 2M9 3h6"/>',
    teaching: '<path d="M4 5h16v10H4z"/><path d="M8 19h8M12 15v4"/>'
  };
  function picto(id) { return '<svg class="picto" viewBox="0 0 24 24" aria-hidden="true">' + (PICTO[id] || '') + '</svg>'; }

  function noticeVars() {
    const set = S.state.settings;
    // The clinic's departments, e.g. "speech and language therapy, audiology and occupational therapy".
    const kinds = S.departments().map(function (d) { return d.discipline === 'medical' && L.SPECIALTIES[d.specialty] ? L.SPECIALTIES[d.specialty].label.toLowerCase() : (L.DISCIPLINES[d.discipline] || {}).label.toLowerCase().replace('speech & language diagnostics', 'speech and language therapy').replace('speech & language therapy', 'speech and language therapy'); })
      .filter(function (x, i, arr) { return x && arr.indexOf(x) === i; });
    const services = kinds.length > 1 ? kinds.slice(0, -1).join(', ') + ' and ' + kinds[kinds.length - 1] : kinds[0] || 'speech and language therapy';
    return { clinic: set.messaging.clinicName || 'Our clinic', years: set.retentionYears, contact: set.privacyContact || set.messaging.clinicName || 'the clinic', authority: region().authority, services: services };
  }
  // Consent is taken with the family present, by the front desk or the clinician; the director oversees.
  function canRecordConsent(p) { const u = me(); return canSee(p) && u.role !== 'student' && !L.isOrgLead(u); }
  function consentStatus(p) { return C.current(S.state.consents, p.id); }

  function viewConsent(pid, params) {
    const p = S.patient(pid);
    if (!p) return '<div class="empty"><p>Patient not found.</p></div>';
    if (!canRecordConsent(p)) return noAccess();
    const langs = region().languages;
    const lang = langs.indexOf(params.lang) >= 0 ? params.lang : langs[0];
    const access = params.access === '1';
    const n = C.notice(lang, null, noticeVars());
    const q = function (o) { const x = Object.assign({ lang: lang, access: access ? '1' : '' }, o); return '#/consent/' + p.id + '?' + Object.keys(x).filter(function (k) { return x[k]; }).map(function (k) { return k + '=' + encodeURIComponent(x[k]); }).join('&') + (params.next ? '&next=' + encodeURIComponent(params.next) : ''); };
    const child = p.ageGroup === 'Child' || (p.dob && C.ageOn(p.dob) < region().adultAge);
    const draft = n.status !== 'approved';
    const answer = function (pp) {
      const t = n.purposes[pp.id];
      return '<fieldset class="purpose' + (access ? ' big' : '') + '"><legend>' + (access ? picto(pp.id) : '') + '<span>' + esc(t.label) + '</span></legend>' +
        '<p>' + esc(access ? t.simple : t.text) + '</p>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="consent-read" data-lang="' + lang + '" data-text="' + esc(t.label + '. ' + (access ? t.simple : t.text)) + '">▶ Read aloud</button>' +
        '<div class="yesno" role="radiogroup">' +
        '<label class="choice yes"><input type="radio" name="p_' + pp.id + '" value="grant" required> ' + (access ? '👍 ' : '') + 'Yes, I agree</label>' +
        '<label class="choice no"><input type="radio" name="p_' + pp.id + '" value="refuse"> ' + (access ? '👎 ' : '') + 'No</label></div></fieldset>';
    };
    let html = '<a class="back no-print" href="#/patients/' + p.id + '?tab=record">‹ ' + esc(pseud(p)) + '</a>' +
      '<header class="page-head"><div><h1>Consent</h1><p class="muted">' + esc(nm(p)) + ' · ' + esc(p.caseCode) + ' · notice v' + esc(n.version) + '</p></div>' +
      '<div class="head-actions no-print"><button class="btn btn-ghost" data-action="print">Print this form</button></div></header>';
    html += '<section class="card no-print"><h2>1. Language and format</h2><div class="pchips">' + langs.map(function (k) {
      return '<a class="pchip' + (k === lang ? ' on who-7' : '') + '" href="' + q({ lang: k }) + '" lang="' + k + '">' + esc(C.LANGUAGES[k].name) + '</a>';
    }).join('') + '</div>' +
      '<a class="btn btn-sm' + (access ? ' btn-primary' : '') + '" href="' + q({ access: access ? '' : '1' }) + '">' + (access ? '✓ ' : '') + 'Accessible mode: pictures, simple words, read aloud, witness</a>' +
      '<p class="small muted">Use accessible mode for aphasia, dementia, low literacy or low vision. A witness then confirms that the information was explained.</p></section>';
    if (draft) html += '<div class="callout warn"><strong>' + esc(n.statusLabel) + '</strong><span>' + (S.isDemo() ? 'Fine for the demo.' : 'Have it reviewed before relying on it with patients.') + (n.status === 'draft-translation' ? ' The clinician must confirm it was explained in this language.' : '') + '</span></div>';

    html += '<form id="consent-form" class="consent-form' + (access ? ' accessible' : '') + '" data-pid="' + p.id + '" data-lang="' + lang + '" data-access="' + (access ? 1 : 0) + '" data-next="' + esc(params.next || '') + '" lang="' + lang + '">';
    html += '<section class="card"><h2>2. Who is giving consent</h2>' +
      (child ? '<p class="small muted">' + esc(nm(p)) + ' is a child: a parent or guardian gives consent. Involve the child as far as they can understand.</p>' : '') +
      '<div class="grid-2"><label>Full name<input name="giverName" required autocomplete="off" placeholder="' + esc(child ? (p.guardian || 'Parent or guardian') : nm(p)) + '"></label>' +
      '<label>Relationship to the patient<select name="relationship" required>' + opt('', 'Choose…', true) +
      Object.keys(C.RELATIONSHIPS).map(function (k) { return opt(k, C.RELATIONSHIPS[k]); }).join('') + '</select></label></div>' +
      '<div class="guardian-basis" hidden><div class="grid-2"><label>Legal basis for deciding for this adult<select name="basis">' + opt('', 'Choose…', true) +
      region().guardianBasis.map(function (b) { return opt(b, b); }).join('') + '</select></label>' +
      '<label>Reference (order number, date, issuing court or board)<input name="basisRef"></label></div>' +
      (region().guardianNote ? '<p class="small callout">' + esc(region().guardianNote) + '</p>' : '') +
      '<p class="small muted">Keep a copy of the document with the paper records, or attach a photo below.</p></div></section>';
    html += '<section class="card notice-text"><h2>3. ' + esc(n.title) + '</h2><p>' + esc(n.intro) + '</p>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-action="consent-read" data-lang="' + lang + '" data-text="' + esc(n.title + '. ' + n.intro) + '">▶ Read aloud</button>' +
      '<h3>' + esc(n.clinicalHead) + '</h3>' + answer(C.PURPOSES[0]) +
      '<h3>' + esc(n.dataHead) + '</h3>' + C.PURPOSES.slice(1).map(answer).join('') +
      '<p class="small">' + esc(n.rights) + '</p></section>';
    // Consent is the person's own act (signing, a signed form, a thumbprint). A one-time code only checks who they are: step 5.
    html += '<section class="card"><h2>4. How they give their consent</h2><p class="small muted">The person confirms the answers above themselves. The clinician does not answer for them.</p><div class="method-pick">' +
      [['signature', 'They sign on this screen'], ['paper', 'They sign a paper form (add a photo)'], ['thumbprint', 'Thumbprint on a paper form, with a witness']].map(function (m) {
        return '<label class="choice"><input type="radio" name="method" value="' + m[0] + '" required> ' + esc(m[1]) + '</label>';
      }).join('') + '</div>' +
      '<div class="method-panel" data-method="signature" hidden><p class="small">' + esc(n.signHere) + '</p><canvas id="sig" width="600" height="180" aria-label="Signature pad"></canvas>' +
      '<button type="button" class="btn btn-sm" data-action="sig-clear">Clear</button></div>' +
      '<div class="method-panel" data-method="paper thumbprint" hidden><label>Photo or scan of the signed form<input type="file" name="scanFile" accept="image/*" capture="environment"></label>' +
      '<input type="hidden" name="scan"><img class="scan-preview" alt="" hidden></div>' +
      '<div class="witness"' + (access ? '' : ' hidden') + '><h3>Witness</h3><p class="small muted">Someone independent of the treating clinician, who saw the information explained and the answers given.</p>' +
      '<div class="grid-2"><label>Witness name<input name="witnessName"></label><label>Witness role or relationship<input name="witnessRole" placeholder="e.g. nurse, family member, interpreter"></label></div></div>' +
      '</section><section class="card"><h2>5. Identity check' + (child ? '' : ' (optional)') + '</h2>' +
      '<p class="small muted">' + (child ? 'For a child, check that this really is the parent or guardian, so their consent is verifiable.' : 'Check who is giving consent, if they are not known to you.') + ' This confirms who they are; it is not their consent.</p>' +
      '<div class="method-pick">' + [['known', 'Known to the clinic'], ['id-seen', 'ID document seen'], ['otp', 'One-time code to their registered phone'], ['none', 'Not checked']].map(function (m) {
        const off = m[0] === 'otp' && !S.isDemo();
        return '<label class="choice"><input type="radio" name="identity" value="' + m[0] + '" required' + (off ? ' disabled' : '') + '> ' + esc(m[1]) + (off ? ' <span class="muted small">(needs the online version with an SMS provider)</span>' : '') + '</label>';
      }).join('') + '</div>' +
      '<div class="identity-panel" data-identity="id-seen" hidden><label>Which document (type only; don\u2019t write the number)<input name="idType" placeholder="e.g. Aadhaar, passport, driving licence"></label></div>' +
      '<div class="identity-panel" data-identity="otp" hidden><div class="grid-2"><label>Registered mobile number<input name="otpPhone" type="tel" value="' + esc(p.reminders && p.reminders.phone || '') + '"></label>' +
      '<div><button type="button" class="btn" data-action="otp-send">Send code</button></div></div><p class="small" id="otp-note"></p>' +
      '<label>Code they received<input name="otpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label></div>' +
      (draft && n.status === 'draft-translation' ? '<label class="check"><input type="checkbox" name="interpreter"> I explained this in ' + esc(C.LANGUAGES[lang].name) + ' (or an interpreter did) and checked it was understood</label>' : '') +
      '<p class="form-error" id="consent-error" hidden></p>' +
      '<div class="actions end"><button class="btn btn-primary" type="submit">Seal consent</button></div></section></form>';
    return html;
  }

  /* Wire up the signature pad after the page is drawn. */
  function initConsentPage() {
    const c = document.getElementById('sig');
    if (!c || c.dataset.ready) return;
    c.dataset.ready = '1';
    const g = c.getContext('2d');
    g.lineWidth = 2.5; g.lineCap = 'round'; g.strokeStyle = getComputedStyle(document.body).color;
    let down = false;
    const pos = function (e) { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    c.addEventListener('pointerdown', function (e) { down = true; c.setPointerCapture(e.pointerId); const p = pos(e); g.beginPath(); g.moveTo(p[0], p[1]); });
    c.addEventListener('pointermove', function (e) { if (!down) return; const p = pos(e); g.lineTo(p[0], p[1]); g.stroke(); c.dataset.signed = '1'; });
    c.addEventListener('pointerup', function () { down = false; });
  }

  function consentFormState(form) {
    const m = (form.querySelector('[name=method]:checked') || {}).value || '';
    form.querySelectorAll('.method-panel').forEach(function (el) { el.hidden = el.dataset.method.split(' ').indexOf(m) < 0; });
    const rel = form.querySelector('[name=relationship]').value;
    form.querySelector('.guardian-basis').hidden = !(rel === 'legal-guardian' || rel === 'nominated-rep');
    form.querySelector('.witness').hidden = !(form.dataset.access === '1' || m === 'thumbprint');
    const idm = (form.querySelector('[name=identity]:checked') || {}).value || '';
    form.querySelectorAll('.identity-panel').forEach(function (el) { el.hidden = el.dataset.identity !== idm; });
    if (m === 'signature') initConsentPage();
  }

  /* Shrink a photo of a paper form so it fits in the record. */
  function readScan(file) {
    return new Promise(function (resolve, reject) {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        const k = Math.min(1, 1400 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { reject(new Error('That file is not a picture.')); };
      img.src = url;
    });
  }

  /*
   * What a decision changes, applied straight away: no students on the case, no new sessions without consent to treatment,
   * reminders stop (handled in the store). Returns lines for the receipt.
   */
  function consentEffects(p, before) {
    const after = p.consent || {}, out = [], today = L.todayISO();
    const sups = supervisorsFor(p).filter(function (x) { return x !== me().id; });
    const future = S.appointmentsFor(p.id).filter(function (a) { return a.date >= today && a.status === 'scheduled'; });
    if (before.therapy && !after.therapy) {
      future.forEach(function (a) { a.status = 'cancelled'; a.cancelReason = 'Consent to treatment withdrawn'; });
      out.push(future.length + ' upcoming session' + (future.length === 1 ? '' : 's') + ' cancelled');
      S.send(sups.concat(p.assignedTo && p.assignedTo !== me().id ? [p.assignedTo] : []), { kind: 'note', patientId: p.id, link: '#/patients/' + p.id + '?tab=record', subject: 'Consent to treatment withdrawn – ' + pseud(p), body: 'Upcoming sessions were cancelled.' });
    }
    if (before.students && !after.students) {
      const stu = S.user(p.assignedTo);
      if (stu && stu.role === 'student') {
        p.assignedTo = ''; p.status = 'referred';
        S.mirrorSpeech(p);
        future.forEach(function (a) { if (a.status === 'scheduled') a.coverNeeded = true; });
        S.upsert('referrals', { patientId: p.id, fromId: me().id, at: today, priority: 'Soon', status: 'pending', notes: 'Student consent withdrawn: allot to a qualified therapist.' });
        S.send([stu.id], { kind: 'note', patientId: p.id, subject: 'Case reassigned – ' + p.caseCode, body: 'The family withdrew consent for student clinicians. Your supervisor will reassign the case.' });
        S.send(sups, { kind: 'referral', patientId: p.id, link: '#/cases?tab=allot', subject: 'Reallot ' + pseud(p) + ': student consent withdrawn', body: 'Back on the "To allot" list. Upcoming sessions are flagged for cover.' });
        out.push('Case taken off ' + stu.name + ' and put back on the allotment list');
      }
      S.appointmentsFor(p.id).forEach(function (a) {
        if (a.date < today) return;
        const n = (a.observers || []).length;
        a.observers = (a.observers || []).filter(function (o) { const u = S.user(o.userId); return !u || u.role !== 'student'; });
        if (a.observers.length < n) out.push('Students removed as observers from upcoming sessions');
      });
    }
    if (before.shareReports && !after.shareReports) out.push('Reports to the family are blocked');
    if (before.reminders && !after.reminders) out.push('Appointment reminders stopped');
    if (before.teaching && !after.teaching) out.push('Coursework from this case can no longer be copied out of TJS');
    if (before.records && !after.records) {
      S.send(sups, { kind: 'note', patientId: p.id, link: '#/patients/' + p.id + '?tab=record', subject: 'Records consent withdrawn – ' + pseud(p), body: 'Review whether the record can be erased, or must be kept for a legal retention period.' });
      out.push('Supervisor asked to review the record for erasure (legal retention may apply)');
    }
    S.save();
    return out.filter(function (x, i, a) { return a.indexOf(x) === i; });
  }

  let lastEffects = {};

  function submitConsent(form) {
    const p = S.patient(form.dataset.pid);
    const err = form.querySelector('#consent-error');
    const v = function (n) { const el = form.querySelector('[name=' + n + ']'); return el ? el.value.trim() : ''; };
    const fail = function (m) { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center' }); };
    const decisions = C.PURPOSES.map(function (pp) { const x = form.querySelector('[name=p_' + pp.id + ']:checked'); return x ? { purpose: pp.id, action: x.value } : null; });
    if (decisions.some(function (d) { return !d; })) return fail('Answer yes or no for every item.');
    const rel = v('relationship'), method = (form.querySelector('[name=method]:checked') || {}).value;
    if ((rel === 'legal-guardian' || rel === 'nominated-rep') && !v('basis')) return fail('Choose the legal basis for deciding for this adult.');
    const ev = {};
    if (method === 'signature') {
      const c = document.getElementById('sig');
      if (!c.dataset.signed) return fail('Ask them to sign in the box.');
      ev.signature = c.toDataURL('image/png');
    }
    const idm = (form.querySelector('[name=identity]:checked') || {}).value;
    if (!idm) return fail('Choose how you checked who is giving consent (or "Not checked").');
    ev.identity = { method: idm };
    if (idm === 'id-seen') { if (!v('idType')) return fail('Say which ID document you saw.'); ev.identity.document = v('idType'); }
    if (idm === 'otp') {
      if (!form.dataset.otpSent) return fail('Send the code first.');
      if (v('otpCode') !== '123456') return fail('That code is not correct.');
      ev.identity.phone = L.maskPhone(v('otpPhone')); ev.identity.simulated = true;
    }
    if (method === 'paper' || method === 'thumbprint') {
      if (!v('scan')) return fail('Add a photo of the signed form.');
      ev.scan = v('scan');
    }
    const needWitness = form.dataset.access === '1' || method === 'thumbprint';
    if (needWitness) {
      if (!v('witnessName') || !v('witnessRole')) return fail('A witness name and role are needed.');
      ev.witness = { name: v('witnessName'), role: v('witnessRole') };
    }
    const interp = form.querySelector('[name=interpreter]');
    if (interp) { if (!interp.checked) return fail('Confirm that the notice was explained in this language.'); ev.explainedInLanguage = true; }
    const before = Object.assign({}, p.consent);
    const e = S.recordConsent({ patientId: p.id, decisions: decisions, giver: { name: v('giverName'), relationship: rel, basis: v('basis'), basisRef: v('basisRef') },
      noticeVersion: C.NOTICES.current, language: form.dataset.lang, method: form.dataset.access === '1' && method !== 'thumbprint' ? method : method, accessible: form.dataset.access === '1', evidence: ev });
    lastEffects[e.id] = consentEffects(p, before);
    go('#/consent-receipt/' + e.id + (form.dataset.next ? '?next=' + encodeURIComponent(form.dataset.next) : ''));
  }

  function viewConsentReceipt(id, params) {
    const e = S.state.consents.find(function (x) { return x.id === id; });
    const p = e && S.patient(e.patientId);
    if (!e || !p) return '<div class="empty"><p>Receipt not found.</p></div>';
    if (!canSee(p)) return noAccess();
    const n = C.notice(e.language, e.notice.version, noticeVars()), en = C.notice('en', e.notice.version, noticeVars());
    const ver = C.verify(S.state.consents, p.id);
    const fx = lastEffects[e.id] || [];
    const text = C.receiptText(e, n, { clinic: noticeVars().clinic, patient: p.caseCode + ' (' + L.initials(p.name) + ')' });
    return '<div class="no-print"><a class="back" href="#/patients/' + p.id + '?tab=record">‹ ' + esc(pseud(p)) + '</a></div>' +
      '<article class="card receipt" lang="' + esc(e.language) + '"><header class="card-head"><div><h1>Consent receipt</h1><p class="muted">' + esc(noticeVars().clinic) + ' · <code>' + esc(e.receiptId) + '</code></p></div>' +
      (e.demo ? '<span class="badge badge-warn">Demo</span>' : '') + '</header>' +
      '<dl class="kv"><div><dt>Patient</dt><dd>' + esc(p.caseCode + ' (' + L.initials(p.name) + ')') + '</dd></div>' +
      '<div><dt>Given by</dt><dd>' + esc(e.giver.name || '—') + ' · ' + esc(C.RELATIONSHIPS[e.giver.relationship] || e.giver.relationship) + (e.giver.basis ? '<div class="small">' + esc(e.giver.basis) + (e.giver.basisRef ? ' · ' + esc(e.giver.basisRef) : '') + '</div>' : '') + '</dd></div>' +
      '<div><dt>When</dt><dd>' + esc(fmtStamp(e.at)) + '</dd></div>' +
      '<div><dt>Notice</dt><dd>Version ' + esc(e.notice.version) + ' · ' + esc((C.LANGUAGES[e.language] || C.LANGUAGES.en).name) + (e.accessible ? ' · accessible format' : '') + '</dd></div>' +
      '<div><dt>How</dt><dd>' + esc(C.METHODS[e.method] || e.method) + (e.evidence && e.evidence.witness ? '<div class="small">Witness: ' + esc(e.evidence.witness.name) + ', ' + esc(e.evidence.witness.role) + '</div>' : '') +
      (e.evidence && e.evidence.otpSimulated ? '<div class="small muted">Demo: simulated code, no SMS sent</div>' : '') + '</dd></div>' +
      (e.evidence && e.evidence.identity ? '<div><dt>Identity</dt><dd>' + esc(C.IDENTITY[e.evidence.identity.method] || e.evidence.identity.method) +
        (e.evidence.identity.document ? ' (' + esc(e.evidence.identity.document) + ')' : '') + (e.evidence.identity.phone ? ' · ' + esc(e.evidence.identity.phone) : '') +
        (e.evidence.identity.simulated ? '<div class="small muted">Demo: simulated code, no SMS sent</div>' : '') + '</dd></div>' : '') +
      '<div><dt>Recorded by</dt><dd>' + esc(userName(e.recordedBy)) + '</dd></div></dl>' +
      '<table class="tbl"><tbody>' + e.decisions.map(function (d) {
        return '<tr><td>' + esc(n.purposes[d.purpose].label) + (e.language !== 'en' ? '<div class="small muted" lang="en">' + esc(en.purposes[d.purpose].label) + '</div>' : '') + '</td>' +
          '<td class="nowrap"><span class="badge ' + (d.action === 'grant' ? 'badge-good' : 'badge-muted') + '">' + esc(C.ACTIONS[d.action]) + '</span></td></tr>';
      }).join('') + '</tbody></table>' +
      (e.evidence && e.evidence.signature ? '<p class="small muted">Signature</p><img class="sig-img" src="' + esc(e.evidence.signature) + '" alt="Signature">' : '') +
      (fx.length ? '<div class="callout"><strong>Applied straight away</strong><ul class="plain small">' + fx.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
      '<p class="small">' + esc(n.rights) + '</p>' +
      '<p class="small muted">Seal <code class="hash">' + esc(e.hash) + '</code> · ledger ' + (ver.ok ? '✓ intact (' + ver.count + ' entries)' : '⚠ ' + esc(ver.problems[0])) + '</p></article>' +
      '<div class="actions wrap no-print"><button class="btn btn-primary" data-action="print">Print or save as PDF</button>' +
      '<button class="btn" data-action="copy-consent-receipt" data-id="' + e.id + '" data-text="' + esc(text) + '">Copy as text</button>' +
      (params.next ? '<a class="btn" href="' + esc(params.next) + '">Continue ›</a>' : '') + '</div>' +
      '<p class="small muted no-print">Give the family a copy: print it, or copy the text into a message. Sending it to their phone directly comes with the online version.</p>';
  }

  /* The consent part of a patient's record: where each purpose stands, what needs asking again, and the ledger. */
  function consentSection(p) {
    const cur = consentStatus(p), chain = C.forPatient(S.state.consents, p.id), review = C.reviewNeeded(p, S.state.consents, L.todayISO(), region().adultAge);
    const ver = C.verify(S.state.consents, p.id), en = C.notice('en', null, noticeVars());
    const can = canRecordConsent(p);
    let html = '<section class="card"><div class="card-head"><h2>Consent</h2>' + (can ? '<a class="btn btn-sm btn-primary" href="#/consent/' + p.id + '">Record consent</a>' : '') + '</div>';
    if (review.length) html += '<div class="callout warn"><strong>Ask again</strong><ul class="plain small">' + review.map(function (r) { return '<li>' + esc(r.text) + '</li>'; }).join('') + '</ul></div>';
    html += '<div class="table-wrap"><table class="tbl"><thead><tr><th>Purpose</th><th>Now</th><th>Since</th><th></th></tr></thead><tbody>' + C.PURPOSES.map(function (pp) {
      const c = cur[pp.id];
      return '<tr><td>' + esc(en.purposes[pp.id].label) + (pp.kind === 'clinical' ? ' <span class="badge">Clinical</span>' : '') + '</td>' +
        '<td>' + (c ? '<span class="badge ' + (c.action === 'grant' ? 'badge-good' : 'badge-muted') + '">' + esc(C.ACTIONS[c.action]) + '</span>' : '<span class="muted small">Not asked</span>') + '</td>' +
        '<td class="small nowrap">' + (c ? esc(L.formatDate(c.at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })) : '') + '</td>' +
        '<td>' + (can && c && c.action === 'grant' ? '<button class="btn btn-sm btn-ghost" data-action="withdraw-consent" data-id="' + p.id + '" data-purpose="' + pp.id + '">Withdraw</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    html += '<p class="small">' + reminderLine(p) + '</p>';
    if (chain.length) {
      html += '<details><summary class="small">Consent ledger: ' + chain.length + ' entr' + (chain.length === 1 ? 'y' : 'ies') + ' · ' + (ver.ok ? 'seals intact ✓' : '<strong>⚠ ' + esc(ver.problems.join('; ')) + '</strong>') + '</summary><ol class="timeline">' +
        chain.slice().reverse().map(function (e) {
          return '<li><span class="muted small">' + esc(fmtStamp(e.at)) + '</span> <a href="#/consent-receipt/' + e.id + '">' + esc(e.receiptId) + '</a> · ' + esc(e.giver.name || '—') + ' (' + esc(C.RELATIONSHIPS[e.giver.relationship] || '') + ') · ' +
            esc(C.METHODS[e.method] || e.method) + '<div class="small">' + e.decisions.map(function (d) { return esc(en.purposes[d.purpose].label) + ': ' + esc(C.ACTIONS[d.action]); }).join(' · ') + '</div></li>';
        }).join('') + '</ol><p class="small muted">Entries are never edited. A change of mind is a new entry, and each entry’s seal includes the one before it, so any later change shows up here.</p></details>';
    }
    return html + '</section>';
  }

  function withdrawForm(pid, purpose) {
    const p = S.patient(pid), label = C.notice('en', null, noticeVars()).purposes[purpose].label;
    openModal('Withdraw: ' + label, '<p class="small">Withdrawing stops this from now on. It does not undo what was done before.</p>' +
      '<div class="grid-2"><label>Who is withdrawing<input name="giverName" required></label><label>Relationship<select name="relationship" required>' + opt('', 'Choose…', true) +
      Object.keys(C.RELATIONSHIPS).map(function (k) { return opt(k, C.RELATIONSHIPS[k]); }).join('') + '</select></label></div>' +
      '<label>How they told us<select name="method" required>' + opt('', 'Choose…', true) + ['in-person', 'phone', 'written'].map(function (k) { return opt(k, C.METHODS[k]); }).join('') + '</select></label>' +
      '<label>Note<textarea name="note" rows="2"></textarea></label>' +
      (purpose === 'treatment' ? '<p class="small"><strong>Upcoming sessions will be cancelled.</strong></p>' : purpose === 'students' ? '<p class="small"><strong>If a student has this case, it goes back on the allotment list.</strong></p>' : ''),
    function (fd) {
      const before = Object.assign({}, p.consent);
      const e = S.recordConsent({ patientId: p.id, decisions: [{ purpose: purpose, action: 'withdraw' }], giver: { name: fd.get('giverName').trim(), relationship: fd.get('relationship') },
        method: fd.get('method'), note: fd.get('note').trim(), language: 'en' });
      lastEffects[e.id] = consentEffects(p, before);
      toast('Withdrawn · ' + (lastEffects[e.id].join('; ') || 'recorded'));
    });
  }

  function speak(text, lang) {
    if (!('speechSynthesis' in window)) { toast('Reading aloud is not available in this browser.'); return; }
    const code = (C.LANGUAGES[lang] || C.LANGUAGES.en).voice;
    const voices = speechSynthesis.getVoices();
    const voice = voices.find(function (v) { return v.lang === code; }) || voices.find(function (v) { return v.lang.indexOf(code.slice(0, 2)) === 0; });
    if (voices.length && !voice) toast('No ' + C.LANGUAGES[lang].name + ' voice on this device: please read it to them.');
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = code; if (voice) u.voice = voice; u.rate = 0.9;
    speechSynthesis.speak(u);
  }

  Object.assign(ACTIONS, {
    'consent-read': function (el) { speak(el.dataset.text, el.dataset.lang); },
    'sig-clear': function () { const c = document.getElementById('sig'); c.getContext('2d').clearRect(0, 0, c.width, c.height); delete c.dataset.signed; },
    'otp-send': function () {
      const form = document.getElementById('consent-form');
      if (!S.isDemo()) { toast('Codes need the online version with an SMS provider.'); return; }
      form.dataset.otpSent = '1';
      document.getElementById('otp-note').innerHTML = '<strong>Demo code: 123456</strong> <span class="muted">(in the demo no SMS is sent)</span>';
    },
    'withdraw-consent': function (el) { withdrawForm(el.dataset.id, el.dataset.purpose); },
    'copy-consent-receipt': function (el) { copyText(el.dataset.text); },
    'print': function () { window.print(); }
  });
  Object.assign(SUBMITS, { 'consent-form': function (form) { submitConsent(form); } });

  document.addEventListener('change', function (ev) {
    const form = ev.target.closest('#consent-form');
    if (!form) return;
    consentFormState(form);
    if (ev.target.name === 'scanFile' && ev.target.files[0]) {
      readScan(ev.target.files[0]).then(function (url) {
        form.querySelector('[name=scan]').value = url;
        const img = form.querySelector('.scan-preview'); img.src = url; img.hidden = false;
      }, function (e) { toast(e.message); });
    }
  });

  /* ---------- workspaces: demo (fake data) and clinic (real data) ---------- */

  function welcomeScreen() {
    return '<div class="lock"><div class="card lock-card welcome"><h1>Welcome to TJS</h1>' +
      '<p class="muted">Speech diagnostics and therapy: referrals, timetable, goals, sessions, consent and reports.</p>' +
      '<div class="ws-choice"><button class="ws-btn" data-action="choose-workspace" data-ws="demo"><strong>Try the demo</strong><span>A full fake clinic with demo accounts. Nothing real goes in.</span></button>' +
      '<button class="ws-btn" data-action="choose-workspace" data-ws="clinic"><strong>Set up my clinic</strong><span>Starts empty. You create the first supervisor account and an encryption passphrase.</span></button></div>' +
      '<p class="small muted">The two are kept apart on this device. You can switch at any time from the sign-in screen.</p></div></div>';
  }

  function setupScreen() {
    return '<div class="lock"><form id="setup-form" class="card lock-card"><h1>Set up your clinic</h1>' +
      '<p class="muted">You will be the first clinical supervisor. You then create everyone else’s accounts.</p>' +
      '<div class="grid-2"><label>Clinic name<input name="clinic" required value=""></label>' +
      '<label>Country<select name="region">' + Object.keys(R.REGIONS).map(function (k) { return opt(k, R.REGIONS[k].name, k === 'IN'); }).join('') + '</select></label></div>' +
      '<div class="grid-2"><label>Your name<input name="name" required autocomplete="name"></label><label>Your email<input name="email" type="email" required autocomplete="username"></label></div>' +
      '<div class="grid-2"><label>Your password<input type="password" name="p1" minlength="10" required autocomplete="new-password"></label><label>Repeat password<input type="password" name="p2" minlength="10" required autocomplete="new-password"></label></div>' +
      '<h2>Encrypt this device’s data</h2><p class="small">Patients can only be added once the data is encrypted. Choose a passphrase of at least 10 characters, different from your password. <strong>If it is lost, the data cannot be recovered</strong>, so keep it somewhere safe and make backups.</p>' +
      '<div class="grid-2"><label>Passphrase<input type="password" name="k1" minlength="10" required autocomplete="new-password"></label><label>Repeat passphrase<input type="password" name="k2" minlength="10" required autocomplete="new-password"></label></div>' +
      '<p class="form-error" id="setup-error" hidden></p>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Create clinic</button></div>' +
      '<p class="small"><button type="button" class="link" data-action="choose-workspace" data-ws="demo">Open the demo instead</button></p></form></div>';
  }

  function demoBanner() {
    return '<div class="demo-banner" role="note"><strong>Demo – fake data only.</strong> <span>Don’t enter real patients here.</span>' +
      '<span class="demo-actions">' + (me().role === 'supervisor' || !S.isServer() ? '<button class="btn btn-sm" data-action="fake-patients">+ Generate fake patients</button>' : '') +
      (!S.isServer() ? '<button class="btn btn-sm" data-action="reset-demo">Reset demo</button><button class="btn btn-sm" data-action="choose-workspace" data-ws="clinic">Go to my clinic</button>' : '') + '</span></div>';
  }

  /* Patients can be added only once the data is encrypted (the demo is fake data). */
  function patientsAllowed() {
    if (S.isDemo()) return '';
    if (S.isServer()) return S.serverInfo().encryptedAtRest ? '' : 'The clinic server is not encrypting its data. Start it with THERAPY_DATA_PASSPHRASE set before adding patients.';
    return S.hasPassphrase() ? '' : 'Set an encryption passphrase in Privacy & settings before adding patients.';
  }

  /* Newly registered or newly allotted patients, shown where each role starts its day. */
  function newPatientsCard() {
    const u = me(), since = L.addDays(L.todayISO(), -14);
    const fresh = visiblePatients().filter(function (p) {
      const at = (p.allottedAt || '').slice(0, 10) || (p.registeredAt || '').slice(0, 10) || (p.referredAt || '');
      if (!at || at < since) return false;
      if (u.role === 'therapist' || u.role === 'student') return p.assignedTo === u.id;
      if (u.role === 'diagnostician') return p.status === 'waiting';
      return true;
    }).sort(function (a, b) { return String(b.registeredAt || b.allottedAt || '').localeCompare(String(a.registeredAt || a.allottedAt || '')); });
    if (!fresh.length) return '';
    const label = { supervisor: 'New patients (last 14 days)', therapist: 'Newly allotted to you', student: 'Newly allotted to you', diagnostician: 'New on the waiting list' }[u.role];
    return '<section class="card new-patients"><div class="card-head"><h2>' + esc(label) + ' <span class="rb-count">' + fresh.length + '</span></h2></div><ul class="list flat">' +
      fresh.slice(0, 6).map(function (p) {
        return '<li><a class="row" href="#/patients/' + p.id + '"><div><strong>' + esc(nm(p)) + '</strong> ' + caseTag(p) + statusPill(p) + '<div class="muted small">' + esc(p.caseCode) + (p.assignedTo ? ' · ' + esc(userName(p.assignedTo)) : '') + '</div></div><span class="chev" aria-hidden="true">›</span></a></li>';
      }).join('') + '</ul>' + (fresh.length > 6 ? '<p class="small"><a href="#/patients">All patients ›</a></p>' : '') + '</section>';
  }

  Object.assign(ACTIONS, {
    'choose-workspace': function (el) { S.chooseWorkspace(el.dataset.ws); },
    'fake-patients': function () {
      try {
        const made = S.generateFake(6);
        toast(made.length + ' fake patients added: waiting list, to allot, in therapy and discharged');
        render();
      } catch (e) { toast(e.message); }
    },
    'clean-start': function () {
      ask('Clean start: delete every patient, every account (including yours) and all settings on this device? Deletion receipts are kept. You then create a new first supervisor.', 'Delete everything').then(function (ok) {
        if (!ok) return;
        S.cleanStart().then(function () { route = '#/'; render(); toast('Clean start: create the first supervisor'); });
      });
    }
  });
  Object.assign(SUBMITS, {
    'structure-form': function (form) { submitStructure(form); },
    'setup-form': function (form) {
      const v = function (n) { return form.querySelector('[name=' + n + ']').value; };
      const err = document.getElementById('setup-error');
      const fail = function (m) { err.textContent = m; err.hidden = false; };
      if (v('p1') !== v('p2')) return fail('The passwords don’t match.');
      if (v('k1') !== v('k2')) return fail('The passphrases don’t match.');
      if (v('k1') === v('p1')) return fail('Use a passphrase that is different from your password.');
      if (!S.cryptoAvailable()) return fail('This browser cannot encrypt data here. Open TJS from a file or over https in an up-to-date browser.');
      S.createFirstSupervisor(v('name').trim(), v('email').trim(), v('p1'), v('clinic').trim())
        .then(function () { S.state.settings.region = v('region'); S.save(); })
        .then(function () { return S.setPassphrase(v('k1')); })
        .then(function () { S.audit('Turned on encryption'); lastActivity = Date.now(); go('#/structure?setup=1'); }, function (e) { fail(e.message); });
    }
  });

  /* ---------- files: scanned reports, letters, photos, voice notes, videos ---------- */

  const FILE_CATEGORIES = ['Scanned report', 'Referral letter', 'Hearing test / audiogram', 'Previous therapy report', 'School report', 'Medical report',
    'Consent form (paper)', 'Photo', 'Voice recording', 'Video', 'Other'];
  const FILE_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,audio/*,video/*,.pdf,.ogg,.opus,.m4a,.mp3,.mp4';
  const SOURCE_LABEL = { upload: 'Added here', camera: 'Photo taken here', share: 'Shared from another app', email: 'From email', whatsapp: 'From WhatsApp' };

  function fileIcon(type) { return /^image/.test(type) ? '🖼' : /pdf/.test(type) ? '📄' : /^audio/.test(type) ? '🎙' : /^video/.test(type) ? '🎬' : '📎'; }
  function fileSize(n) { return n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }
  function guessCategory(type) { return /^audio/.test(type) ? 'Voice recording' : /^video/.test(type) ? 'Video' : /^image/.test(type) ? 'Scanned report' : 'Scanned report'; }
  function canChangeFile(a) { return me().role === 'supervisor' || a.addedBy === me().id; }
  function unfiled() { return S.state.attachments.filter(function (a) { return !a.patientId && (me().role === 'supervisor' || a.addedBy === me().id); }); }

  function addZone(pid) {
    return '<section class="card dropzone" data-patient="' + esc(pid || '') + '"><h2>Add files</h2>' +
      '<p class="small">Scanned reports, letters, audiograms, photos, voice notes and videos, up to 25 MB each. <strong>Drag files here</strong> – also straight out of your email – or:</p>' +
      '<div class="actions wrap"><label class="btn btn-primary">Choose files<input type="file" class="file-pick" data-patient="' + esc(pid || '') + '" multiple accept="' + FILE_ACCEPT + '" hidden></label>' +
      '<label class="btn">Take a photo<input type="file" class="file-pick" data-patient="' + esc(pid || '') + '" data-source="camera" accept="image/*" capture="environment" hidden></label></div>' +
      '<div class="grid-2"><label>What is it<select id="file-cat">' + opt('', 'Work it out from the file', true) + FILE_CATEGORIES.map(function (c) { return opt(c, c); }).join('') + '</select></label>' +
      '<label>Note (optional)<input id="file-note" maxlength="200" placeholder="e.g. ENT report, March 2026"></label></div>' +
      '<p class="small muted">Files are encrypted ' + (S.isServer() ? 'on the clinic server' : 'on this device, with this patient’s own key') + ', and erased with the patient. Voice notes and videos of a patient need the family’s agreement: note it in their consent.</p></section>';
  }

  function fileRow(a, withPatient) {
    const p = a.patientId && S.patient(a.patientId);
    return '<li class="file-row"><span class="file-icon" aria-hidden="true">' + fileIcon(a.type) + '</span><div class="file-main"><strong>' + esc(a.name) + '</strong>' +
      '<div class="muted small">' + esc(a.category) + ' · ' + esc(fileSize(a.size)) + ' · ' + esc(fmtStamp(a.addedAt)) + ' · ' + esc(userName(a.addedBy)) +
      (a.source !== 'upload' ? ' · ' + esc(SOURCE_LABEL[a.source] || a.source) : '') + (withPatient && p ? ' · ' + esc(pseud(p)) : '') + '</div>' +
      (a.note ? '<div class="small">' + esc(a.note) + '</div>' : '') + '</div>' +
      '<div class="file-actions"><button class="btn btn-sm" data-action="file-view" data-id="' + a.id + '">Open</button>' +
      '<button class="btn btn-sm btn-ghost" data-action="file-save" data-id="' + a.id + '">Save a copy</button>' +
      (canChangeFile(a) && a.patientId ? '<button class="btn btn-sm btn-ghost" data-action="file-move" data-id="' + a.id + '">Move</button>' : '') +
      (canChangeFile(a) ? '<button class="btn btn-sm btn-ghost" data-action="file-delete" data-id="' + a.id + '">Delete</button>' : '') + '</div></li>';
  }

  function filesTab(p) {
    const list = S.state.attachments.filter(function (a) { return a.patientId === p.id; }).sort(function (a, b) { return b.addedAt.localeCompare(a.addedAt); });
    return addZone(p.id) + '<section class="card"><h2>Files (' + list.length + ')</h2>' +
      (list.length ? '<ul class="list flat files">' + list.map(function (a) { return fileRow(a, false); }).join('') + '</ul>' : '<p class="muted small">No files yet.</p>') + '</section>';
  }

  function viewFilesToFile(params) {
    const list = unfiled().sort(function (a, b) { return b.addedAt.localeCompare(a.addedAt); });
    const pats = visiblePatients().filter(function (p) { return p.status !== 'discharged'; });
    let html = '<header class="page-head"><div><h1>Files to file</h1><p class="muted">Files with no patient yet. Choose whose they are.</p></div></header>';
    if (params.shared === 'failed') html += '<div class="callout warn"><strong>The shared file could not be received.</strong><span>Try again, or save it on the phone and add it below.</span></div>';
    html += list.length ? '<section class="card"><ul class="list flat files">' + list.map(function (a) {
      return '<li class="file-row unfiled"><span class="file-icon" aria-hidden="true">' + fileIcon(a.type) + '</span><div class="file-main"><strong>' + esc(a.name) + '</strong>' +
        '<div class="muted small">' + esc(fileSize(a.size)) + ' · ' + esc(fmtStamp(a.addedAt)) + ' · ' + esc(SOURCE_LABEL[a.source] || a.source) + (a.from ? ' · from ' + esc(a.from) : '') + '</div>' +
        (a.note ? '<div class="small">' + esc(a.note) + '</div>' : '') +
        '<div class="grid-2 file-to"><label>Patient<select data-file-patient="' + a.id + '">' + opt('', 'Choose…', true) + pats.map(function (p) { return opt(p.id, p.caseCode + ' · ' + nm(p)); }).join('') + '</select></label>' +
        '<label>What is it<select data-file-cat="' + a.id + '">' + FILE_CATEGORIES.map(function (c) { return opt(c, c, c === (a.category === 'Other' ? guessCategory(a.type) : a.category)); }).join('') + '</select></label></div></div>' +
        '<div class="file-actions"><button class="btn btn-sm btn-primary" data-action="file-file" data-id="' + a.id + '">File it</button>' +
        '<button class="btn btn-sm" data-action="file-view" data-id="' + a.id + '">Open</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="file-delete" data-id="' + a.id + '">Delete</button></div></li>';
    }).join('') + '</ul></section>' : '<div class="empty"><p>Nothing waiting to be filed.</p></div>';
    html += addZone('');
    html += '<section class="card"><h2>How files get here</h2><ul class="small plain how-files">' +
      '<li><strong>WhatsApp (Android):</strong> install TJS (browser menu → <em>Install app</em>). In WhatsApp, open the chat, press and hold the photo, PDF or voice note → <em>Share</em> → <strong>TJS</strong>. It appears here.</li>' +
      '<li><strong>iPhone:</strong> in WhatsApp, <em>Share → Save to Files</em>, then <em>Choose files</em> above.</li>' +
      '<li><strong>Email:</strong> on a computer, drag the attachment from Gmail or Outlook onto the box above, or save it and choose it.</li>' +
      '<li><strong>Scanner or phone camera:</strong> scan to PDF or JPG and add it, or use <em>Take a photo</em>.</li>' +
      '<li><strong>Automatically from the clinic’s email address or WhatsApp Business number:</strong> comes with the online version (it needs a server to receive them).</li></ul>' +
      '<p class="small muted">After sharing, delete the file from the phone’s gallery and downloads, and from the chat if your clinic’s policy says so: TJS keeps the encrypted copy.</p></section>';
    return html;
  }

  /* Add picked or dropped files one by one, then say what happened. */
  function addFiles(files, pid, source) {
    const cat = document.getElementById('file-cat'), note = document.getElementById('file-note');
    const list = Array.prototype.slice.call(files);
    if (!list.length) return;
    const blocked = pid && patientsAllowed();
    if (blocked) { toast(blocked); return; }
    toast('Adding ' + list.length + ' file' + (list.length === 1 ? '' : 's') + '…');
    let ok = 0, dup = 0;
    const errors = [];
    list.reduce(function (p, f) {
      return p.then(function () {
        return S.addFile(f, { patientId: pid, category: (cat && cat.value) || guessCategory(f.type), note: note ? note.value.trim() : '', source: source || 'upload' })
          .then(function (m) { ok++; if (m.duplicate) dup++; }, function (e) { errors.push(e.message); });
      });
    }, Promise.resolve()).then(function () {
      render();
      toast((ok ? ok + ' file' + (ok === 1 ? '' : 's') + ' added' + (dup ? ' (' + dup + ' already here before)' : '') : 'Nothing added') + (errors.length ? '. ' + errors.join(' ') : ''));
    });
  }

  let viewerUrl = null;
  function showFile(id) {
    const a = S.state.attachments.find(function (x) { return x.id === id; });
    S.openFile(id).then(function (blob) {
      const dlg = document.getElementById('viewer');
      if (viewerUrl) URL.revokeObjectURL(viewerUrl);
      viewerUrl = URL.createObjectURL(blob);
      const body = /^image/.test(a.type) ? '<img src="' + viewerUrl + '" alt="' + esc(a.name) + '">'
        : /^audio/.test(a.type) ? '<audio controls src="' + viewerUrl + '"></audio>'
        : /^video/.test(a.type) ? '<video controls src="' + viewerUrl + '"></video>'
        : '<p>PDFs open in a new tab.</p><a class="btn btn-primary" href="' + viewerUrl + '" target="_blank" rel="noopener">Open PDF</a>';
      dlg.innerHTML = '<div class="viewer"><header class="notice-head"><div><h2>' + esc(a.name) + '</h2><p class="muted small">' + esc(a.category) + ' · ' + esc(fileSize(a.size)) + '</p></div>' +
        '<button class="btn btn-ghost" data-action="viewer-close" aria-label="Close">✕</button></header><div class="viewer-body">' + body + '</div></div>';
      dlg.onclose = function () { dlg.innerHTML = ''; if (viewerUrl) { URL.revokeObjectURL(viewerUrl); viewerUrl = null; } };
      dlg.onclick = function (ev) { if (ev.target === dlg) dlg.close(); };
      dlg.showModal();
    }, function (e) { toast(e.message); });
  }

  function saveFile(id) {
    const a = S.state.attachments.find(function (x) { return x.id === id; });
    S.openFile(id).then(function (blob) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob); link.download = a.name;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
      S.audit('Saved a copy of a file', a.patientId, a.category);
      toast('Saved. The copy on this computer is not encrypted: delete it when you are done.');
    }, function (e) { toast(e.message); });
  }

  function moveFileForm(id) {
    const a = S.state.attachments.find(function (x) { return x.id === id; });
    openModal('Move file', '<p class="small">' + esc(a.name) + '</p><label>Move to<select name="pid" required>' + opt('', 'Choose…', true) +
      visiblePatients().filter(function (p) { return p.id !== a.patientId; }).map(function (p) { return opt(p.id, p.caseCode + ' · ' + nm(p)); }).join('') + '</select></label>',
    function (fd) { S.fileTo(id, fd.get('pid')).then(function () { toast('Moved'); render(); }, function (e) { toast(e.message); }); });
  }

  Object.assign(ACTIONS, {
    'file-view': function (el) { showFile(el.dataset.id); },
    'file-save': function (el) { saveFile(el.dataset.id); },
    'file-move': function (el) { moveFileForm(el.dataset.id); },
    'viewer-close': function () { document.getElementById('viewer').close(); },
    'file-delete': function (el) {
      ask('Delete this file? It cannot be undone.', 'Delete').then(function (ok) { if (ok) S.deleteFile(el.dataset.id).then(function () { toast('File deleted'); render(); }); });
    },
    'file-file': function (el) {
      const pid = document.querySelector('[data-file-patient="' + el.dataset.id + '"]').value;
      if (!pid) { toast('Choose the patient first.'); return; }
      S.fileTo(el.dataset.id, pid, document.querySelector('[data-file-cat="' + el.dataset.id + '"]').value)
        .then(function () { toast('Filed under ' + pseud(S.patient(pid))); render(); }, function (e) { toast(e.message); });
    }
  });

  document.addEventListener('change', function (ev) {
    const t = ev.target;
    if (t.classList && t.classList.contains('file-pick') && t.files.length) { addFiles(t.files, t.dataset.patient || '', t.dataset.source); t.value = ''; }
  });
  document.addEventListener('dragover', function (ev) {
    const z = ev.target.closest && ev.target.closest('.dropzone');
    if (!z) return;
    ev.preventDefault(); z.classList.add('over');
  });
  document.addEventListener('dragleave', function (ev) { const z = ev.target.closest && ev.target.closest('.dropzone'); if (z && !z.contains(ev.relatedTarget)) z.classList.remove('over'); });
  document.addEventListener('drop', function (ev) {
    const z = ev.target.closest && ev.target.closest('.dropzone');
    if (!z) return;
    ev.preventDefault(); z.classList.remove('over');
    if (ev.dataTransfer && ev.dataTransfer.files.length) addFiles(ev.dataTransfer.files, z.dataset.patient || '', 'upload');
  });

  /* Files shared into TJS from WhatsApp or another app: take them in once someone is signed in. */
  let takingShared = false;
  function collectShared() {
    if (takingShared || !S.currentUser() || S.isLocked()) return;
    takingShared = true;
    S.takeSharedFiles().then(function (list) {
      takingShared = false;
      const ok = list.filter(function (x) { return !x.error; });
      if (!list.length) return;
      toast(ok.length + ' shared file' + (ok.length === 1 ? '' : 's') + ' received' + (list.length > ok.length ? '; ' + (list.length - ok.length) + ' not accepted (type or size)' : '') + '. Choose the patient.');
      if (route.indexOf('#/files-to-file') === 0) render(); else go('#/files-to-file');
    }, function () { takingShared = false; });
  }

  /* ---------- letters and emails: report to the family, thanks to the referrer ---------- */

  function lettersFor(pid) { return S.state.letters.filter(function (l) { return l.patientId === pid; }).sort(function (a, b) { return b.at.localeCompare(a.at); }); }
  function letterSent(a, kind) { return S.state.letters.some(function (l) { return l.assessmentId === a.id && l.kind === kind && l.status === 'sent'; }); }
  function emailOf(text) { const m = /[^\s<>,;]+@[^\s<>,;]+\.[a-z]{2,}/i.exec(text || ''); return m ? m[0] : ''; }

  /* Completed assessments still waiting for the family report or the referrer's thank-you. */
  /* A completed evaluation, shaped like a speech assessment so the letter drafts and lists can use it. */
  function evalAsAssessment(ev) {
    if (!ev) return null;
    const d = ev.data || {}, t = L.TEMPLATES[ev.template] || {};
    return { id: ev.id, patientId: ev.patientId, date: ev.date, assessorId: ev.assessorId, status: ev.status, deptId: ev.deptId,
      diagnosis: L.evaluationSummary(ev) || t.label || '', severity: '', recommendations: d.plan || d.recommendations || '', referrerName: '', referrerEmail: '',
      noFamilyLetter: ev.noFamilyLetter, noReferrerLetter: true, _ev: ev };
  }
  function anyAssessment(id) { return S.assessment(id) || evalAsAssessment(S.evaluation(id)); }

  function lettersDue(deptId) {
    const u = me(), out = [];
    const dept = deptId ? S.dept(deptId) : null;
    const speechDx = !dept || dept.discipline === 'slp-dx';
    const mine = function (assessorId, dId) { return L.isOrgLead(u) || assessorId === u.id || (u.role === 'supervisor' && (!dId || u.deptId === dId || !u.deptId)); };
    S.state.evaluations.filter(function (ev) { return ev.status === 'completed' && (!deptId || ev.deptId === deptId) && mine(ev.assessorId, ev.deptId); }).forEach(function (ev) {
      const p = S.patient(ev.patientId), a = evalAsAssessment(ev);
      if (p && !letterSent(a, 'family-report') && !ev.noFamilyLetter) out.push({ a: a, p: p, kind: 'family-report' });
    });
    if (!speechDx) return out;
    S.state.assessments.filter(function (a) { return a.status === 'completed' && (u.role === 'supervisor' || a.assessorId === u.id); }).forEach(function (a) {
      const p = S.patient(a.patientId);
      if (!p) return;
      if (!letterSent(a, 'family-report') && !a.noFamilyLetter) out.push({ a: a, p: p, kind: 'family-report' });
      if (!letterSent(a, 'referrer-thanks') && !a.noReferrerLetter) out.push({ a: a, p: p, kind: 'referrer-thanks' });
    });
    return out;
  }

  function letterChips(a) {
    return ['family-report', 'referrer-thanks'].map(function (k) {
      const sent = letterSent(a, k), skipped = k === 'family-report' ? a.noFamilyLetter : a.noReferrerLetter;
      return '<button class="badge ' + (sent ? 'badge-good' : skipped ? 'badge-muted' : 'badge-warn') + '" data-action="letter-new" data-assessment="' + a.id + '" data-kind="' + k + '">' +
        (k === 'family-report' ? 'Report to family' : 'Thanks to referrer') + ': ' + (sent ? 'sent ✓' : skipped ? 'not needed' : 'to send') + '</button>';
    }).join(' ');
  }

  function letterForm(opts) {
    const a = opts.assessmentId && anyAssessment(opts.assessmentId);
    const p = S.patient(opts.patientId || (a && a.patientId));
    const old = opts.id && S.state.letters.find(function (l) { return l.id === opts.id; });
    const kind = old ? old.kind : opts.kind || 'other';
    const r = a && S.state.referrals.find(function (x) { return x.assessmentId === a.id; });
    const draft = old || L.letterDraft(kind, { clinic: S.state.settings.messaging.clinicName, assessor: a ? userName(a.assessorId) : me().name, patient: p, assessment: a,
      dept: a && a.deptId ? deptName(a.deptId) : '', nextDept: a && !a.deptId ? deptName((S.departments().find(function (d) { return d.discipline === 'slp'; }) || {}).id) : '',
      referrerName: a && a.referrerName, referred: !!r, closed: p.status === 'discharged' });
    const to = old ? old.to : kind === 'family-report' ? emailOf(p.contact) : kind === 'referrer-thanks' ? (a && a.referrerEmail) || '' : '';
    const needs = kind === 'family-report' ? (p.consent && p.consent.shareReports ? '' : 'No consent to send reports to the family. Record it first (Details & consent).')
      : kind === 'referrer-thanks' ? (p.consent && p.consent.records ? '' : 'No consent to keep records and share a summary with the referrer yet. Record consent first.') : '';
    openModal(L.LETTER_KINDS[kind] + ' – ' + pseud(p),
      (needs ? '<div class="callout warn"><strong>' + esc(needs) + '</strong></div>' : '') +
      '<label>To (email)<input name="to" type="email" value="' + esc(to) + '" placeholder="' + (kind === 'referrer-thanks' ? 'Referrer’s email – add it to the assessment to fill it in next time' : 'name@example.com') + '"></label>' +
      '<label>Subject<input name="subject" required value="' + esc(draft.subject) + '"></label>' +
      '<label>Message<textarea name="body" rows="14" required>' + esc(draft.body) + '</textarea></label>' +
      '<p class="small muted">Check the address twice. Ordinary email is not end-to-end encrypted, so send only what the person needs; the subject has no health details. ' +
      (kind === 'referrer-thanks' ? 'The draft uses initials and the case code: add the full name only if your clinic’s policy allows. ' : '') + '</p>' +
      (canSendMail() ? attachPicker(p, old) : '') +
      (old && old.status === 'failed' ? '<div class="callout warn"><strong>Last attempt failed</strong><span>' + esc(old.error || '') + '</span></div>' : '') +
      '<div class="actions wrap">' + (canSendMail() ? '<button type="submit" class="btn btn-primary" name="intent" value="send">Send now' + (mailStatus.demo ? ' (demo)' : '') + '</button>' : '') +
      '<button type="button" class="btn' + (canSendMail() ? '' : ' btn-primary') + '" data-action="letter-mail">Open in my email program</button><button type="button" class="btn" data-action="letter-copy">Copy the text</button></div>' +
      (S.isServer() && !canSendMail() ? '' : '') +
      '<label class="check"><input type="checkbox" name="sent"' + (old && old.status === 'sent' ? ' checked' : '') + '> I have sent it myself</label>' +
      (kind !== 'other' && a && !old ? '<label class="check"><input type="checkbox" name="notNeeded"> Not needed for this patient</label>' : ''),
    function (fd, form) {
      const sendNow = form.dataset.intent === 'send';
      if (needs && (fd.get('sent') || sendNow)) { toast(needs); return false; }
      if (sendNow && !fd.get('to').trim()) { toast('Add the email address first.'); return false; }
      if (fd.get('notNeeded')) {
        const rec = a._ev || a;
        if (kind === 'family-report') rec.noFamilyLetter = true; else rec.noReferrerLetter = true;
        S.audit('Marked letter not needed', p.id, L.LETTER_KINDS[kind]); S.save(); toast('Marked as not needed'); return;
      }
      const sent = !!fd.get('sent') && !sendNow;
      const l = S.upsert('letters', Object.assign({}, old || { patientId: p.id, assessmentId: a ? a.id : '', kind: kind, by: me().id, deptId: me().deptId || '', at: new Date().toISOString() },
        { to: fd.get('to').trim(), subject: fd.get('subject').trim(), body: fd.get('body'), status: sent ? 'sent' : 'draft', sentAt: sent ? (old && old.sentAt) || new Date().toISOString() : '',
          attachmentIds: fd.getAll('attach'), via: sent ? 'own email program' : '' }));
      if (sendNow) { sendLetterNow(l.id); return; }
      S.audit(sent ? 'Sent email' : 'Saved email draft', p.id, L.LETTER_KINDS[kind] + (l.to ? ' to ' + l.to.replace(/^(.).*@/, '$1…@') : ''));
      toast(sent ? 'Recorded as sent' : 'Draft saved – it stays on "Letters to send"');
    });
  }

  /* Which of the patient's files to attach (reports first). */
  function attachPicker(p, old) {
    const files = S.state.attachments.filter(function (x) { return x.patientId === p.id; });
    if (!files.length) return '<p class="small muted">No files to attach: add the report under the patient’s Files tab.</p>';
    const chosen = (old && old.attachmentIds) || [];
    return '<fieldset class="checks"><legend>Attach</legend>' + files.map(function (x) {
      return '<label class="check"><input type="checkbox" name="attach" value="' + x.id + '"' + (chosen.indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + fileIcon(x.type) + ' ' + esc(x.name) + ' <span class="muted small">' + esc(x.category) + ' · ' + esc(fileSize(x.size)) + '</span></label>';
    }).join('') + '</fieldset>';
  }

  function viewLettersDue(deptId) {
    const due = lettersDue(deptId);
    let html = '';
    if (!due.length) return html + '<div class="empty"><p>All assessment reports and thank-you emails are sent.</p></div>';
    return html + '<ul class="list">' + due.map(function (x) {
      const draft = S.state.letters.find(function (l) { return l.assessmentId === x.a.id && l.kind === x.kind && (l.status === 'draft' || l.status === 'failed'); });
      return '<li><div class="row"><div><strong>' + esc(L.LETTER_KINDS[x.kind]) + '</strong> · ' + esc(pseud(x.p)) + ' · ' + esc(nm(x.p)) +
        '<div class="muted small">Assessed ' + esc(L.formatDate(x.a.date, { day: 'numeric', month: 'short' })) + (x.kind === 'referrer-thanks' ? ' · referred by ' + esc(x.a.referrerName || x.a.source || '—') : '') + (draft ? (draft.status === 'failed' ? ' · <strong>sending failed</strong>' : ' · draft saved') : '') + '</div></div>' +
        '<button class="btn btn-sm btn-primary" data-action="letter-new" data-assessment="' + x.a.id + '" data-kind="' + x.kind + '"' + (draft ? ' data-id="' + draft.id + '"' : '') + '>' + (draft ? 'Continue' : 'Write') + '</button></div></li>';
    }).join('') + '</ul>';
  }

  function lettersSection(p) {
    const list = lettersFor(p.id);
    const rem = S.state.reminders.filter(function (r) { return r.patientId === p.id; }).slice(-8).reverse();
    return '<section class="card"><div class="card-head"><h2>Letters, emails &amp; reminders</h2><button class="btn btn-sm" data-action="letter-new" data-patient="' + p.id + '" data-kind="other">+ Email</button></div>' +
      (list.length ? '<ul class="list flat">' + list.map(function (l) {
        return '<li><div class="row"><div><strong>' + esc(L.LETTER_KINDS[l.kind]) + '</strong> <span class="badge ' + (l.status === 'sent' ? 'badge-good' : 'badge-warn') + '">' + (l.status === 'sent' ? 'Sent ' + esc(fmtStamp(l.sentAt)) + (l.via === 'email' ? ' by TJS' : l.via === 'demo' ? ' (demo)' : '') : l.status === 'failed' ? 'Failed' : 'Draft') + '</span>' + ((l.attachmentIds || []).length ? ' 📎' + l.attachmentIds.length : '') +
          '<div class="muted small">' + esc(l.subject) + (l.to ? ' · to ' + esc(l.to) : '') + ' · ' + esc(userName(l.by)) + '</div></div>' +
          '<button class="btn btn-sm btn-ghost" data-action="letter-new" data-id="' + l.id + '" data-patient="' + p.id + '">Open</button></div></li>';
      }).join('') + '</ul>' : '<p class="muted small">No letters or emails yet.</p>') +
      '<h3>Appointment reminders</h3>' + (rem.length ? '<ul class="plain small">' + rem.map(function (r) {
        return '<li>' + esc(L.CHANNEL_LABELS[r.channel] || r.channel) + ' for ' + esc(L.formatDate(r.date, { day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(r.time)) + ' · ' + (r.status === 'failed' ? '<strong>failed</strong> ' : 'sent ') + esc(fmtStamp(r.sentAt)) + ' by ' + esc(r.by === 'system' ? 'TJS (automatic)' : userName(r.by)) + '</li>';
      }).join('') + '</ul>' : '<p class="muted small">None sent yet.</p>') + '</section>';
  }

  /* Reminders to send for one day: scheduled sessions with a channel and an opt-in, not yet marked sent. */
  function remindersToSend(date) {
    return visibleAppts(S.appointmentsOn(date)).filter(function (a) {
      if (a.status !== 'scheduled') return false;
      const p = S.patient(a.patientId);
      return p && L.reminderChannel(p, msgSettings()).channel && !S.state.reminders.some(function (r) { return r.apptId === a.id && r.date === a.date && r.time === a.time && r.status === 'sent'; });
    }).length;
  }

  function remindersHistory() {
    const since = L.addDays(L.todayISO(), -30);
    const failed = S.state.reminders.filter(function (r) { return r.status === 'failed' && (r.sentAt || '').slice(0, 10) >= L.addDays(L.todayISO(), -3); });
    const list = S.state.reminders.filter(function (r) { return r.status === 'sent' && (r.sentAt || '').slice(0, 10) >= since; }).filter(function (r) { const p = S.patient(r.patientId); return p && canSee(p); })
      .sort(function (a, b) { return b.sentAt.localeCompare(a.sentAt); });
    const auto = mailStatus && mailStatus.reminders && mailStatus.reminders.enabled;
    return (S.isServer() ? '<p class="small">' + (auto ? '✓ <strong>Automatic email reminders are on</strong>, every day at ' + esc(mailStatus.reminders.time) + '.' : 'Automatic email reminders are off. A supervisor can turn them on under Privacy → Email.') + ' SMS and WhatsApp still go through your provider until it is connected.</p>' : '') +
      (failed.length ? '<div class="callout warn"><strong>' + failed.length + ' reminder email' + (failed.length === 1 ? '' : 's') + ' failed in the last 3 days</strong><span>' + esc(failed[0].error || '') + '</span></div>' : '') +
      '<section class="card"><h2>Sent in the last 30 days (' + list.length + ')</h2>' + (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Marked sent</th><th>Patient</th><th>Appointment</th><th>By</th><th>Channel</th><th>Who</th></tr></thead><tbody>' +
      list.slice(0, 100).map(function (r) {
        const p = S.patient(r.patientId);
        return '<tr><td class="nowrap">' + esc(fmtStamp(r.sentAt)) + '</td><td>' + esc(pseud(p)) + '</td><td class="nowrap">' + esc(L.formatDate(r.date, { day: 'numeric', month: 'short' }) + ' ' + L.formatTime(r.time)) + '</td><td>' + esc(L.CHANNEL_LABELS[r.channel] || r.channel) + '</td><td>' + esc(r.by === 'system' ? 'TJS (automatic)' : userName(r.by)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted small">Nothing marked as sent yet. After sending from your SMS or WhatsApp Business provider, press <em>Mark all as sent</em> so it is tracked here.</p>') + '</section>';
  }

  Object.assign(ACTIONS, {
    'letter-new': function (el) { letterForm({ id: el.dataset.id, assessmentId: el.dataset.assessment, patientId: el.dataset.patient, kind: el.dataset.kind }); },
    'letter-mail': function (el) {
      const f = el.closest('form');
      const link = L.mailtoLink(f.querySelector('[name=to]').value.trim(), f.querySelector('[name=subject]').value, f.querySelector('[name=body]').value);
      if (link.length > 1900) toast('The message is long: if your email program cuts it short, use "Copy the text" and paste it.');
      window.location.href = link;
    },
    'letter-copy': function (el) { copyText(el.closest('form').querySelector('[name=body]').value); }
  });

  /* ---------- sending email from the clinic's own account (clinic server) ---------- */

  let mailStatus = null; // { ready, demo, reminders, ... } from the server
  function loadMailStatus(force) {
    if (!S.isServer() || !S.currentUser()) return Promise.resolve(null);
    if (mailStatus && !force) return Promise.resolve(mailStatus);
    return S.call('GET', 'api/mail/settings').then(function (m) { mailStatus = m; mailStatus.at = Date.now(); return m; }, function () { return null; });
  }
  function canSendMail() { return S.isServer() && mailStatus && mailStatus.ready; }

  function mailSection() {
    if (!S.isServer()) {
      return '<section class="card"><h2>Email</h2><p class="small">Sending email straight from TJS (reports with attachments, thank-you emails, automatic reminders) needs the <strong>clinic server</strong>, which keeps the clinic’s email password safely. On this device, emails open in your own email program instead.</p></section>';
    }
    const m = mailStatus;
    // Refresh when the page is opened again (outbox, last reminder run).
    if (m && Date.now() - (m.at || 0) > 5000) loadMailStatus(true).then(function () { if (route.indexOf('#/privacy') === 0) render(); });
    if (!m) { loadMailStatus(true).then(function () { if (route.indexOf('#/privacy') === 0) render(); }); return '<section class="card"><h2>Email</h2><p class="muted small">Loading…</p></section>'; }
    const P = m.presets || {}, prov = m.provider || 'google', r = m.reminders || {};
    // A department head changes the automatic reminders; the clinic's email account is the Administrator's.
    if (!L.runsAdmin(me())) {
      return '<form class="card" id="mail-form"><h2>Automatic email reminders</h2>' + (m.ready ? '' : '<p class="small muted">The Administrator has not set up the clinic\u2019s email yet.</p>') +
        '<label class="check"><input type="checkbox" name="remEnabled"' + (r.enabled ? ' checked' : '') + '> Every day, email a reminder to patients who agreed to reminders and gave an email address</label>' +
        '<div class="grid-3"><label>Send at<input type="time" name="remTime" value="' + esc(r.time || '18:00') + '"></label>' +
        '<label>For appointments<select name="remDays">' + [1, 2, 3].map(function (d) { return opt(d, d === 1 ? 'Tomorrow' : 'In ' + d + ' days', Number(r.daysAhead || 1) === d); }).join('') + '</select></label></div>' +
        '<p class="form-error" id="mail-error" hidden></p><div class="actions wrap"><button class="btn btn-primary" type="submit">Save</button><button class="btn" type="button" data-action="mail-reminders-now">Send reminders now</button></div></form>';
    }
    return '<form class="card" id="mail-form"><h2>Email: send from the clinic’s account</h2>' +
      (m.demo ? '<div class="callout"><strong>Demo server: emails are captured, not sent.</strong><span>You can see them below.</span></div>' : '') +
      '<p class="small">TJS sends reports, thank-you emails and reminders through your clinic’s own email account. Use the clinic’s <strong>business</strong> account (Google Workspace or Microsoft 365, with their data processing terms), not a personal one.</p>' +
      '<div class="grid-2"><label>Email service<select name="provider">' + Object.keys(P).map(function (k) { return opt(k, P[k].label, prov === k); }).join('') + '</select></label>' +
      '<label>Clinic’s sending address<input name="from" type="email" value="' + esc(m.from || '') + '" placeholder="reports@yourclinic.in"></label></div>' +
      '<p class="small muted" id="mail-help">' + esc((P[prov] || {}).help || '') + '</p>' +
      '<div class="grid-3"><label>Server<input name="host" value="' + esc(m.host || (P[prov] || {}).host || '') + '"></label>' +
      '<label>Port<input name="port" type="number" value="' + esc(m.port || (P[prov] || {}).port || 465) + '"></label>' +
      '<label>Security<select name="security">' + [['tls', 'TLS (port 465)'], ['starttls', 'STARTTLS (port 587)']].map(function (x) { return opt(x[0], x[1], (m.security || (P[prov] || {}).security) === x[0]); }).join('') + '</select></label></div>' +
      '<div class="grid-2"><label>Sign-in name (usually the address)<input name="user" value="' + esc(m.user || '') + '" autocomplete="off"></label>' +
      '<label>App password<input name="password" type="password" autocomplete="new-password" placeholder="' + (m.hasPassword ? 'Saved – leave blank to keep it' : 'From the account’s security settings') + '"></label></div>' +
      '<div class="grid-2"><label>Name people see<input name="fromName" value="' + esc(m.fromName || S.state.settings.messaging.clinicName || '') + '"></label>' +
      '<label>Replies go to (optional)<input name="replyTo" type="email" value="' + esc(m.replyTo || '') + '"></label></div>' +
      '<label class="check"><input type="checkbox" name="personalOk"' + (m.personalOk ? ' checked' : '') + '> If this is a personal Gmail / Outlook address: I understand it has no business data processing agreement and accept the risk</label>' +
      '<h3>Automatic email reminders</h3>' +
      '<label class="check"><input type="checkbox" name="remEnabled"' + (r.enabled ? ' checked' : '') + '> Every day, email a reminder to patients who agreed to reminders and gave an email address (unless already reminded by SMS or WhatsApp)</label>' +
      '<div class="grid-3"><label>Send at<input type="time" name="remTime" value="' + esc(r.time || '18:00') + '"></label>' +
      '<label>For appointments<select name="remDays">' + [1, 2, 3].map(function (d) { return opt(d, d === 1 ? 'Tomorrow' : 'In ' + d + ' days', Number(r.daysAhead || 1) === d); }).join('') + '</select></label></div>' +
      (m.lastReminderRun ? '<p class="small muted">Last run ' + esc(fmtStamp(m.lastReminderRun.at)) + ' for ' + esc(m.lastReminderRun.date) + ': ' + m.lastReminderRun.sent + ' sent' + (m.lastReminderRun.failed ? ', <strong>' + m.lastReminderRun.failed + ' failed</strong>' : '') + '.</p>' : '') +
      '<p class="small muted">The email says only the clinic name, day, time and link, like the SMS. It uses the server computer’s clock, so keep that computer on.</p>' +
      '<p class="form-error" id="mail-error" hidden></p>' +
      '<div class="actions wrap"><button class="btn btn-primary" type="submit">Save</button><button class="btn" type="button" data-action="mail-test">Send a test email to me</button>' +
      '<button class="btn" type="button" data-action="mail-reminders-now">Send reminders now</button></div>' +
      (m.demo && (m.outbox || []).length ? '<h3>Demo outbox</h3><ul class="plain small">' + m.outbox.slice(0, 10).map(function (x) {
        return '<li><strong>' + esc(x.subject) + '</strong> → ' + esc(x.to.join(', ')) + ' · ' + esc(fmtStamp(x.at)) + (x.attachments.length ? ' · 📎 ' + esc(x.attachments.join(', ')) : '') + '</li>';
      }).join('') + '</ul>' : '') + '</form>';
  }

  function mailError(msg) { const e = document.getElementById('mail-error'); if (e) { e.textContent = msg; e.hidden = !msg; } }

  /* Send a saved letter now, with the chosen files attached. The server checks access and consent again. */
  function sendLetterNow(id) {
    toast('Sending…');
    return S.call('POST', 'api/mail/send', { letterId: id }).then(function (r) {
      toast(r.demo ? 'Demo: captured, not really sent' : 'Sent');
    }, function (e) { toast('Not sent: ' + e.message); }).then(render);
  }

  Object.assign(ACTIONS, {
    'mail-test': function () {
      const to = window.prompt('Send a test email to:', me().email || '');
      if (!to) return;
      mailError('');
      S.call('POST', 'api/mail/test', { to: to }).then(function () { toast('Test email sent to ' + to); }, function (e) { mailError(e.message); });
    },
    'mail-reminders-now': function () {
      S.call('POST', 'api/mail/reminders-now', {}).then(function (r) { toast(r.sent + ' reminder email' + (r.sent === 1 ? '' : 's') + ' sent for ' + r.date + (r.failed ? ', ' + r.failed + ' failed' : '')); loadMailStatus(true).then(render); },
        function (e) { mailError(e.message); });
    },
    'letter-send': function (el) { sendLetterNow(el.dataset.id); }
  });
  Object.assign(SUBMITS, {
    'mail-form': function (form) {
      const v = function (n) { const el = form.querySelector('[name=' + n + ']'); return !el ? '' : el.type === 'checkbox' ? el.checked : el.value.trim(); };
      mailError('');
      S.call('PUT', 'api/mail/settings', { provider: v('provider'), from: v('from'), host: v('host'), port: v('port'), security: v('security'), user: v('user'), password: v('password'),
        fromName: v('fromName'), replyTo: v('replyTo'), personalOk: !!v('personalOk'), reminders: { enabled: v('remEnabled'), time: v('remTime'), daysAhead: v('remDays') } })
        .then(function (m) { mailStatus = Object.assign({}, mailStatus, m); toast('Email settings saved'); render(); }, function (e) { mailError(e.message); });
    }
  });
  document.addEventListener('change', function (ev) {
    const t = ev.target;
    if (t.name !== 'provider' || !t.closest('#mail-form') || !mailStatus) return;
    const P = mailStatus.presets[t.value] || {}, f = t.closest('form');
    if (P.host) f.querySelector('[name=host]').value = P.host;
    f.querySelector('[name=port]').value = P.port;
    f.querySelector('[name=security]').value = P.security;
    document.getElementById('mail-help').textContent = P.help || '';
  });

  /* ---------- departments: front desk, referrals between departments, allotment ---------- */

  function isSpeechDept(d) { return !!d && (d.discipline === 'slp' || d.discipline === 'slp-dx'); }
  /* Departments this person runs: all of them for the organisation lead, their own for a department head. */
  function deptsIManage() {
    const u = me();
    if (L.isOrgLead(u)) return S.departments();
    if (L.isDeptHead(u)) return [S.dept(u.deptId)].filter(Boolean);
    return [];
  }
  /* Only a department's own supervisor runs it. The director oversees every department but has no supervisor controls. */
  function headOf(deptId) { const u = me(); return L.isDeptHead(u) && u.deptId === deptId; }
  function isDirector() { return L.isOrgLead(me()); }
  /* Audiology and doctors say visit; therapy says session. */
  function inVisits(u) { return L.worksInVisits(u || me(), S.state.departments); }
  function apptVisit(a) { return L.countsVisits(S.dept(apptDeptId(a))); }
  function unitWord(u) { return inVisits(u) ? 'visit' : 'session'; }
  function units(n, u) { return n + ' ' + unitWord(u) + (n === 1 ? '' : 's'); }
  /* The Department page: heads, and clinicians outside the two speech departments (who have no Cases/Diagnostics page). */
  function seesDeptView(u) { return u.role === 'supervisor' || (u.role !== 'admin' && !!u.deptId); }

  /*
   * Each role's sidebar, in order, with its own labels (see the role map). The first item is the home page.
   * Access to a page is still decided by NAV_ROLES / navAllowed; this only decides what the sidebar shows.
   */
  function navFor(u) {
    return L.arrange(navDefault(u), (myPrefs() || {}).nav, L.LOCKED_NAV);
  }
  /* The role's menu as TJS sets it, less what the clinic switched off: what a person can choose from. */
  function navDefault(u) {
    const off = L.modulesOff(S.state.settings, 'nav');
    return [['home', 'Home']].concat(navForRole(u)).filter(function (n) { return off.indexOf(n[0]) < 0 && (n[0] !== 'hr' || L.seesHr(u)); });
  }
  /* The role's menu plus what the person's extra jobs and the director's clinical access add. */
  function navForRole(u) {
    const base = navForRoleBase(u), keys = base.map(function (n) { return n[0]; });
    const add = function (k, label, at) { if (keys.indexOf(k) >= 0) return; keys.push(k); base.splice(at == null ? Math.max(base.length - 2, 0) : at, 0, [k, label]); };
    if (L.practises(u)) { add('schedule', 'My day', 0); add('goals', 'Goals'); add('materials', 'Materials'); add('reports', 'Family reports'); }
    if (L.registersPatients(u)) add('intake', 'Front desk', 1);
    if (L.keepsHr(u) || L.seesHr(u)) add('hr', 'HR');
    if (L.canApprove(u, S.state.settings, 'staff')) add('approvals', 'Approvals', 1);
    if (L.businessOnly(u)) return base.filter(function (n) { return ['patients', 'intake', 'requests', 'dept'].indexOf(n[0]) < 0; });
    if (inVisits(u)) return base.filter(function (n) { return ['goals', 'materials', 'reports'].indexOf(n[0]) < 0; });
    return base;
  }
  function navForRoleBase(u) {
    if (u.role === 'hr') return [['hr', 'HR'], ['leave', 'Leave'], ['inbox', 'Inbox'], ['privacy', 'My account']];
    if (u.role === 'manager') return [['approvals', 'Approvals'], ['people', 'People'], ['hr', 'HR'], ['billing', 'Finance'], ['leave', 'Leave'], ['inbox', 'Inbox'], ['privacy', 'Security & settings']];
    if (u.role === 'admin') return [['intake', 'Today'], ['requests', 'Online requests'], ['appointments', 'Appointments'], ['billing', 'Billing'], ['patients', 'Patients'], ['inbox', 'Inbox'], ['privacy', 'My account']];
    if (L.isOrgLead(u)) return [['overview', 'Overview'], ['approvals', 'Approvals'], ['figures', 'Reports'], ['billing', 'Billing & finance'], ['dept', 'Departments'], ['people', 'People'], ['hr', 'HR'], ['patients', 'Patients'], ['intake', 'Front desk'], ['requests', 'Online requests'], ['leave', 'Leave'], ['inbox', 'Inbox'], ['privacy', L.runsAdmin(u) ? 'Security & settings' : 'Security & privacy']];
    if (u.role === 'supervisor') return [['dept', 'My department'], ['registers', 'Registers'], ['billing', 'Budget'], ['schedule', 'Schedule'], ['patients', 'Patients'], ['team', 'Team calendar'], ['leave', 'Leave & cover'], ['people', 'People'], ['materials', 'Materials'], ['reports', 'Family reports'], ['inbox', 'Inbox'], ['privacy', 'Settings']];
    if (u.role === 'student') return [['schedule', 'My day'], ['dept', 'My cases'], ['cases', 'Coursework'], ['registers', 'Registers'], ['materials', 'Materials'], ['leave', 'Leave'], ['inbox', 'Inbox'], ['privacy', 'My account']];
    return [['schedule', 'My day'], ['patients', 'My patients'], ['dept', 'Department'], ['registers', 'Registers'], ['goals', 'Goals'], ['materials', 'Materials'], ['reports', 'Family reports'], ['team', 'Team calendar'], ['leave', 'Leave'], ['inbox', 'Inbox'], ['privacy', 'My account']];
  }
  function epBadge(e) {
    const cls = { referred: 'badge-warn', desk: 'badge-warn', waiting: 'badge-warn', active: 'badge-info', discharged: 'badge-muted', declined: 'badge-muted' }[e.status] || '';
    return '<span class="badge ' + cls + '">' + esc(L.EPISODE_STATUS[e.status] || e.status) + '</span>';
  }
  function deptLabel(d) {
    if (!d) return '';
    return d.discipline === 'medical' && L.SPECIALTIES[d.specialty] ? L.SPECIALTIES[d.specialty].label : (L.DISCIPLINES[d.discipline] || {}).label || '';
  }
  function prioBadge(pr) { return pr ? '<span class="badge prio-' + esc(String(pr).toLowerCase()) + '">' + esc(pr) + '</span>' : ''; }
  function showFormError(id, msg) { const e = document.getElementById(id); if (e) { e.textContent = msg; e.hidden = false; } }

  /* Where the patient is in the clinic: one chip per department episode. */
  function departmentsStrip(p) {
    const u = me();
    const eps = S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined'; })
      .sort(function (a, b) { return (a.status === 'discharged') - (b.status === 'discharged') || String(b.openedAt).localeCompare(String(a.openedAt)); });
    return '<section class="dept-strip" aria-label="Departments"><span class="dept-strip-label">Departments</span>' + (eps.length ? eps.map(function (e) {
      const d = S.dept(e.deptId), head = headOf(e.deptId), speech = isSpeechDept(d);
      let act = '';
      if (head && e.status === 'referred') act = '<a class="btn btn-sm btn-ghost" href="#/dept?dept=' + e.deptId + '&tab=in">Answer referral</a>';
      else if (head && e.status === 'waiting') act = speech ? '<a class="btn btn-sm btn-ghost" href="' + (d.discipline === 'slp' ? '#/cases?tab=allot' : '#/diagnostics') + '">Open queue</a>'
        : '<button class="btn btn-sm btn-ghost" data-action="allot-ep" data-id="' + e.id + '">Allot</button>';
      else if (!speech && (head || e.assignedTo === u.id) && (e.status === 'active' || e.status === 'discharged')) act = '<button class="btn btn-sm btn-ghost" data-action="close-ep" data-id="' + e.id + '">' + (e.status === 'discharged' ? 'Reopen' : 'Discharge') + '</button>';
      if (multiBranch() && ['referred', 'desk', 'waiting', 'active'].indexOf(e.status) >= 0 && (head || u.role === 'admin') && L.deptBranches(S.state, e.deptId).length > 1) act += ' <button class="btn btn-sm btn-ghost" data-action="ep-branch" data-id="' + e.id + '">Change branch</button>';
      return '<span class="dept-chip"><strong>' + esc(d ? d.name : 'Unknown department') + '</strong>' + (multiBranch() && e.branchId ? ' <span class="muted small">· ' + esc(branchName(e.branchId)) + '</span>' : '') + ' ' + epBadge(e) +
        (e.assignedTo ? ' <span class="muted small">' + esc(userName(e.assignedTo)) + '</span>' : '') + (act ? ' ' + act : '') + '</span>';
    }).join('') : '<span class="muted small">Not with any department yet.</span>') +
      (u.role !== 'student' ? ' <button class="btn btn-sm" data-action="refer-dept" data-patient="' + p.id + '">Refer to department</button>' : '') + '</section>';
  }

  function referForm(pid) {
    const p = S.patient(pid), u = me();
    const open = S.episodesFor(pid).filter(function (e) { return ['referred', 'waiting', 'active'].indexOf(e.status) >= 0; }).map(function (e) { return e.deptId; });
    const choices = S.departments().filter(function (d) { return open.indexOf(d.id) < 0; });
    if (!choices.length) { toast(pseud(p) + ' is already with every department.'); return; }
    const form = openModal('Refer ' + pseud(p) + ' to a department',
      '<label>Department<select name="dept" required>' + opt('', 'Choose…') + choices.map(function (d) { return opt(d.id, d.name + ' – ' + deptLabel(d)); }).join('') + '</select></label>' +
      (multiBranch() ? '<label>Branch<select name="branch" id="refer-branch"><option value="">Choose a department first</option></select></label><p class="small muted" id="refer-branch-note"></p>' : '') +
      '<label>Priority<select name="priority">' + PRIORITY.map(function (x) { return opt(x, x); }).join('') + '</select></label>' +
      '<label>Reason for referral<textarea name="reason" rows="3" required placeholder="What you would like them to see the patient for"></textarea></label>' +
      '<p class="small muted">The head of that department can open the record to decide, then accepts or declines. ' + (u.deptId ? 'You stay on the case in ' + esc(deptName(u.deptId)) + '.' : '') + '</p>' +
      '<p class="form-error" id="refer-error" hidden></p>',
      function (fd) {
        const r = S.pathway('referToDept', { patientId: pid, toDeptId: fd.get('dept'), toBranchId: fd.get('branch') || '', priority: fd.get('priority'), reason: fd.get('reason') });
        if (r.error) { showFormError('refer-error', r.error); return false; }
        S.audit('Referred to ' + deptName(r.referral.toDeptId), pid, r.referral.priority + ' priority' + (r.referral.toBranchId && multiBranch() ? ' · ' + branchName(r.referral.toBranchId) : ''));
        toast('Referred to ' + deptName(r.referral.toDeptId) + (L.crossBranch(r.referral) ? ' at ' + branchName(r.referral.toBranchId) : ''));
      });
    form.querySelector('[type=submit]').textContent = 'Send referral';
    if (multiBranch()) wireReferBranch(form, p);
  }

  function declineForm(refId) {
    const r = S.state.referrals.find(function (x) { return x.id === refId; });
    const form = openModal('Decline referral – ' + pseud(S.patient(r.patientId)),
      '<label>Reason (sent to ' + esc(userName(r.fromId)) + ')<textarea name="note" rows="3" required placeholder="e.g. Not within our scope; please refer to…"></textarea></label><p class="form-error" id="decline-error" hidden></p>',
      function (fd) {
        const res = S.pathway('respondToReferral', refId, false, fd.get('note'));
        if (res.error) { showFormError('decline-error', res.error); return false; }
        S.audit('Declined referral to ' + deptName(r.toDeptId), r.patientId);
        toast('Referral declined');
      });
    form.querySelector('[type=submit]').textContent = 'Decline';
  }

  function allotEpisodeForm(epId) {
    const e = S.state.episodes.find(function (x) { return x.id === epId; });
    const p = S.patient(e.patientId), c = p.consent || {};
    const people = L.deptClinicians(S.state, e.deptId);
    const load = function (uid) { return S.state.episodes.filter(function (x) { return x.assignedTo === uid && x.status === 'active'; }).length; };
    if (!people.length) { toast('No clinicians in ' + deptName(e.deptId) + ' yet. Add them in Settings → People.'); return; }
    const form = openModal('Allot ' + pseud(p) + ' – ' + deptName(e.deptId),
      (e.reason ? '<p class="small note">' + esc(e.reason) + '</p>' : '') +
      '<label>Allot to<select name="assignee" required>' + opt('', 'Choose…') + people.map(function (x) {
        const blocked = x.role === 'student' && !c.students;
        return '<option value="' + x.id + '"' + (blocked ? ' disabled' : '') + '>' + esc(x.name + ' – ' + title(x) + ' (' + load(x.id) + ' patients)' + (blocked ? ' – no consent' : '')) + '</option>';
      }).join('') + '</select></label><p class="form-error" id="allot-ep-error" hidden></p>',
      function (fd) {
        const r = S.pathway('allotEpisode', epId, S.user(fd.get('assignee')));
        if (r.error) { showFormError('allot-ep-error', r.error); return false; }
        S.audit('Allotted in ' + deptName(e.deptId), p.id, 'to ' + userName(r.episode.assignedTo));
        toast('Allotted to ' + userName(r.episode.assignedTo));
      });
    form.querySelector('[type=submit]').textContent = 'Allot';
  }

  Object.assign(ACTIONS, {
    'refer-dept': function (el) { referForm(el.dataset.patient); },
    'accept-ref': function (el) {
      const r = S.state.referrals.find(function (x) { return x.id === el.dataset.id; });
      const res = S.pathway('respondToReferral', r.id, true, '');
      if (res.error) { toast(res.error); return; }
      S.audit('Accepted referral to ' + deptName(r.toDeptId), r.patientId);
      toast('Accepted – the front desk will register them for ' + deptName(r.toDeptId));
      render();
    },
    'decline-ref': function (el) { declineForm(el.dataset.id); },
    'allot-ep': function (el) { allotEpisodeForm(el.dataset.id); },
    'close-ep': function (el) {
      const res = S.pathway('closeEpisode', el.dataset.id);
      if (res.error) { toast(res.error); return; }
      S.audit((res.episode.status === 'discharged' ? 'Discharged from ' : 'Reopened in ') + deptName(res.episode.deptId), res.episode.patientId);
      render();
    },
    'new-intake': function () { patientForm(null, { intake: true }); },
    'leave-answer': function (el) {
      const l = S.state.leave.find(function (x) { return x.id === el.dataset.id; });
      if (!L.handlesLeaveOf(S.state, me(), l.userId)) { toast('Only ' + (L.leaveApprovers(S.state, S.user(l.userId)).map(userName).join(', ') || 'the supervisor') + ' can answer this.'); return; }
      l.status = el.dataset.answer; l.answeredBy = me().id; l.answeredAt = new Date().toISOString();
      if (l.status === 'approved') {
        (l.apptIds || []).forEach(function (id) { const a = S.appointment(id); if (a && !a.coverBy) a.coverNeeded = true; });
        if (S.state.settings.autoCover && (l.apptIds || []).length && !L.isOrgLead(me())) autoCover(l);
      }
      S.upsert('leave', l);
      S.send(l.userId, { kind: 'leave', link: '#/leave', subject: 'Leave ' + l.status + ' – ' + L.formatDate(l.from, { day: 'numeric', month: 'short' }) + (l.to !== l.from ? ' to ' + L.formatDate(l.to, { day: 'numeric', month: 'short' }) : ''), body: 'By ' + me().name + '.' });
      S.audit('Leave ' + l.status, null, userName(l.userId));
      render();
    }
  });

  function deptHash(d, tab) { return '#/dept?dept=' + encodeURIComponent(d) + '&tab=' + tab; }
  function deptTabs(d, current, list) {
    return '<nav class="tabs" role="tablist">' + list.map(function (t) {
      return '<a role="tab" class="tab' + (t[0] === current ? ' active' : '') + '" href="' + deptHash(d, t[0]) + '"' + (t[0] === current ? ' aria-selected="true"' : '') + '>' + esc(t[1]) + '</a>';
    }).join('') + '</nav>';
  }
  function patientCell(pid) {
    const p = S.patient(pid);
    if (!p) return '<span class="muted">Erased</span>';
    return canSee(p) ? '<a href="#/patients/' + p.id + '"><strong>' + esc(nm(p)) + '</strong></a><div class="muted small">' + esc(p.caseCode) + (p.dob ? ' · Age ' + L.age(p.dob) : '') + '</div>'
      : '<strong>' + esc(pseud(p)) + '</strong>';
  }

  /* A session's department: recorded on department sessions; speech sessions belong to Speech therapy. */
  /* A session's department: department sessions record it; the rest are speech therapy's, whatever the patient's status now. */
  function apptDeptId(a) { return a.busy && !a.deptId ? '' : L.apptDept(S.state, a); }
  function deptPatientIds(deptId) {
    const ids = {};
    S.state.episodes.forEach(function (e) { if (e.deptId === deptId && e.status !== 'declined') ids[e.patientId] = true; });
    return ids;
  }
  /* Has this patient been assessed in this department since the episode opened? */
  function assessedIn(e) {
    return S.state.evaluations.some(function (ev) { return ev.patientId === e.patientId && ev.deptId === e.deptId && ev.status === 'completed' && ev.date >= String(e.openedAt || '').slice(0, 10); });
  }

  /* A supervisor's day at a glance, above the department tabs. */
  /* What the tabs do not already count: today's sessions, who is away, leave and cover. */
  function deptFacts(d) {
    const today = L.todayISO(), st = S.state;
    const todays = st.appointments.filter(function (a) { return a.date === today && a.status !== 'cancelled' && apptDeptId(a) === d.id; });
    const leaveReq = st.leave.filter(function (l) { return l.status === 'requested' && l.to >= today && (S.user(l.userId) || {}).deptId === d.id && L.handlesLeaveOf(st, me(), l.userId); });
    const cover = st.appointments.filter(function (a) { return a.coverNeeded && a.date >= today && apptDeptId(a) === d.id; });
    const away = st.leave.filter(function (l) { return ['approved', 'covered'].indexOf(l.status) >= 0 && l.from <= today && l.to >= today && (S.user(l.userId) || {}).deptId === d.id; });
    const bits = ['<a href="#/schedule">Today ' + todays.length + ' ' + (L.countsVisits(d) ? 'visit' : 'session') + (todays.length === 1 ? '' : 's') + '</a>'];
    if (away.length) bits.push(away.length + ' away');
    if (leaveReq.length) bits.push('<a class="bad" href="#/leave">' + leaveReq.length + ' leave request' + (leaveReq.length === 1 ? '' : 's') + '</a>');
    if (cover.length) bits.push('<a class="bad" href="#/leave">' + cover.length + ' need cover</a>');
    return '<p class="dept-facts">' + bits.join(' · ') + '</p>';
  }

  /*
   * The Department page. Every department has the same tabs; speech diagnostics and speech therapy fill them from
   * their own workflow (waiting list and assessments; allotment and coursework), the others from episodes and evaluations.
   */
  function viewDept(params) {
    const u = me(), st = S.state;
    const mine = deptsIManage();
    const lead = mine.length > 0;
    let d = S.dept(params.dept);
    if (!d || (lead && mine.indexOf(d) < 0 && !L.isOrgLead(u)) || (!lead && d.id !== u.deptId)) d = S.dept(u.deptId) && (!lead || mine.indexOf(S.dept(u.deptId)) >= 0) ? S.dept(u.deptId) : mine[0];
    if (!d) return '<header class="page-head"><div><h1>Departments</h1></div></header><div class="empty"><p>No departments yet.</p>' + (L.isOrgLead(u) ? '<a class="btn" href="#/privacy">Add departments in Settings</a>' : '') + '</div>';
    const disc = d.discipline, dx = disc === 'slp-dx', slt = disc === 'slp';
    const acts = headOf(d.id);          // this department's supervisor
    const director = L.isOrgLead(u);    // sees every department, runs none
    const eps = st.episodes.filter(function (e) { return e.deptId === d.id && epInView(e); });
    const ids = deptPatientIds(d.id);
    const incoming = st.referrals.filter(function (r) { return r.toDeptId === d.id && r.status === 'pending' && L.inBranch(branchView(), r.toBranchId); });
    const waitingEps = eps.filter(function (e) { return e.status === 'waiting'; });
    const speechAssessed = function (pid) { return st.assessments.some(function (a) { return a.patientId === pid && a.status === 'completed'; }); };
    const waitList = dx ? st.patients.filter(function (p) { return p.status === 'waiting'; }) : waitingEps.filter(function (e) { return !assessedIn(e) && !(slt && speechAssessed(e.patientId)); });
    const toAllot = slt ? st.referrals.filter(function (r) { return r.status === 'pending' && !r.toDeptId; }) : waitingEps.filter(function (e) { return dx || assessedIn(e); });
    const care = slt ? st.patients.filter(function (p) { return p.status === 'active' && p.assignedTo && canSee(p) && (lead || p.assignedTo === u.id); })
      : eps.filter(function (e) { return e.status === 'active' && (lead || e.assignedTo === u.id); });
    const assessed = dx ? st.assessments.filter(function (a) { return a.status === 'completed' && (lead || a.assessorId === u.id); })
      : st.evaluations.filter(function (ev) { return ev.deptId === d.id && ev.status === 'completed' && (lead || ev.assessorId === u.id); });
    const review = st.documents.filter(function (x) { return x.status === 'submitted' && (S.user(x.authorId) || {}).deptId === d.id; });
    const moves = [];
    st.appointments.forEach(function (a) { if (apptDeptId(a) === d.id && (lead || L.clinicianFor(a, S.patient(a.patientId)) === u.id)) (a.reschedules || []).forEach(function (r) { moves.push({ a: a, r: r }); }); });
    const letters = lettersDue(d.id);
    const consent = consentDue().filter(function (x) { return ids[x.p.id] || (slt && x.p.status === 'active') || (dx && x.p.status === 'waiting'); });
    const out = st.referrals.filter(function (r) { return r.toDeptId && (r.fromDeptId === d.id && (lead || r.fromId === u.id)); }).sort(function (a, b) { return b.at.localeCompare(a.at); });
    const devAlerts = disc === 'audiology' ? st.devices.filter(function (x) { return ids[x.patientId] && L.deviceAlerts(x, st.fittings).length; }) : [];
    const pendingTests = disc === 'medical' ? [] : null;
    if (pendingTests) st.evaluations.filter(function (ev) { return ev.deptId === d.id; }).forEach(function (ev) {
      ((ev.data || {}).investigations || []).forEach(function (row) { if (row[0] && !row[2]) pendingTests.push({ ev: ev, test: row[0], reason: row[1] }); });
    });
    const n = function (x) { return ' (' + x.length + ')'; };
    let list;
    if (u.role === 'student') list = [['care', 'My cases' + n(care)], ['out', 'My referrals' + n(out)]];
    else if (!lead) list = [['care', 'My patients' + n(care)], ['waiting', 'Waiting list' + n(waitList)], ['assessed', 'Assessed' + n(assessed)], ['letters', 'Letters to send' + n(letters)], ['reschedules', 'Reschedules' + n(moves)], ['out', 'Referred out' + n(out)]];
    else list = [['in', 'Referrals in' + n(incoming)], ['waiting', 'Waiting list' + n(waitList)], ['allot', 'To allot' + n(toAllot)], ['care', 'Caseload' + n(care)], ['assessed', 'Assessed' + n(assessed)],
      ['review', "Students' work" + n(review)], ['reschedules', 'Reschedules' + n(moves)], ['letters', 'Letters to send' + n(letters)], ['consent', 'Consent to ask again' + n(consent)], ['out', 'Referred out' + n(out)]];
    if (lead && disc === 'audiology') list.push(['devices', 'Devices due' + n(devAlerts)]);
    if (lead && pendingTests) list.push(['tests', 'Investigations pending' + n(pendingTests)]);
    // Occasional lists show only when they have something in them.
    list = list.filter(function (t) { return ['review', 'reschedules', 'letters', 'consent', 'devices', 'tests', 'out'].indexOf(t[0]) < 0 || /\(\d*[1-9]\d*\)$/.test(t[1]) || t[0] === params.tab; });
    list = arrangeTabs('deptTabs', list);
    if (!list.length) list = [['care', 'Caseload' + n(care)]];
    const tab = list.some(function (t) { return t[0] === params.tab; }) ? params.tab : list[0][0] === 'in' && !incoming.length ? 'waiting' : list[0][0];
    let html = '<header class="page-head"><div>' + (deptLabel(d) !== d.name ? '<p class="eyebrow">' + esc(deptLabel(d)) + '</p>' : '') + '<h1>' + esc(d.name) + (d.code ? ' <span class="muted code">' + esc(d.code) + '</span>' : '') + '</h1>' +
      (director ? '<p class="muted">Head: ' + esc(L.headsOf(st, d.id).filter(function (id) { return id !== u.id; }).map(userName).join(', ') || 'none') + '</p>' : '') + (lead ? deptFacts(d) : '') + '</div>' +
      '<div class="head-actions">' + (L.isOrgLead(u) || mine.length > 1 ? '<label class="sr-only" for="dept-switch">Department</label><select id="dept-switch">' + mine.map(function (x) { return opt(x.id, x.name, x.id === d.id); }).join('') + '</select>' : '') +
      (u.role !== 'student' ? '<button class="btn btn-primary" data-action="request-patient">+ Request a patient</button>' : '') + '</div></header>' +

      '<nav class="tabs dept-tabs" role="tablist">' + list.map(function (t) {
        return '<a role="tab" class="tab' + (t[0] === tab ? ' active' : '') + '" href="' + deptHash(d.id, t[0]) + '"' + (t[0] === tab ? ' aria-selected="true"' : '') + '>' + esc(t[1]) + '</a>';
      }).join('') + tabGear('deptTabs') + '</nav>';
    const empty = function (text) { return html + '<div class="empty"><p>' + text + '</p></div>'; };
    const epTable = function (rows, cols, cells) {
      return html + '<div class="table-wrap"><table class="tbl"><thead><tr>' + cols.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(cells).join('') + '</tbody></table></div>';
    };
    const byPrio = function (a, b) { return PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || String(a.openedAt || a.at).localeCompare(String(b.openedAt || b.at)); };
    const since = function (iso) { return iso ? esc(L.formatDate(String(iso).slice(0, 10), { day: 'numeric', month: 'short' })) : ''; };

    if (tab === 'in') {
      const atDesk = eps.filter(function (e) { return e.status === 'desk'; });
      const deskList = atDesk.length ? '<section class="card"><h2>Accepted, waiting for the front desk (' + atDesk.length + ')</h2><ul class="feed">' + atDesk.map(function (e) {
        const p = S.patient(e.patientId) || {};
        return '<li><strong>' + esc(p.name || '') + '</strong> <span class="muted small">' + esc(originLabel(e)) + ' · ' + esc(e.reason || '') + '</span></li>';
      }).join('') + '</ul></section>' : '';
      if (!incoming.length) return html + deskList + '<div class="empty"><p>No requests are waiting for an answer.</p></div>';
      html += deskList;
      return html + incoming.sort(byPrio).map(function (r) {
        const p = S.patient(r.patientId) || {}, c = p.consent || {};
        return '<article class="card referral"><div class="card-head"><div>' + patientCell(r.patientId) + '</div>' + prioBadge(r.priority) + '</div>' +
          (multiBranch() && r.toBranchId ? '<p class="small">At <strong>' + esc(branchName(r.toBranchId)) + '</strong>' + (L.crossBranch(r) ? ' <span class="badge badge-warn">Another branch</span> <span class="muted">referred from ' + esc(branchName(r.fromBranchId)) + '</span>' : '') + '</p>' : '') +
          '<p class="small muted">From ' + esc(r.origin ? r.origin.label : userName(r.fromId)) + ((S.patient(r.patientId) || {}).status === 'requested' ? ' · <span class="badge badge-warn">New patient, not registered yet</span>' : '') + ' · ' + since(r.at) + '</p>' +
          '<p>' + esc(r.reason) + '</p><p class="small consent-line">Treatment ' + tick(c.therapy) + ' · Student clinicians ' + tick(c.students) + '</p>' +
          (acts ? '<div class="actions wrap"><button class="btn btn-sm btn-primary" data-action="accept-ref" data-id="' + r.id + '">Accept</button>' +
          '<button class="btn btn-sm" data-action="decline-ref" data-id="' + r.id + '">Decline</button></div>' : '<p class="small muted">Waiting for the department supervisor.</p>') + '</article>';
      }).join('');
    }
    if (tab === 'waiting') {
      if (dx) return html + viewDiagnostics({ tab: 'waiting' }, true);
      if (!waitList.length) return empty('No one is waiting for a first assessment.');
      return epTable(waitList.sort(byPrio), ['Patient', 'Came from', 'Reason', 'Priority', 'Waiting since', ''], function (e) {
        return '<tr><td>' + patientCell(e.patientId) + '</td><td>' + esc(originLabel(e)) + '</td><td>' + esc(e.reason || '') + '</td><td>' + prioBadge(e.priority) + '</td><td class="nowrap">' + since(e.openedAt) + '</td>' +
          '<td class="nowrap">' + (L.templatesFor(d).length && !director ? '<button class="btn btn-sm btn-primary" data-action="new-eval" data-patient="' + e.patientId + '">Assess</button> ' : '') +
          (acts ? '<button class="btn btn-sm" data-action="allot-ep" data-id="' + e.id + '">Allot</button>' : '') + '</td></tr>';
      });
    }
    if (tab === 'allot') {
      if (slt) return html + viewCases({ tab: 'allot' }, true);
      if (!toAllot.length) return empty(dx ? 'Diagnostics refers patients on after assessment, so nothing is allotted here.' : 'No assessed patients are waiting for a clinician.');
      return epTable(toAllot.sort(byPrio), ['Patient', 'Assessment', 'Priority', 'Since', ''], function (e) {
        const ev = S.state.evaluations.filter(function (x) { return x.patientId === e.patientId && x.deptId === d.id && x.status === 'completed'; }).sort(function (a, b) { return b.date.localeCompare(a.date); })[0];
        return '<tr><td>' + patientCell(e.patientId) + '</td><td>' + (ev ? '<a href="#/eval/' + ev.id + '">' + esc((L.TEMPLATES[ev.template] || {}).label || '') + '</a><div class="muted small">' + esc(L.evaluationSummary(ev)) + '</div>' : '—') + '</td>' +
          '<td>' + prioBadge(e.priority) + '</td><td class="nowrap">' + since(e.openedAt) + '</td><td>' + (acts ? '<button class="btn btn-sm btn-primary" data-action="allot-ep" data-id="' + e.id + '">Allot</button>' : '') + '</td></tr>';
      });
    }
    if (tab === 'care') {
      if (slt) return html + (u.role === 'student' ? studentCases(true) : viewCases({ tab: 'allotted' }, true));
      if (!care.length) return empty(lead ? 'No patients in care.' : 'No patients allotted to you yet.');
      return epTable(care, ['Patient', 'Clinician', 'Since', 'Also with', ''], function (e) {
        const others = S.episodesFor(e.patientId).filter(function (x) { return x.id !== e.id && ['waiting', 'active', 'referred'].indexOf(x.status) >= 0; });
        return '<tr><td>' + patientCell(e.patientId) + '</td><td>' + esc(userName(e.assignedTo)) + '</td><td class="nowrap">' + since(e.allottedAt || e.openedAt) + '</td>' +
          '<td>' + (others.length ? others.map(function (x) { return '<span class="chip">' + esc(deptName(x.deptId)) + '</span>'; }).join(' ') : '<span class="muted">—</span>') + '</td>' +
          '<td class="nowrap">' + (acts || e.assignedTo === u.id ? '<button class="btn btn-sm btn-ghost" data-action="close-ep" data-id="' + e.id + '">Discharge</button>' : '') + '</td></tr>';
      });
    }
    if (tab === 'assessed') {
      if (dx) return html + viewDiagnostics({ tab: 'done' }, true);
      if (!assessed.length) return empty('No completed assessments yet.');
      return epTable(assessed.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }), ['Date', 'Patient', 'Form', 'Result', 'By'], function (ev) {
        return '<tr><td class="nowrap">' + since(ev.date) + '</td><td>' + patientCell(ev.patientId) + '</td><td><a href="#/eval/' + ev.id + '">' + esc((L.TEMPLATES[ev.template] || {}).label || ev.template) + '</a></td>' +
          '<td class="small">' + esc(L.evaluationSummary(ev)) + '</td><td>' + esc(userName(ev.assessorId)) + '</td></tr>';
      });
    }
    if (tab === 'review') {
      if (slt || review.length) return html + viewCases({ tab: 'review', deptId: d.id }, true);
      return empty('No student work is waiting for review in this department.');
    }
    if (tab === 'reschedules') {
      if (!moves.length) return empty('No sessions have been rescheduled.');
      moves.sort(function (x, y) { return y.r.at.localeCompare(x.r.at); });
      return epTable(moves, ['Recorded', 'Patient', 'Clinician', 'Moved', 'By', 'Reason'], function (x) {
        const p = S.patient(x.a.patientId);
        return '<tr><td class="nowrap">' + esc(fmtStamp(x.r.at)) + '</td><td><a href="#/session/' + x.a.id + '">' + esc(nm(p)) + '</a></td><td>' + esc(userName(L.clinicianFor(x.a, p))) + '</td>' +
          '<td class="nowrap">' + since(x.r.fromDate) + ' ' + esc(L.formatTime(x.r.fromTime)) + ' → ' + since(x.r.toDate) + ' ' + esc(L.formatTime(x.r.toTime)) + '</td><td><strong>' + esc(x.r.by) + '</strong></td><td>' + esc(x.r.reason || '') + '</td></tr>';
      });
    }
    if (tab === 'letters') return html + viewLettersDue(d.id);
    if (tab === 'consent') {
      if (!consent.length) return empty('No one in this department needs to be asked for consent again.');
      return html + '<ul class="list">' + consent.map(function (x) {
        return '<li><a class="row" href="#/patients/' + x.p.id + '?tab=record"><div><strong>' + esc(nm(x.p)) + '</strong> · ' + esc(x.p.caseCode) + '<div class="muted small">' + x.reasons.map(function (r) { return esc(r.text); }).join(' · ') + '</div></div><span class="btn btn-sm">Open</span></a></li>';
      }).join('') + '</ul>';
    }
    if (tab === 'devices') {
      if (!devAlerts.length) return empty('Every device has been reviewed and is under warranty.');
      return epTable(devAlerts, ['Patient', 'Device', 'Serial', 'Needs'], function (x) {
        return '<tr><td>' + patientCell(x.patientId) + '</td><td><a href="#/patients/' + x.patientId + '?tab=devices">' + esc(deviceTitle(x)) + '</a>' + (x.side ? ' <span class="muted small">' + esc(x.side) + '</span>' : '') + '</td><td>' + esc(x.serial || '') + '</td>' +
          '<td>' + L.deviceAlerts(x, st.fittings).map(function (a) { return '<span class="badge badge-warn nocap">' + esc(a) + '</span>'; }).join(' ') + '</td></tr>';
      });
    }
    if (tab === 'tests') {
      if (!pendingTests.length) return empty('No investigations are waiting for results.');
      return epTable(pendingTests, ['Patient', 'Test', 'Reason', 'Ordered', ''], function (x) {
        return '<tr><td>' + patientCell(x.ev.patientId) + '</td><td>' + esc(x.test) + '</td><td>' + esc(x.reason || '') + '</td><td class="nowrap">' + since(x.ev.date) + ' · ' + esc(userName(x.ev.assessorId)) + '</td>' +
          '<td><a class="btn btn-sm" href="#/eval/' + x.ev.id + '">Open</a></td></tr>';
      });
    }
    if (!out.length) return empty('No referrals sent yet.');
    return epTable(out, ['Patient', 'To', 'Reason', 'Sent', 'Answer'], function (r) {
      const ans = r.status === 'pending' ? '<span class="badge badge-warn">Waiting</span>' : r.status === 'accepted' ? '<span class="badge badge-good">Accepted</span>' : '<span class="badge badge-muted">Declined</span>' + (r.response ? '<div class="muted small">' + esc(r.response) + '</div>' : '');
      return '<tr><td>' + patientCell(r.patientId) + '</td><td>' + esc(deptName(r.toDeptId)) + '</td><td>' + esc(r.reason || '') + '</td><td class="nowrap">' + since(r.at) + '</td><td>' + ans + '</td></tr>';
    });
  }

  /* ---------- requests for new patients; the front desk registers them once accepted ---------- */

  /* Ask a department to take someone who is not registered yet. The front desk uses it for outside referrers. */
  function requestNewForm(outside) {
    const u = me();
    const depts = S.departments();
    const form = openModal(outside ? 'Outside referral' : 'Request a patient',
      (outside ? '<label>Referred by (doctor, school, hospital)<input name="outsideName" required placeholder="e.g. Dr. Gupta, St Mary\u2019s School"></label>' : '') +
      '<label>Full name<input name="name" required></label>' +
      '<div class="grid-3"><label>Adult or child<select name="ageGroup">' + opt('Child', 'Child', true) + opt('Adult', 'Adult') + '</select></label>' +
      '<label>Date of birth<input type="date" name="dob"></label><label>Parent / guardian<input name="guardian"></label></div>' +
      '<label>Email or phone<input name="contact" required></label>' +
      '<div class="grid-2"><label>Department<select name="dept" required>' + opt('', 'Choose…') + depts.map(function (d) { return opt(d.id, d.name + ' – ' + deptLabel(d), d.id === u.deptId); }).join('') + '</select></label>' +
      '<label>Priority<select name="priority">' + PRIORITY.map(function (x) { return opt(x, x); }).join('') + '</select></label></div>' +
      '<label>What you are asking for<textarea name="reason" rows="3" required placeholder="e.g. Please assess gross motor skills"></textarea></label>' +
      '' +
      '<p class="form-error" id="req-error" hidden></p>',
      function (fd) {
        const r = S.pathway('requestNewPatient', { name: fd.get('name'), ageGroup: fd.get('ageGroup'), dob: fd.get('dob'), guardian: fd.get('guardian').trim(), contact: fd.get('contact').trim(),
          toDeptId: fd.get('dept'), priority: fd.get('priority'), reason: fd.get('reason'), outsideName: outside ? fd.get('outsideName') : '' });
        if (r.error) { showFormError('req-error', r.error); return false; }
        S.audit('Requested a patient for ' + deptName(r.referral.toDeptId), r.patient.id, r.referral.origin.label);
        toast('Request sent to ' + deptName(r.referral.toDeptId));
      });
    form.querySelector('[type=submit]').textContent = 'Send request';
  }

  /* Accepted requests waiting for the front desk. */
  function toRegister() { return S.state.episodes.filter(function (e) { return e.status === 'desk'; }).sort(function (a, b) { return String(a.acceptedAt || '').localeCompare(String(b.acceptedAt || '')); }); }
  function originLabel(e) { return e && e.origin ? e.origin.label : L.EPISODE_SOURCE[e && e.source] || ''; }

  Object.assign(ACTIONS, {
    'request-patient': function () { requestNewForm(false); },
    'outside-referral': function () { requestNewForm(true); },
    'register-ep': function (el) {
      const e = S.state.episodes.find(function (x) { return x.id === el.dataset.id; });
      const p = S.patient(e.patientId);
      if (p.status === 'requested') { patientForm(p.id, { complete: e.id }); return; }
      const r = S.pathway('registerAtDesk', e.id);
      if (r.error) { toast(r.error); return; }
      S.audit('Registered for ' + deptName(e.deptId), p.id);
      toast(nm(p) + ' registered for ' + deptName(e.deptId));
      render();
    }
  });

  /* ---------- front desk: Today, appointments, check-in ---------- */

  function arrivalRow(a) {
    const p = S.patient(a.patientId);
    const who = L.clinicianFor(a, p);
    return '<tr' + (a.checkedInAt ? ' class="done"' : '') + '><td class="nowrap"><strong>' + esc(L.formatTime(a.time)) + '</strong><div class="muted small">' + esc(a.duration) + ' min' + (a.room ? ' · ' + esc(a.room) : '') + '</div></td>' +
      '<td>' + patientCell(a.patientId) + '</td><td>' + esc(deptName(apptDeptId(a))) + '<div class="muted small">' + esc(userName(who)) + '</div></td>' +
      '<td class="nowrap">' + (a.status === 'cancelled' ? '<span class="badge badge-muted">Cancelled</span>'
        : a.checkedInAt ? '<span class="badge badge-good">Arrived ' + esc(L.formatTime(a.checkedInTime || '')) + '</span> ' + payBadge(a) + ' <button class="btn btn-sm btn-ghost" data-action="pay" data-id="' + a.id + '">Payment</button> <button class="btn btn-sm btn-ghost" data-action="check-in" data-id="' + a.id + '">Undo</button>'
          : '<button class="btn btn-sm btn-primary" data-action="check-in" data-id="' + a.id + '">Check in</button>') + '</td></tr>';
  }
  function arrivalsTable(list) {
    return '<div class="table-wrap"><table class="tbl arrivals"><thead><tr><th>Time</th><th>Patient</th><th>Department</th><th></th></tr></thead><tbody>' + list.map(arrivalRow).join('') + '</tbody></table></div>';
  }

  /* The front desk's home: today's arrivals, who is waiting for a department, consent to record, recent registrations. */
  function viewIntake(params) {
    payAutoSync();
    const st = S.state, today = L.todayISO();
    const arrivals = visibleAppts(S.appointmentsOn(today)).filter(function (a) { return a.status !== 'cancelled'; });
    const arrived = arrivals.filter(function (a) { return a.checkedInAt; }).length;
    const noConsent = st.patients.filter(function (p) { return patientInView(p) && !st.consents.some(function (c) { return c.patientId === p.id; }); });
    const recent = st.patients.filter(patientInView).sort(function (a, b) { return String(b.registeredAt || '').localeCompare(String(a.registeredAt || '')); }).slice(0, 8);
    const counts = S.departments().map(function (d) {
      const eps = st.episodes.filter(function (e) { return e.deptId === d.id && epInView(e); });
      return { d: d, referred: eps.filter(function (e) { return e.status === 'referred' || e.status === 'desk'; }).length, waiting: eps.filter(function (e) { return e.status === 'waiting'; }).length };
    }).filter(function (c) { return c.referred || c.waiting; });
    let html = (isDirector() ? '<div class="callout"><strong>You are overseeing the front desk.</strong><span>Registering, booking, check-in and payments are done by the front desk; you see everything they do.</span></div>' : '') +
      '<header class="page-head"><div><p class="eyebrow">Front desk' + (branchView() ? ' · ' + esc(branchName(branchView())) : multiBranch() ? ' · All branches' : '') + ' · ' + esc(L.formatDate(today, { weekday: 'long', day: 'numeric', month: 'long' })) + '</p><h1>Today</h1>' +
      '<p class="muted">Checked in ' + arrived + ' of ' + arrivals.length + '</p></div>' +
      '<div class="head-actions"><button class="btn" data-action="outside-referral">Outside referral</button><button class="btn" data-action="book-appt">Book a session</button><button class="btn btn-primary" data-action="new-intake">+ Register walk-in</button></div></header>';
    const reg = toRegister().filter(epInView);
    if (reg.length) html += '<section class="card to-register"><h2>To register (' + reg.length + ')</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Patient</th><th>For</th><th>Came from</th><th>Accepted</th><th></th></tr></thead><tbody>' +
      reg.map(function (e) {
        const p = S.patient(e.patientId) || {};
        return '<tr><td><strong>' + esc(p.name || '') + '</strong>' + (p.status === 'requested' ? ' <span class="badge badge-warn">New</span>' : '<div class="muted small">' + esc(p.caseCode || '') + '</div>') + (p.contact ? '<div class="muted small">' + esc(p.contact) + '</div>' : '') + '</td>' +
          '<td>' + esc(deptName(e.deptId)) + (multiBranch() && e.branchId ? ' · ' + esc(branchName(e.branchId)) : '') + '<div class="muted small">' + esc(e.reason || '') + '</div></td><td>' + esc(originLabel(e)) + '</td><td class="nowrap">' + esc(e.acceptedAt ? L.formatDate(e.acceptedAt, { day: 'numeric', month: 'short' }) : '') + '</td>' +
          '<td><button class="btn btn-sm btn-primary" data-action="register-ep" data-id="' + e.id + '">Register</button></td></tr>';
      }).join('') + '</tbody></table></div></section>';
    html += '<div class="overview-grid"><section class="card"><div class="card-head"><h2>Arrivals today</h2><a class="btn btn-sm btn-ghost" href="#/appointments">All appointments</a></div>' +
      (arrivals.length ? arrivalsTable(arrivals) : '<p class="muted small">No sessions booked today.</p>') + '</section><div class="stack">' +
      '<section class="card"><h2>Waiting for a department</h2>' + (counts.length ? '<ul class="feed">' + counts.map(function (c) {
        return '<li><strong>' + esc(c.d.name) + '</strong><div class="muted small">' + (c.referred ? c.referred + ' referred, not yet accepted' : '') + (c.referred && c.waiting ? ' · ' : '') + (c.waiting ? c.waiting + ' waiting for a clinician' : '') + '</div></li>';
      }).join('') + '</ul>' : '<p class="muted small">Every patient is with a clinician.</p>') + '</section>' +
      (paymentsDue().length ? '<section class="card"><div class="card-head"><h2>Payments due (' + paymentsDue().length + ')</h2>' + (payConnected() ? '<button class="btn btn-sm" data-action="pay-sync">Send to TJS Pay</button>' : '') + '</div><ul class="feed">' + paymentsDue().slice(0, 5).map(function (a) {
        return '<li><strong>' + esc(pseud(S.patient(a.patientId))) + '</strong> · ' + esc(money(a.payment.amount)) + ' <span class="muted small">' + esc(deptName(apptDeptId(a))) + ' · ' + esc(L.formatDate(a.date, { day: 'numeric', month: 'short' })) + '</span> ' + payState(a) + ' <button class="btn btn-sm btn-ghost" data-action="pay" data-id="' + a.id + '">Record payment</button></li>';
      }).join('') + '</ul>' + (payConnected() ? '<p>' + payLastLine() + '</p>' : '') + '</section>' : '') +
      (noConsent.length ? '<section class="card"><h2>Consent to record (' + noConsent.length + ')</h2><ul class="feed">' + noConsent.slice(0, 8).map(function (p) {
        return '<li><a href="#/consent/' + p.id + '?next=' + encodeURIComponent('#/intake') + '">' + esc(nm(p)) + '</a> <span class="muted small">' + esc(p.caseCode) + '</span></li>';
      }).join('') + '</ul></section>' : '') + '</div></div>';
    html += requestsCard(5);
    html += '<section class="card"><div class="card-head"><h2>Recently registered</h2><a class="btn btn-sm btn-ghost" href="#/patients">All patients</a></div><div class="table-wrap"><table class="tbl"><thead><tr><th>Patient</th><th>Registered</th><th>Departments</th><th></th></tr></thead><tbody>' +
      recent.map(function (p) {
        const eps = S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined'; });
        return '<tr><td>' + patientCell(p.id) + '</td><td class="nowrap">' + esc(p.registeredAt ? L.formatDate(String(p.registeredAt).slice(0, 10), { day: 'numeric', month: 'short' }) : '—') + '</td>' +
          '<td>' + (eps.length ? eps.map(function (e) { return '<span class="chip">' + esc(deptName(e.deptId)) + '</span> ' + epBadge(e); }).join(' ') : '<span class="muted">None</span>') + '</td>' +
          '<td class="nowrap"><button class="btn btn-sm btn-ghost" data-action="refer-dept" data-patient="' + p.id + '">Send to department</button></td></tr>';
      }).join('') + '</tbody></table></div></section>';
    return html;
  }

  /* Every department's appointments for a day, with check-in, and booking for any clinician. */
  function viewAppointments(params) {
    payAutoSync();
    const date = params.date || L.todayISO();
    const fDept = params.dept || '';
    const list = visibleAppts(S.appointmentsOn(date)).filter(function (a) { return !fDept || apptDeptId(a) === fDept; });
    let html = '<header class="page-head"><div><p class="eyebrow">Front desk</p><h1>Appointments</h1><p class="muted">' + esc(L.formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '</p></div>' +
      '<button class="btn btn-primary" data-action="book-appt" data-date="' + date + '">Book a session</button></header>' +
      dateNav('appointments', date, '<select id="appt-dept" aria-label="Department">' + opt('', 'All departments') + S.departments().map(function (d) { return opt(d.id, d.name, d.id === fDept); }).join('') + '</select>');
    if (!list.length) return html + '<div class="empty"><p>No sessions booked' + (fDept ? ' in ' + esc(deptName(fDept)) : '') + ' on this day.</p></div>';
    return html + arrivalsTable(list);
  }

  /* Book a session for any patient in care, with the clinician who looks after them in that department. */
  function bookForm(date) {
    const options = [];
    S.state.patients.forEach(function (p) {
      if (p.status === 'active' && p.assignedTo) options.push({ v: 'slt:' + p.id, label: nm(p) + ' — ' + deptName(apptDeptId({ patientId: p.id })) + ' — ' + userName(p.assignedTo), pid: p.id });
      S.episodesFor(p.id).forEach(function (e) {
        const d = S.dept(e.deptId);
        if (e.status === 'active' && e.assignedTo && d && d.discipline !== 'slp') options.push({ v: e.id, label: nm(p) + ' — ' + d.name + ' — ' + userName(e.assignedTo), pid: p.id });
      });
    });
    options.sort(function (a, b) { return a.label.localeCompare(b.label); });
    if (!options.length) { toast('No patients have a clinician yet. Departments allot them first.'); return; }
    const form = openModal('Book a session',
      '<label>Patient and clinician<select name="who" required>' + opt('', 'Choose…') + options.map(function (o) { return opt(o.v, o.label); }).join('') + '</select></label>' +
      '<div class="grid-3"><label>Date<input type="date" name="date" required value="' + esc(date || L.todayISO()) + '"></label><label>Time<input type="time" name="time" required value="09:00"></label>' +
      '<label>Minutes<input type="number" min="5" step="5" name="duration" value="45"></label></div>' +
      '<div class="grid-2"><label>Room<input name="room"></label><label>Repeat weekly for<select name="repeat">' + [1, 2, 4, 6, 8, 12].map(function (n) { return opt(n, n === 1 ? 'Just this once' : n + ' weeks'); }).join('') + '</select></label></div>' +
      (multiBranch() ? '<label>Branch<select name="branch">' + opt('', 'Where this department sees the patient') + S.branches().map(function (b) { return opt(b.id, b.name, b.id === branchView()); }).join('') + '</select></label>' : ''),
      function (fd) {
        const v = fd.get('who');
        let base;
        if (v.indexOf('slt:') === 0) base = { patientId: v.slice(4) };
        else { const e = S.state.episodes.find(function (x) { return x.id === v; }); base = { patientId: e.patientId, clinicianId: e.assignedTo, deptId: e.deptId }; }
        base.branchId = fd.get('branch') || L.apptBranch(S.state, base);
        const n = Number(fd.get('repeat')) || 1;
        for (let i = 0; i < n; i++) {
          S.upsert('appointments', Object.assign({ time: fd.get('time'), duration: Number(fd.get('duration')) || 45, room: fd.get('room').trim(), goalIds: [], extraMaterialIds: [], status: 'scheduled',
            notes: '', reschedules: [], observers: [], bookedBy: me().id }, base, { id: null, date: L.addDays(fd.get('date'), 7 * i) }));
        }
        S.audit('Booked session' + (n > 1 ? 's' : ''), base.patientId, n + ' × ' + fd.get('date') + ' ' + fd.get('time'));
        toast(n > 1 ? n + ' sessions booked' : 'Session booked');
      });
    form.querySelector('[type=submit]').textContent = 'Book';
  }

  /* Administrator (and the director, read only): departments and the people in them. */
  function viewPeople() {
    const u = me();
    if (L.isOrgLead(u) || L.runsAdmin(u)) return '<header class="page-head"><div><h1>People</h1></div></header>' +
      departmentsSection() + branchesSection() + peopleSection();
    if (!L.isDeptHead(u)) return noAccess();
    return '<header class="page-head"><div><p class="eyebrow">' + esc(deptName(u.deptId)) + '</p><h1>People</h1></div></header>' + peopleSection();
  }

  Object.assign(ACTIONS, {
    'book-appt': function (el) { bookForm(el.dataset.date); },
    'pay': function (el) { paymentForm(S.appointment(el.dataset.id), false); },
    'edit-service': function (el) {
      const x = el.dataset.id ? S.state.services.find(function (v) { return v.id === el.dataset.id; }) : { deptId: el.dataset.dept, active: true, minutes: 45, price: '' };
      openModal((el.dataset.id ? 'Edit service – ' : 'Add service – ') + deptName(x.deptId),
        '<label>Service<input name="name" required value="' + esc(x.name) + '" placeholder="e.g. Hearing test, Therapy session 45 min"></label>' +
        '<div class="grid-2"><label>Minutes<input type="number" min="0" step="5" name="minutes" value="' + esc(x.minutes) + '"></label><label>Fee (' + esc(L.currencyFor(S.state.settings)) + ')<input type="number" min="0" step="1" name="price" required value="' + esc(x.price) + '"></label></div>' +
        '<label class="check"><input type="checkbox" name="active"' + (x.active !== false ? ' checked' : '') + '> Offered</label>',
        function (fd) {
          S.upsert('services', Object.assign({}, x, { id: x.id || L.uid('svc'), name: fd.get('name').trim(), minutes: Number(fd.get('minutes')) || 0, price: Number(fd.get('price')) || 0, active: !!fd.get('active') }));
          S.audit('Set fee', null, deptName(x.deptId) + ': ' + fd.get('name'));
        });
    },
    'check-in': function (el) {
      const a = S.appointment(el.dataset.id);
      if (!a.checkedInAt && !el.dataset.skipPay) { paymentForm(a, true); return; }
      if (a.checkedInAt) { a.checkedInAt = ''; a.checkedInTime = ''; }
      else {
        const now = new Date();
        a.checkedInAt = now.toISOString(); a.checkedInTime = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'); a.checkedInBy = me().id;
        const who = L.clinicianFor(a, S.patient(a.patientId));
        if (who && who !== me().id) S.send(who, { kind: 'note', patientId: a.patientId, link: '#/session/' + a.id, subject: 'Arrived – ' + pseud(S.patient(a.patientId)) + ', ' + L.formatTime(a.time), body: 'Checked in at the front desk.' });
      }
      S.upsert('appointments', a);
      S.audit(a.checkedInAt ? 'Checked in' : 'Undid check-in', a.patientId);
      render();
    }
  });

  /* Settings → Departments (organisation lead). */
  function departmentsSection() {
    const st = S.state;
    return '<section class="card"><div class="card-head"><h2>Departments</h2><button class="btn btn-sm" data-action="edit-dept">+ Add department</button></div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>Department</th><th>Discipline</th>' + (multiBranch() ? '<th>Runs at</th>' : '') + '<th>Head</th><th>Staff</th><th>In care</th><th></th></tr></thead><tbody>' +
      S.departments(true).map(function (d) {
        const staff = st.users.filter(function (u) { return u.deptId === d.id; });
        const heads = staff.filter(function (u) { return u.role === 'supervisor'; });
        return '<tr' + (d.active === false ? ' class="muted"' : '') + '><td><strong>' + esc(d.name) + '</strong>' + (d.code ? ' <span class="muted small">' + esc(d.code) + '</span>' : '') + (d.pending ? ' <span class="badge badge-warn">Waiting for approval</span>' : d.active === false ? ' <span class="badge badge-muted">Inactive</span>' : '') + '</td>' +
          '<td>' + esc(deptLabel(d)) + '</td>' + (multiBranch() ? '<td>' + esc(L.deptBranches(S.state, d.id).map(function (b) { return b.name; }).join(', ')) + '</td>' : '') + '<td>' + (heads.length ? heads.map(function (h) { return esc(h.name); }).join(', ') : '<span class="muted">Organisation lead</span>') + '</td>' +
          '<td>' + staff.length + '</td><td>' + st.episodes.filter(function (e) { return e.deptId === d.id && e.status === 'active'; }).length + '</td>' +
          '<td><button class="btn btn-sm btn-ghost" data-action="edit-dept" data-id="' + d.id + '">Edit</button></td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }
  ACTIONS['edit-dept'] = function (el) {
    const d = el.dataset.id ? S.dept(el.dataset.id) : { active: true, discipline: 'ot', specialty: '' };
    openModal(el.dataset.id ? 'Edit department' : 'New department',
      '<div class="grid-3"><label class="span-2">Name<input name="name" required value="' + esc(d.name) + '" placeholder="e.g. Audiology"></label>' +
      '<label>Code<input name="code" maxlength="6" value="' + esc(d.code) + '" placeholder="AUD"></label></div>' +
      '<div class="grid-2"><label>Discipline<select name="discipline">' + Object.keys(L.DISCIPLINES).map(function (k) { return opt(k, L.DISCIPLINES[k].label, k === d.discipline); }).join('') + '</select></label>' +
      '<label>Specialty (medical departments)<select name="specialty">' + opt('', '—') + Object.keys(L.SPECIALTIES).map(function (k) { return opt(k, L.SPECIALTIES[k].label, k === d.specialty); }).join('') + '</select></label></div>' +
      (d.pending || (!el.dataset.id && L.needsApproval(me(), S.state.settings)) ? '<p class="small muted">A new department opens once the director approves it (Approvals).</p><label>Why the clinic needs it<textarea name="why" rows="2"></textarea></label>'
        : '<label class="check"><input type="checkbox" name="active"' + (d.active !== false ? ' checked' : '') + '> Active (can receive referrals)</label>') +
      (S.branches().length > 1 ? '<fieldset class="pick"><legend>Runs at</legend>' + S.branches().map(function (b) { return '<label class="check"><input type="checkbox" name="branchIds" value="' + b.id + '"' + ((d.branchIds || []).indexOf(b.id) >= 0 ? ' checked' : '') + '> ' + esc(b.name) + '</label>'; }).join('') +
        '<p class="small muted">Leave all unticked if it runs at every branch. Referrals offer only these branches.</p></fieldset>' : ''),
      function (fd) {
        const name = fd.get('name').trim();
        if (S.departments(true).some(function (o) { return o.id !== d.id && o.name.toLowerCase() === name.toLowerCase(); })) { toast('There is already a department called ' + name + '.'); return false; }
        const ask = !el.dataset.id && L.needsApproval(me(), S.state.settings);
        const x = S.upsert('departments', Object.assign({}, d, { id: d.id || L.uid('dep'), name: name, code: fd.get('code').trim().toUpperCase(),
          discipline: fd.get('discipline'), specialty: fd.get('discipline') === 'medical' ? fd.get('specialty') : '', active: d.pending || ask ? false : !!fd.get('active'),
          branchIds: S.branches().length > 1 ? fd.getAll('branchIds') : (d.branchIds || []) }, ask ? { pending: true } : {}));
        if (ask) askApproval('department', x.id, x.name + (x.code ? ' (' + x.code + ')' : '') + ' · ' + deptLabel(x), fd.get('why') || '');
        S.audit(el.dataset.id ? 'Edited department' : ask ? 'Asked for a new department' : 'Added department', null, x.name);
        toast(ask ? x.name + ' sent to the director for approval' : x.name + ' saved');
      });
  };
  ACTIONS['user-dept'] = function (el) {
    const x = S.user(el.dataset.id);
    const noDept = x.role === 'admin' || x.role === 'hr' || x.role === 'manager';
    openModal((multiBranch() ? 'Department & branch – ' : 'Department – ') + x.name,
      (noDept ? '' : '<label>Department<select name="dept">' + opt('', x.role === 'supervisor' ? 'Whole organisation (lead)' : 'None') + S.departments(true).map(function (d) { return opt(d.id, d.name, d.id === x.deptId); }).join('') + '</select></label>' +
      (x.role === 'supervisor' ? '' : '')) +
      (multiBranch() ? '<label>Home branch<select name="branch">' + opt('', 'All branches (not tied to one)') + S.branches().map(function (b) { return opt(b.id, b.name, b.id === x.branchId); }).join('') + '</select></label>' +
        '<fieldset class="pick"><legend>Also works at</legend>' + S.branches().map(function (b) { return '<label class="check"><input type="checkbox" name="branchIds" value="' + b.id + '"' + ((x.branchIds || []).indexOf(b.id) >= 0 ? ' checked' : '') + '> ' + esc(b.name) + '</label>'; }).join('') +
        '</fieldset>' : ''),
      function (fd) {
        const was = [x.deptId, x.branchId].join('|');
        if (!noDept) x.deptId = fd.get('dept');
        if (multiBranch()) { x.branchId = fd.get('branch'); x.branchIds = fd.getAll('branchIds').filter(function (b) { return b !== x.branchId; }); }
        S.upsert('users', x);
        if (was !== [x.deptId, x.branchId].join('|')) S.audit('Changed department or branch', null, x.name + ' → ' + (x.deptId ? deptName(x.deptId) : 'organisation') + (x.branchId ? ' · ' + branchName(x.branchId) : ''));
      });
  };

  /* ---------- evaluations for every discipline: one form engine for the templates in logic.js ---------- */

  /* In care anywhere: speech therapy (p.status) or an open department episode. */
  function isInCare(p) {
    return p.status === 'active' || S.episodesFor(p.id).some(function (e) { return e.status === 'active'; });
  }
  /* The department episode this person looks after for a patient, if any (outside speech). */
  function myEpisode(p) {
    const u = me();
    return S.episodesFor(p.id).find(function (e) { return e.status === 'active' && e.assignedTo === u.id && !isSpeechDept(S.dept(e.deptId)); }) || null;
  }
  function canEditEval(ev) { const u = me(); return (ev.assessorId === u.id || headOf(ev.deptId)) && canEditRec('evaluations', ev); }

  /* ---------- audiogram ----------
   * Per ear: air / bone thresholds in dB HL, nr (air, no response) and nrB (bone), each true or the level tested to,
   * and mask.air / mask.bone for points measured with masking. A cell reads e.g. "45", "45 M", "NR", "NR 110 M".
   */
  const AG_NR = { air: 'nr', bone: 'nrB' };
  function agPoint(ag, ear, cond, f) {
    const x = ((ag || {})[ear] || {});
    const nr = (x[AG_NR[cond]] || {})[f], v = (x[cond] || {})[f];
    return { nr: !!nr, db: nr ? (typeof nr === 'number' ? nr : null) : (v == null ? null : Number(v)), masked: !!((x.mask || {})[cond] || {})[f] };
  }
  function agValue(ag, ear, cond, f) {
    const pt = agPoint(ag, ear, cond, f);
    if (!pt.nr && pt.db == null) return '';
    return [pt.nr ? 'NR' : '', pt.db == null ? '' : pt.db, pt.masked ? 'M' : ''].filter(function (t) { return t !== ''; }).join(' ');
  }
  /* "NR", "NR 110", "45M", "m 45", "45 nr m"… → { nr, db, masked }, or null when blank or unreadable. */
  function agParse(raw) {
    const t = String(raw || '').toUpperCase().replace(/\s+/g, '');
    if (!t) return null;
    const nr = /NR/.test(t), masked = /M/.test(t.replace(/NR/g, ''));
    const rest = t.replace(/NR/g, '').replace(/M/g, '');
    if (rest !== '' && !/^-?\d+(\.\d+)?$/.test(rest)) return null;
    if (rest === '' && !nr) return null;
    return { nr: nr, db: rest === '' ? null : Math.max(-10, Math.min(120, Number(rest))), masked: masked };
  }
  /* ASHA symbols. Right ear red: O air, △ masked air, < bone, [ masked bone. Left ear blue: X, □, >, ]. */
  function agSymbol(ear, cond, masked, x, y, nr) {
    const cls = (ear === 'R' ? 'ag-r' : 'ag-l') + ' ag-sym', R = ear === 'R';
    let d;
    if (cond === 'air') {
      if (!masked && R) return '<circle class="' + cls + '" cx="' + x + '" cy="' + y + '" r="6"/>' + agArrow(ear, x, y, nr);
      d = !masked ? 'M' + (x - 5) + ' ' + (y - 5) + 'l10 10M' + (x + 5) + ' ' + (y - 5) + 'l-10 10'
        : R ? 'M' + x + ' ' + (y - 7) + 'l7 12h-14z' : 'M' + (x - 6) + ' ' + (y - 6) + 'h12v12h-12z';
    } else {
      d = !masked ? (R ? 'M' + (x + 4) + ' ' + (y - 6) + 'l-8 6l8 6' : 'M' + (x - 4) + ' ' + (y - 6) + 'l8 6l-8 6')
        : (R ? 'M' + (x + 3) + ' ' + (y - 7) + 'h-6v14h6' : 'M' + (x - 3) + ' ' + (y - 7) + 'h6v14h-6');
    }
    return '<path class="' + cls + '" d="' + d + '"/>' + agArrow(ear, x, y, nr);
  }
  /* No response: an arrow down and away from the symbol (right ear to the left, left ear to the right). */
  function agArrow(ear, x, y, nr) {
    if (!nr) return '';
    const s = ear === 'R' ? -1 : 1, x2 = x + s * 9, y2 = y + 15;
    return '<path class="' + (ear === 'R' ? 'ag-r' : 'ag-l') + ' ag-sym" d="M' + (x + s * 3) + ' ' + (y + 6) + 'L' + x2 + ' ' + y2 + 'M' + (x2 - s * 5) + ' ' + y2 + 'L' + x2 + ' ' + y2 + 'L' + x2 + ' ' + (y2 - 5) + '"/>';
  }
  function agKey(ear, cond, masked, nr) {
    return '<svg class="ag-key-svg" viewBox="-12 -10 24 ' + (nr ? 28 : 20) + '" width="22" height="' + (nr ? 26 : 18) + '" aria-hidden="true">' + agSymbol(ear, cond, masked, 0, 0, nr) + '</svg>';
  }
  /* The standard chart: frequency across (octaves), hearing level down. */
  function audiogramSvg(ag) {
    const W = 560, H = 392, l = 52, r = 20, t = 30, b = 46;
    const fx = function (f) { return l + (Math.log2(f / 250) / 5) * (W - l - r); };
    const dy = function (db) { return t + ((db + 10) / 130) * (H - t - b); };
    let g = '';
    [[-10, 20, 'normal'], [20, 35, 'mild'], [35, 50, 'moderate'], [50, 65, 'modsev'], [65, 80, 'severe'], [80, 95, 'profound'], [95, 120, 'total']].forEach(function (band) {
      g += '<rect class="ag-band ag-' + band[2] + '" x="' + l + '" y="' + dy(band[0]) + '" width="' + (W - l - r) + '" height="' + (dy(band[1]) - dy(band[0])) + '"/>';
    });
    for (let db = -10; db <= 120; db += 10) g += '<line class="ag-grid" x1="' + l + '" x2="' + (W - r) + '" y1="' + dy(db) + '" y2="' + dy(db) + '"/><text class="ag-tick" x="' + (l - 8) + '" y="' + (dy(db) + 4) + '" text-anchor="end">' + db + '</text>';
    L.AG_FREQS.forEach(function (f) {
      g += '<line class="ag-grid' + ([3000, 6000].indexOf(f) >= 0 ? ' ag-mid' : '') + '" x1="' + fx(f) + '" x2="' + fx(f) + '" y1="' + t + '" y2="' + (H - b) + '"/>' +
        '<text class="ag-tick" x="' + fx(f) + '" y="' + (t - 10) + '" text-anchor="middle">' + (f >= 1000 ? f / 1000 + 'k' : f) + '</text>';
    });
    g += '<text class="ag-axis" x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle">Frequency (Hz)</text>' +
      '<text class="ag-axis" transform="translate(14 ' + (H / 2) + ') rotate(-90)" text-anchor="middle">Hearing level (dB HL)</text>';
    L.EARS.forEach(function (e) {
      const cls = e === 'R' ? 'ag-r' : 'ag-l';
      const pts = [];
      L.AG_FREQS.forEach(function (f) {
        const pt = agPoint(ag, e, 'air', f);
        if (!pt.nr && pt.db == null) return;
        const x = fx(f), y = dy(pt.db == null ? 120 : pt.db);
        if (!pt.nr) pts.push(x + ',' + y);
        g += agSymbol(e, 'air', pt.masked, x, Math.min(y, H - b - 16), pt.nr);
      });
      if (pts.length > 1) g += '<polyline class="' + cls + ' ag-line" points="' + pts.join(' ') + '"/>';
      L.AG_BONE.forEach(function (f) {
        const pt = agPoint(ag, e, 'bone', f);
        if (!pt.nr && pt.db == null) return;
        const x = fx(f) + (e === 'R' ? -9 : 9) * (pt.masked ? 1.4 : 1), y = dy(pt.db == null ? 70 : pt.db);
        g += agSymbol(e, 'bone', pt.masked, x, Math.min(y, H - b - 16), pt.nr);
      });
    });
    const sum = L.audiogramSummary(ag);
    const label = L.EARS.map(function (e) { return (e === 'R' ? 'Right' : 'Left') + ' ear ' + (sum[e].pta == null ? 'incomplete' : sum[e].grade.toLowerCase() + ', ' + sum[e].pta + ' dB HL average'); }).join('; ');
    const key = function (e, cond, m, nr, text) { return '<span>' + agKey(e, cond, m, nr) + ' ' + text + '</span>'; };
    return '<figure class="audiogram"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Audiogram. ' + esc(label) + '">' + g + '</svg>' +
      '<figcaption class="ag-legend"><div class="ag-keys">' +
      key('R', 'air', false, false, 'Right air') + key('R', 'air', true, false, 'Right air, masked') + key('R', 'bone', false, false, 'Right bone') + key('R', 'bone', true, false, 'Right bone, masked') +
      key('L', 'air', false, false, 'Left air') + key('L', 'air', true, false, 'Left air, masked') + key('L', 'bone', false, false, 'Left bone') + key('L', 'bone', true, false, 'Left bone, masked') +
      key('R', 'air', false, true, 'No response (arrow)') + '</div>' +
      L.EARS.map(function (e) { return sum[e].pta == null ? '' : '<strong>' + (e === 'R' ? 'Right' : 'Left') + ':</strong> ' + esc(sum[e].grade) + ' (' + sum[e].pta + ' dB HL)'; }).join(' ') + '</figcaption></figure>';
  }
  function audiogramInputs(ag, disabled) {
    const row = function (e, cond, freqs) {
      return '<tr><th scope="row">' + (e === 'R' ? 'Right' : 'Left') + ' ' + cond + '</th>' + L.AG_FREQS.map(function (f) {
        if (freqs.indexOf(f) < 0) return '<td></td>';
        const pt = agPoint(ag, e, cond, f);
        return '<td><input class="ag-in' + (pt.masked ? ' ag-masked' : '') + (pt.nr ? ' ag-nr' : '') + '" name="ag:' + e + ':' + cond + ':' + f + '" value="' + esc(agValue(ag, e, cond, f)) + '" maxlength="10" autocomplete="off" aria-label="' + (e === 'R' ? 'Right' : 'Left') + ' ' + cond + ' ' + f + ' Hz"' + (disabled ? ' disabled' : '') + '></td>';
      }).join('') + '</tr>';
    };
    return '<div id="ag-chart">' + audiogramSvg(ag) + '</div>' +
      (disabled ? '' : '<div class="ag-tools actions wrap" role="group" aria-label="Mark the selected threshold"><span class="small muted">Selected box:</span>' +
        '<button type="button" class="btn btn-sm" data-action="ag-mark" data-mark="M" aria-pressed="false">Masked</button>' +
        '<button type="button" class="btn btn-sm" data-action="ag-mark" data-mark="NR" aria-pressed="false">No response (NR)</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="ag-mark" data-mark="clear">Clear</button></div>') +
      '<div class="table-wrap"><table class="tbl ag-table"><thead><tr><th>dB HL</th>' + L.AG_FREQS.map(function (f) { return '<th>' + (f >= 1000 ? f / 1000 + 'k' : f) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      row('R', 'air', L.AG_FREQS) + row('R', 'bone', L.AG_BONE) + row('L', 'air', L.AG_FREQS) + row('L', 'bone', L.AG_BONE) + '</tbody></table></div>' +
      (disabled ? '' : '<p class="small muted">Type a threshold in dB HL. Add <code>M</code> if it was masked (<code>45 M</code>). Type <code>NR</code> for no response, with the highest level tested if you like (<code>NR 110</code>). Or click a box and use the buttons above.</p>');
  }
  function readAudiogram(form) {
    const ag = {};
    L.EARS.forEach(function (e) {
      ag[e] = { air: {}, bone: {}, nr: {}, nrB: {}, mask: { air: {}, bone: {} } };
      ['air', 'bone'].forEach(function (cond) {
        (cond === 'air' ? L.AG_FREQS : L.AG_BONE).forEach(function (f) {
          const el = form.querySelector('[name="ag:' + e + ':' + cond + ':' + f + '"]');
          const pt = agParse(el ? el.value : '');
          if (!pt) return;
          if (pt.nr) ag[e][AG_NR[cond]][f] = pt.db == null ? true : pt.db;
          else ag[e][cond][f] = pt.db;
          if (pt.masked) ag[e].mask[cond][f] = true;
        });
      });
    });
    return ag;
  }
  /* The Masked / NR buttons act on the threshold box last focused. */
  let agFocus = null;
  document.addEventListener('focusin', function (ev) {
    if (!ev.target.classList || !ev.target.classList.contains('ag-in')) return;
    agFocus = ev.target;
    agSyncTools();
  });
  function agSyncTools() {
    const pt = agFocus ? agParse(agFocus.value) : null;
    document.querySelectorAll('[data-action="ag-mark"][data-mark]').forEach(function (b) {
      if (b.dataset.mark === 'clear') return;
      b.setAttribute('aria-pressed', String(!!pt && (b.dataset.mark === 'M' ? pt.masked : pt.nr)));
    });
    document.querySelectorAll('.ag-in').forEach(function (i) { const p = agParse(i.value); i.classList.toggle('ag-masked', !!p && p.masked); i.classList.toggle('ag-nr', !!p && p.nr); i.classList.toggle('ag-current', i === agFocus); });
  }
  function agMark(kind) {
    const el = agFocus && document.body.contains(agFocus) ? agFocus : null;
    if (!el || el.disabled) { toast('Click a threshold box first.'); return; }
    const pt = agParse(el.value) || { nr: false, db: null, masked: false };
    if (kind === 'clear') el.value = '';
    else {
      if (kind === 'M') pt.masked = !pt.masked; else pt.nr = !pt.nr;
      el.value = [pt.nr ? 'NR' : '', pt.db == null ? '' : pt.db, pt.masked ? 'M' : ''].filter(function (t) { return t !== ''; }).join(' ');
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  }

  /* ---------- form engine ---------- */
  function tplField(fd, val, dis) {
    const n = 'f:' + fd.k, d = dis ? ' disabled' : '';
    const sel = function (name, v, options, label) {
      return '<select name="' + name + '"' + d + (label ? ' aria-label="' + esc(label) + '"' : '') + '>' + opt('', '—') + options.filter(Boolean).map(function (o) { return opt(o, o, v === o); }).join('') + '</select>';
    };
    if (fd.type === 'audiogram') return audiogramInputs(val, dis);
    if (fd.type === 'checks') return '<fieldset class="checks-field"><legend>' + esc(fd.label) + '</legend><div class="choice-row">' + fd.options.map(function (o, i) {
      return '<label class="choice"><input type="checkbox" name="' + n + ':' + i + '" value="' + esc(o) + '"' + ((val || []).indexOf(o) >= 0 ? ' checked' : '') + d + '><span>' + esc(o) + '</span></label>';
    }).join('') + '</div></fieldset>';
    if (fd.type === 'signature') return '<div class="sig-field"><span class="ears-label">' + esc(fd.label) + '</span>' + (val ? '<img class="sig-img" src="' + esc(val) + '" alt="Signature">' : '') +
      '<input type="hidden" name="' + n + '" value="' + esc(val || '') + '">' + (dis ? (val ? '' : '<p class="muted small">Not signed.</p>') : '<canvas class="sig-pad" width="600" height="160" aria-label="' + esc(fd.label) + '"></canvas><button type="button" class="btn btn-sm btn-ghost" data-action="sig-clear">Clear</button>') + '</div>';
    if (fd.type === 'textarea') return '<label>' + esc(fd.label) + '<textarea name="' + n + '" rows="' + (fd.rows || 3) + '"' + d + '>' + esc(val || '') + '</textarea></label>';
    if (fd.type === 'select') return '<label>' + esc(fd.label) + sel(n, val, fd.options) + '</label>';
    if (fd.type === 'check') return '<label class="check"><input type="checkbox" name="' + n + '"' + (val ? ' checked' : '') + d + '> ' + esc(fd.label) + '</label>';
    if (fd.type === 'number' || fd.type === 'date') return '<label>' + esc(fd.label) + '<input type="' + fd.type + '" name="' + n + '" value="' + esc(val == null ? '' : val) + '"' + (fd.step ? ' step="' + fd.step + '"' : '') + d + '></label>';
    if (fd.type === 'ears') {
      const v = val || {};
      return '<div class="ears-field"><span class="ears-label">' + esc(fd.label) + '</span>' + L.EARS.map(function (e) {
        const lab = (e === 'R' ? 'Right' : 'Left');
        return '<label class="ear ear-' + e + '">' + lab + (fd.options ? sel(n + ':' + e, v[e], fd.options, fd.label + ', ' + lab)
          : '<input type="' + (fd.input || 'text') + '" name="' + n + ':' + e + '" value="' + esc(v[e] == null ? '' : v[e]) + '"' + (fd.step ? ' step="' + fd.step + '"' : '') + d + '>') + '</label>';
      }).join('') + '</div>';
    }
    if (fd.type === 'table') {
      const rows = (val || []).slice();
      const nRows = Math.max(fd.rowLabels ? fd.rowLabels.length : fd.rows || 3, rows.length + (dis || fd.rowLabels ? 0 : 1));
      let h = '<fieldset class="tpl-table"><legend>' + esc(fd.label) + '</legend><div class="table-wrap"><table class="tbl"><thead><tr>' + fd.cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
      for (let i = 0; i < nRows; i++) {
        const rv = rows[i] || [];
        h += '<tr>' + fd.cols.map(function (c, j) {
          if (j === 0 && fd.rowLabels) return '<th scope="row">' + esc(fd.rowLabels[i]) + '<input type="hidden" name="' + n + ':' + i + ':0" value="' + esc(fd.rowLabels[i]) + '"></th>';
          return '<td><input name="' + n + ':' + i + ':' + j + '" value="' + esc(rv[j] == null ? '' : rv[j]) + '" aria-label="' + esc(c + ', row ' + (i + 1)) + '"' + d + '></td>';
        }).join('') + '</tr>';
      }
      return h + '</tbody></table></div></fieldset>';
    }
    return '<label>' + esc(fd.label) + '<input name="' + n + '" value="' + esc(val || '') + '"' + (fd.placeholder ? ' placeholder="' + esc(fd.placeholder) + '"' : '') + d + '></label>';
  }
  function earsTable(fields, data, dis) {
    const d = dis ? ' disabled' : '';
    return '<table class="ears-table"><thead><tr><th></th><th class="ear-R">Right</th><th class="ear-L">Left</th></tr></thead><tbody>' + fields.map(function (fd) {
      const v = data[fd.k] || {}, n = 'f:' + fd.k;
      return '<tr><th scope="row">' + esc(fd.label) + '</th>' + L.EARS.map(function (e) {
        const lab = fd.label + ', ' + (e === 'R' ? 'right' : 'left');
        return '<td>' + (fd.options ? '<select name="' + n + ':' + e + '" aria-label="' + esc(lab) + '"' + d + '>' + opt('', '—') + fd.options.map(function (o) { return opt(o, o, v[e] === o); }).join('') + '</select>'
          : '<input type="' + (fd.input || 'text') + '" name="' + n + ':' + e + '" value="' + esc(v[e] == null ? '' : v[e]) + '" aria-label="' + esc(lab) + '"' + (fd.step ? ' step="' + fd.step + '"' : '') + d + '>') + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
  }
  function readTemplate(tpl, form) {
    const out = {};
    const val = function (name) { const el = form.querySelector('[name="' + name + '"]'); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : ''; };
    tpl.sections.forEach(function (sec) {
      sec.fields.forEach(function (fd) {
        const n = 'f:' + fd.k;
        if (fd.type === 'audiogram') out[fd.k] = readAudiogram(form);
        else if (fd.type === 'checks') out[fd.k] = fd.options.filter(function (o, i) { const el = form.querySelector('[name="' + n + ':' + i + '"]'); return el && el.checked; });
        else if (fd.type === 'signature') { const c = form.querySelector('canvas.sig-pad'); out[fd.k] = c && c.dataset.signed ? c.toDataURL('image/png') : val(n); }
        else if (fd.type === 'ears') { out[fd.k] = {}; L.EARS.forEach(function (e) { const v = val(n + ':' + e); out[fd.k][e] = fd.input === 'number' && v !== '' ? Number(v) : v; }); }
        else if (fd.type === 'table') {
          const rows = [];
          for (let i = 0; form.querySelector('[name="' + n + ':' + i + ':' + (fd.rowLabels ? 1 : 0) + '"]'); i++) {
            const r = fd.cols.map(function (c, j) { return val(n + ':' + i + ':' + j); });
            if (r.slice(fd.rowLabels ? 1 : 0).some(Boolean)) rows.push(r);
          }
          out[fd.k] = rows;
        } else if (fd.type === 'number') { const v = val(n); out[fd.k] = v === '' ? null : Number(v); }
        else out[fd.k] = val(n);
      });
    });
    return out;
  }

  function newEvalForm(pid) {
    const p = S.patient(pid), u = me();
    const depts = (L.isOrgLead(u) ? S.episodesFor(pid).filter(function (e) { return ['waiting', 'active'].indexOf(e.status) >= 0; }).map(function (e) { return S.dept(e.deptId); }) : [S.dept(u.deptId)])
      .filter(function (d) { return d && !isSpeechDept(d); });
    const choices = [];
    depts.forEach(function (d) { L.templatesFor(d).forEach(function (k) { choices.push({ d: d, k: k }); }); });
    if (!choices.length) { toast('No evaluation forms for your department. Speech assessments are started from Diagnostics.'); return; }
    const form = openModal('New evaluation – ' + pseud(p),
      '<label>Form<select name="tpl" required>' + [['first', 'First visit'], ['tests', 'Assessments and tests'], ['journey', 'Hearing aid journey']].map(function (g) {
        const inG = choices.map(function (c, i) { return { c: c, i: i }; }).filter(function (x) { const tp = L.TEMPLATES[x.c.k]; return (tp.journey ? 'journey' : tp.first ? 'first' : 'tests') === g[0]; });
        return inG.length ? '<optgroup label="' + esc(g[1]) + '">' + inG.map(function (x) { return opt(x.i, L.TEMPLATES[x.c.k].label + (depts.length > 1 ? ' (' + x.c.d.name + ')' : ''), x.i === 0); }).join('') + '</optgroup>' : '';
      }).join('') + '</select></label>' +
      '<label>Date<input type="date" name="date" value="' + L.todayISO() + '" required></label>',
      function (fd) {
        const c = choices[Number(fd.get('tpl'))];
        const hist = historyOf(pid), data = hist ? L.prefillFromHistory(c.k, hist.answers) : {};
        const ev = S.upsert('evaluations', { id: L.uid('ev'), patientId: pid, deptId: c.d.id, template: c.k, date: fd.get('date'), assessorId: u.id, status: 'draft', data: data, prefilled: Object.keys(data), prefilledFrom: hist ? hist.id : '', createdAt: new Date().toISOString() });
        S.audit('Started ' + L.TEMPLATES[c.k].label, pid);
        route = '#/eval/' + ev.id;
        try { history.replaceState(null, '', route); } catch (e) { /* sandboxed frame */ }
      });
    form.querySelector('[type=submit]').textContent = 'Start';
  }

  function evalList(p) {
    const list = S.evaluationsFor(p.id);
    const can = !!myEpisode(p) || L.isDeptHead(me()) && deptsIManage().some(function (d) { return !isSpeechDept(d) && S.episodesFor(p.id).some(function (e) { return e.deptId === d.id && ['waiting', 'active'].indexOf(e.status) >= 0; }); });
    return (can ? '<div class="actions"><button class="btn btn-primary" data-action="new-eval" data-patient="' + p.id + '">+ New evaluation</button></div>' : '') +
      (list.length ? '<ul class="list">' + list.map(function (ev) {
        const t = L.TEMPLATES[ev.template] || { label: ev.template };
        return '<li><a class="row" href="#/eval/' + ev.id + '"><div><strong>' + esc(t.label) + '</strong> <span class="chip">' + esc(deptName(ev.deptId)) + '</span>' +
          '<div class="muted small">' + esc(L.formatDate(ev.date, { day: 'numeric', month: 'short', year: 'numeric' })) + ' · ' + esc(userName(ev.assessorId)) + (L.evaluationSummary(ev) ? ' · ' + esc(L.evaluationSummary(ev)) : '') + '</div></div>' +
          (ev.status === 'draft' ? '<span class="badge">Draft</span>' : '<span class="badge badge-good">Completed</span>') + '</a></li>';
      }).join('') + '</ul>' : '<p class="muted">No evaluations yet.</p>');
  }

  function viewEval(id) {
    const ev = S.evaluation(id);
    const p = ev && S.patient(ev.patientId);
    if (!ev || !p) return '<div class="empty"><p>Evaluation not found.</p></div>';
    if (!canSee(p) || me().role === 'admin') return noAccess();
    const t = L.TEMPLATES[ev.template];
    if (!t) return '<div class="empty"><p>Unknown form.</p></div>';
    const edit = ev.status === 'draft' && canEditEval(ev);
    let html = (ev.appointmentId && S.appointment(ev.appointmentId) ? '<a class="back" href="#/session/' + ev.appointmentId + '">‹ Visit</a>' : '<a class="back" href="#/patients/' + p.id + '?tab=evals">‹ ' + esc(nm(p)) + '</a>') +
      '<header class="page-head"><div><p class="eyebrow">' + esc(deptName(ev.deptId)) + '</p><h1>' + esc(t.label) + '</h1><p class="muted">' + esc(nm(p)) + ' · ' + esc(p.caseCode) + (p.dob ? ' · Age ' + L.age(p.dob) : '') +
      ' · ' + esc(L.formatDate(ev.date)) + ' · ' + esc(userName(ev.assessorId)) + ' · ' + (ev.status === 'draft' ? '<span class="badge">Draft</span>' : '<span class="badge badge-good">Completed</span>') + '</p></div>' +
      '<div class="head-actions">' + (ev.status === 'completed' && canEditEval(ev) ? '<button class="btn btn-ghost" data-action="reopen-eval" data-id="' + ev.id + '">Amend</button>' : '') +
      '<button class="btn btn-ghost no-print" data-action="print">Print</button></div></header>';
    if (edit && (ev.prefilled || []).length) {
      const labels = {};
      t.sections.forEach(function (sec) { sec.fields.forEach(function (f) { labels[f.k] = f.label; }); });
      html += '<div class="callout"><strong>Filled in from the pre-visit history</strong><span class="small">' + esc(ev.prefilled.map(function (k) { return labels[k] || k; }).join(', ')) + '. Check each answer with the family. <a href="#/patients/' + p.id + '?tab=previsit">See the answers</a></span></div>';
    }
    if (ev.template === 'aud-speech' || ev.template === 'aud-pta') html += speechChecksCard(ev, p);
    html += '<form id="eval-form" data-id="' + ev.id + '">' + t.sections.map(function (sec) {
      // Fields with a value per ear sit together in one Right / Left table.
      const cells = [];
      let ears = [];
      const flush = function () { if (ears.length) cells.push('<div class="tpl-cell wide">' + earsTable(ears, ev.data || {}, !edit) + '</div>'); ears = []; };
      sec.fields.forEach(function (fd) {
        if (fd.type === 'ears') { ears.push(fd); return; }
        flush();
        const wide = ['textarea', 'table', 'audiogram', 'checks', 'signature'].indexOf(fd.type) >= 0;
        cells.push('<div class="tpl-cell' + (wide ? ' wide' : '') + '">' + tplField(fd, (ev.data || {})[fd.k], !edit) + '</div>');
      });
      flush();
      return '<section class="card tpl-section"><h2>' + esc(sec.title) + '</h2><div class="tpl-grid">' + cells.join('') + '</div></section>';
    }).join('') +
      (edit ? '<div class="actions wrap end"><button class="btn" name="intent" value="draft">Save draft</button><button class="btn btn-primary" name="intent" value="complete">Complete</button></div>' : '') + '</form>';
    return html;
  }
  /* Speech audiometry, per ear, checked against the latest PTA. Shown only when there are results. */
  function speechChecksCard(ev, p) {
    const d = ev.data || {};
    let ag = d.audiogram, from = '';
    if (!ag) {
      const pta = S.evaluationsFor(p.id).filter(function (x) { return x.template === 'aud-pta' && x.id !== ev.id; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })[0];
      if (pta) { ag = (pta.data || {}).audiogram; from = pta.date; }
    }
    const c = L.speechChecks(d, ag);
    const has = L.EARS.some(function (e) { const r = c[e]; return r.srt != null || r.wrs != null || r.mcl != null || r.ucl != null; });
    if (!has) return '';
    const v = function (x, unit) { return x == null ? '<span class="muted">—</span>' : esc(x + (unit || '')); };
    const rows = [['PTA (0.5–2 kHz)', 'pta3', ' dB'], ['SRT', 'srt', ' dB'], ['WRS', 'wrs', '%'], ['WRS rating', 'rating', ''], ['MCL', 'mcl', ' dB'], ['UCL', 'ucl', ' dB'], ['Dynamic range', 'dr', ' dB']];
    return '<section class="card"><div class="card-head"><h2>Speech results</h2>' + (from ? '<span class="muted small">PTA from ' + esc(fmtDay(from)) + '</span>' : '') + '</div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th></th><th>Right</th><th>Left</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><th scope="row">' + r[0] + '</th><td>' + v(c.R[r[1]] === '' ? null : c.R[r[1]], r[2]) + '</td><td>' + v(c.L[r[1]] === '' ? null : c.L[r[1]], r[2]) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' + (c.flags.length ? '<ul class="flags small">' + c.flags.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '') + '</section>';
  }
  function submitEval(form, intent) {
    const ev = S.evaluation(form.dataset.id), t = L.TEMPLATES[ev.template];
    if (!canEditEval(ev)) { toast('Only the author or the head of department can change this.'); return; }
    ev.data = readTemplate(t, form);
    if (intent === 'complete') { ev.status = 'completed'; ev.completedAt = new Date().toISOString(); S.audit('Completed ' + t.label, ev.patientId); toast('Evaluation completed'); }
    else toast('Draft saved');
    S.upsert('evaluations', ev);
    render();
  }
  Object.assign(ACTIONS, {
    'new-eval': function (el) { newEvalForm(el.dataset.patient); },
    'reopen-eval': function (el) {
      const ev = S.evaluation(el.dataset.id);
      ev.status = 'draft'; ev.amendedAt = new Date().toISOString();
      S.upsert('evaluations', ev); S.audit('Reopened ' + L.TEMPLATES[ev.template].label + ' to amend', ev.patientId);
      render();
    }
  });
  document.addEventListener('input', function (ev) {
    if (!ev.target.classList.contains('ag-in')) return;
    const chart = document.getElementById('ag-chart');
    if (chart) chart.innerHTML = audiogramSvg(readAudiogram(ev.target.form));
    agSyncTools();
  });
  document.addEventListener('submit', function (ev) {
    if (ev.target.id !== 'eval-form') return;
    ev.preventDefault();
    submitEval(ev.target, ev.submitter && ev.submitter.value);
  });

  /* ---------- hearing devices and the fitting PC bridge ---------- */

  function canEditDevices() { const u = me(); return u.role !== 'admin' && (L.isOrgLead(u) || (S.dept(u.deptId) || {}).discipline === 'audiology'); }
  function showsDevices(p) {
    return S.state.devices.some(function (d) { return d.patientId === p.id; }) ||
      S.episodesFor(p.id).some(function (e) { const d = S.dept(e.deptId); return d && ['audiology', 'avt'].indexOf(d.discipline) >= 0 && e.status !== 'declined'; });
  }
  function devicesOf(pid) { return S.state.devices.filter(function (d) { return d.patientId === pid; }).sort(function (a, b) { return (a.status !== 'active') - (b.status !== 'active') || String(b.fittedAt).localeCompare(String(a.fittedAt)); }); }
  function fittingsOf(did) { return S.state.fittings.filter(function (f) { return f.deviceId === did; }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }); }
  function deviceTitle(d) { return [d.maker, d.model].filter(Boolean).join(' ') || L.DEVICE_TYPES[d.type] || 'Device'; }

  function electrodeTable(f, d) {
    const el = (f.data || {}).electrodes || [];
    if (!el.length) return '';
    const cLabel = d && d.maker === 'MED-EL' ? 'MCL' : d && d.maker === 'Advanced Bionics' ? 'M' : 'C';
    return '<div class="table-wrap"><table class="tbl electrodes"><thead><tr><th>Electrode</th>' + el.map(function (e) { return '<th' + (e.on === false ? ' class="off"' : '') + '>' + esc(e.n) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      [['T', 't'], [cLabel, 'c'], ['Impedance (kΩ)', 'z']].map(function (r) {
        return '<tr><th scope="row">' + r[0] + '</th>' + el.map(function (e) { return '<td' + (e.on === false ? ' class="off"' : '') + '>' + esc(e[r[1]] == null ? '' : e[r[1]]) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function devicesTab(p) {
    const list = devicesOf(p.id), edit = canEditDevices();
    let html = edit ? '<div class="actions"><button class="btn btn-primary" data-action="edit-device" data-patient="' + p.id + '">+ Add device</button></div>' : '';
    html += list.length ? list.map(function (d) {
      const fits = fittingsOf(d.id), alerts = L.deviceAlerts(d, S.state.fittings);
      const lastMap = fits.find(function (f) { return ((f.data || {}).electrodes || []).length; });
      return '<article class="card device-card' + (d.status !== 'active' ? ' inactive' : '') + '"><div class="card-head"><div>' +
        '<p class="eyebrow">' + esc(L.DEVICE_TYPES[d.type] || d.type) + (d.side ? ' · ' + esc(d.side) : '') + '</p><h2>' + esc(deviceTitle(d)) + '</h2>' +
        '<p class="small muted">Serial ' + esc(d.serial || '—') + (d.firmware ? ' · firmware ' + esc(d.firmware) : '') + ' · fitted ' + esc(d.fittedAt ? L.formatDate(d.fittedAt, { day: 'numeric', month: 'short', year: 'numeric' }) : '—') +
        (d.warrantyTo ? ' · warranty to ' + esc(L.formatDate(d.warrantyTo, { day: 'numeric', month: 'short', year: 'numeric' })) : '') + '</p></div>' +
        '<div class="head-actions">' + (d.status !== 'active' ? '<span class="badge badge-muted">' + esc(d.status) + '</span>' : '') +
        (edit ? '<button class="btn btn-sm btn-ghost" data-action="edit-device" data-id="' + d.id + '">Edit</button><button class="btn btn-sm" data-action="new-fitting" data-device="' + d.id + '">+ Fitting</button>' : '') + '</div></div>' +
        (alerts.length ? '<p class="small">' + alerts.map(function (a) { return '<span class="badge badge-warn nocap">' + esc(a.replace(/(\d{4}-\d{2}-\d{2})/, function (d) { return L.formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' }); })) + '</span>'; }).join(' ') + '</p>' : '') +
        ((d.programs || []).length ? '<p class="small"><span class="muted">Programs:</span> ' + d.programs.map(function (x) { return '<span class="chip">' + esc(x) + '</span>'; }).join(' ') + '</p>' : '') +
        (lastMap ? '<h3 class="small-head">Latest map · ' + esc(L.formatDate(lastMap.at, { day: 'numeric', month: 'short' })) + '</h3>' + electrodeTable(lastMap, d) : '') +
        (fits.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Fitting</th><th>By</th><th>Notes</th></tr></thead><tbody>' + fits.map(function (f) {
          return '<tr><td class="nowrap">' + esc(L.formatDate(f.at, { day: 'numeric', month: 'short', year: 'numeric' })) + '</td><td>' + esc(L.FITTING_KINDS[f.kind] || f.kind) +
            (f.source === 'bridge' ? ' <span class="badge badge-info" title="Imported from the fitting PC">Fitting PC</span>' : '') + '</td><td>' + esc(userName(f.by)) + '</td><td class="pre small">' + esc(f.notes || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="small muted">No fittings recorded.</p>') + '</article>';
    }).join('') : '<p class="muted">No devices recorded.</p>';
    if (edit) html += bridgePanel(p);
    return html;
  }

  function deviceForm(id, pid) {
    const d = id ? S.state.devices.find(function (x) { return x.id === id; }) : { patientId: pid, type: 'hearing-aid', status: 'active', fittedAt: L.todayISO(), programs: [] };
    openModal(id ? 'Edit device' : 'Add device',
      '<div class="grid-3"><label>Type<select name="type">' + Object.keys(L.DEVICE_TYPES).map(function (k) { return opt(k, L.DEVICE_TYPES[k], d.type === k); }).join('') + '</select></label>' +
      '<label>Ear<select name="side">' + ['Right', 'Left', 'Both'].map(function (x) { return opt(x, x, d.side === x); }).join('') + '</select></label>' +
      '<label>Status<select name="status">' + [['active', 'In use'], ['spare', 'Spare'], ['repair', 'Away for repair'], ['lost', 'Lost'], ['returned', 'Returned / replaced'], ['explanted', 'Explanted']].map(function (x) { return opt(x[0], x[1], d.status === x[0]); }).join('') + '</select></label></div>' +
      '<div class="grid-2"><label>Maker<input name="maker" list="makers" value="' + esc(d.maker) + '" required></label><label>Model<input name="model" value="' + esc(d.model) + '" placeholder="e.g. Audéo Lumity L90-R, Nucleus 8"></label></div>' +
      '<datalist id="makers">' + Object.keys(L.MAKERS).reduce(function (a, k) { return a.concat(L.MAKERS[k]); }, []).filter(function (x, i, a) { return a.indexOf(x) === i; }).map(function (m) { return '<option value="' + esc(m) + '">'; }).join('') + '</datalist>' +
      '<div class="grid-3"><label>Serial number<input name="serial" value="' + esc(d.serial) + '"></label><label>Firmware<input name="firmware" value="' + esc(d.firmware) + '"></label>' +
      '<label>Fitted / switched on<input type="date" name="fittedAt" value="' + esc(d.fittedAt) + '"></label></div>' +
      '<div class="grid-2"><label>Warranty until<input type="date" name="warrantyTo" value="' + esc(d.warrantyTo) + '"></label><label>Programs (comma-separated)<input name="programs" value="' + esc((d.programs || []).join(', ')) + '"></label></div>' +
      '<label>Notes<textarea name="notes" rows="2">' + esc(d.notes) + '</textarea></label>',
      function (fd) {
        const x = S.upsert('devices', Object.assign({}, d, { type: fd.get('type'), side: fd.get('side'), status: fd.get('status'), maker: fd.get('maker').trim(), model: fd.get('model').trim(),
          serial: fd.get('serial').trim(), firmware: fd.get('firmware').trim(), fittedAt: fd.get('fittedAt'), warrantyTo: fd.get('warrantyTo'),
          programs: fd.get('programs').split(',').map(function (v) { return v.trim(); }).filter(Boolean), notes: fd.get('notes').trim(), deptId: d.deptId || me().deptId || '' }));
        S.audit(id ? 'Edited device' : 'Added device', x.patientId, deviceTitle(x));
      },
      id ? function () { S.state.fittings = S.state.fittings.filter(function (f) { return f.deviceId !== id; }); S.remove('devices', id); } : null);
  }

  function fittingForm(did) {
    const d = S.state.devices.find(function (x) { return x.id === did; });
    const n = L.electrodeCount(d);
    const prev = fittingsOf(did).find(function (f) { return ((f.data || {}).electrodes || []).length; });
    const prevEl = prev ? prev.data.electrodes : [];
    const cLabel = d.maker === 'MED-EL' ? 'MCL' : d.maker === 'Advanced Bionics' ? 'M' : 'C';
    let grid = '';
    if (n) {
      grid = '<fieldset class="tpl-table"><legend>Electrode levels' + (prev ? ' (copied from ' + esc(L.formatDate(prev.at, { day: 'numeric', month: 'short' })) + ')' : '') + '</legend><div class="table-wrap"><table class="tbl electrodes-in"><thead><tr><th>#</th><th>On</th><th>T</th><th>' + cLabel + '</th><th>Impedance</th></tr></thead><tbody>';
      for (let i = 1; i <= n; i++) {
        const e = prevEl.find(function (x) { return x.n === i; }) || {};
        grid += '<tr><th scope="row">' + i + '</th><td><input type="checkbox" name="on:' + i + '"' + (e.on === false ? '' : ' checked') + ' aria-label="Electrode ' + i + ' on"></td>' +
          ['t', 'c', 'z'].map(function (k) { return '<td><input type="number" step="any" name="' + k + ':' + i + '" value="' + esc(e[k] == null ? '' : e[k]) + '" aria-label="Electrode ' + i + ' ' + k + '"></td>'; }).join('') + '</tr>';
      }
      grid += '</tbody></table></div></fieldset>';
    }
    openModal('Fitting session – ' + deviceTitle(d) + (d.side ? ' (' + d.side + ')' : ''),
      '<div class="grid-2"><label>Date<input type="date" name="at" value="' + L.todayISO() + '" required></label><label>Session<select name="kind">' +
      Object.keys(L.FITTING_KINDS).filter(function (k) { return n ? k !== 'rem' : ['activation', 'mapping'].indexOf(k) < 0; }).map(function (k) { return opt(k, L.FITTING_KINDS[k], k === (n ? 'mapping' : 'fine-tune')); }).join('') + '</select></label></div>' +
      (n ? '' : '<label class="check"><input type="checkbox" name="rem"> Verified with real-ear measurement</label>') + grid +
      '<label>Notes<textarea name="notes" rows="3" placeholder="' + (n ? 'e.g. stimulation rate, pulse width, comfort, sound quality' : 'e.g. gain changes, feedback, programs added') + '"></textarea></label>',
      function (fd) {
        const data = {};
        if (n) {
          data.electrodes = [];
          for (let i = 1; i <= n; i++) {
            const g = function (k) { const v = fd.get(k + ':' + i); return v === '' || v == null ? null : Number(v); };
            data.electrodes.push({ n: i, on: !!fd.get('on:' + i), t: g('t'), c: g('c'), z: g('z') });
          }
        } else data.rem = !!fd.get('rem');
        S.upsert('fittings', { id: L.uid('fit'), deviceId: d.id, patientId: d.patientId, at: fd.get('at'), kind: fd.get('kind'), by: me().id, notes: fd.get('notes').trim(), data: data, source: 'manual' });
        S.audit('Recorded ' + (L.FITTING_KINDS[fd.get('kind')] || 'fitting').toLowerCase(), d.patientId, deviceTitle(d));
      });
  }

  /* --- the bridge on this PC (paired per browser; the token never leaves this device) --- */
  const BRIDGE_URL = 'http://127.0.0.1:47820';
  const BRIDGE_KEY = 'tjs-device-bridge';
  let bridge = { state: 'unknown', sessions: [], error: '' };
  let bridgeEvents = null;
  function bridgeToken() { try { return (JSON.parse(localStorage.getItem(BRIDGE_KEY) || '{}')).token || ''; } catch (e) { return ''; } }
  function bridgeCall(method, pathName, bodyObj, noAuth) {
    const headers = { 'Content-Type': 'application/json' };
    if (!noAuth && bridgeToken()) headers.Authorization = 'Bearer ' + bridgeToken();
    return fetch(BRIDGE_URL + pathName, { method: method, headers: headers, body: bodyObj ? JSON.stringify(bodyObj) : undefined, cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) { const e = new Error(j.error || 'Bridge error'); e.status = r.status; throw e; } return j; }); });
  }
  function refreshBridge() {
    if (!bridgeToken()) { bridge = { state: 'unpaired', sessions: [] }; render(); return; }
    bridge.state = 'checking';
    return bridgeCall('GET', '/sessions').then(function (j) {
      bridge = { state: 'paired', sessions: j.sessions || [] };
      listenBridge();
      render();
    }, function (e) {
      bridge = { state: e.status === 401 ? 'unpaired' : 'offline', sessions: [], error: e.message };
      if (e.status === 401) try { localStorage.removeItem(BRIDGE_KEY); } catch (x) { /* storage blocked */ }
      render();
    });
  }
  function listenBridge() {
    if (bridgeEvents || !window.EventSource || !bridgeToken()) return;
    bridgeEvents = new EventSource(BRIDGE_URL + '/events?token=' + encodeURIComponent(bridgeToken()));
    bridgeEvents.addEventListener('session', function (ev) {
      try {
        const sess = JSON.parse(ev.data);
        if (!bridge.sessions.some(function (x) { return x.id === sess.id; })) bridge.sessions.push(sess);
        const m = L.matchBridgeSession(S.state, sess);
        toast('New fitting session from the fitting PC' + (m.patient ? ' – ' + pseud(m.patient) : ''));
      } catch (e) { /* ignore malformed */ }
    });
    bridgeEvents.onerror = function () { if (bridgeEvents.readyState === 2) bridgeEvents = null; };
  }
  function sessionLine(sess) {
    return sess.devices.map(function (d) { return esc((d.side ? d.side + ': ' : '') + [d.maker, d.model].filter(Boolean).join(' ')) + (d.serial ? ' <span class="muted">#' + esc(d.serial) + '</span>' : ''); }).join(' · ');
  }
  function bridgePanel(p) {
    let h = '<section class="card bridge"><div class="card-head"><div><h2>Fitting PC</h2><p class="small muted">Fittings saved in Noah or the maker\u2019s software on this PC reach TJS through the Device Bridge, and are checked before saving.</p></div>';
    if (bridge.state === 'unknown') { setTimeout(refreshBridge, 0); return h + '</div><p class="small muted">Looking for the bridge…</p></section>'; }
    if (bridge.state === 'unpaired' || bridge.state === 'offline' && !bridgeToken()) {
      return h + '</div><form id="bridge-pair" class="inline-form"><label>Pairing code shown by the bridge<input name="code" inputmode="numeric" maxlength="6" pattern="\\d{6}" required></label><button class="btn" type="submit">Pair</button></form>' +
        '<p class="small muted">Start it on the fitting PC: <code>node bridge/bridge.js --watch "C:\\Noah\\Export"</code> (see Device Bridge in the documentation).</p></section>';
    }
    if (bridge.state === 'offline') return h + '<button class="btn btn-sm" data-action="bridge-refresh">Try again</button></div><p class="small"><span class="badge badge-warn">Not running</span> The bridge on this PC is not answering. Start it, then try again.</p></section>';
    h += '<div class="head-actions"><span class="badge badge-good">Connected</span><button class="btn btn-sm btn-ghost" data-action="bridge-refresh">Check now</button><button class="btn btn-sm btn-ghost" data-action="bridge-unpair">Unpair</button></div></div>';
    const mine = [], other = [];
    bridge.sessions.forEach(function (sess) {
      const m = L.matchBridgeSession(S.state, sess);
      if (!m.patient) other.push({ s: sess, m: m });
      else if (m.patient.id === p.id) mine.push({ s: sess, m: m });
    });
    const row = function (x, assign) {
      return '<li><div class="row"><div><strong>' + esc(L.FITTING_KINDS[x.s.kind] || 'Fitting') + '</strong> · ' + esc(L.formatDate(x.s.at, { day: 'numeric', month: 'short' })) + (x.s.software ? ' · ' + esc(x.s.software) : '') +
        '<div class="small">' + sessionLine(x.s) + '</div>' + (assign ? '<div class="small muted">Patient number in the fitting software: ' + esc(x.s.patient.number || 'none') + (x.s.patient.name ? ' (' + esc(x.s.patient.name) + ')' : '') + '</div>' : '') +
        (x.m.already ? '<div class="small"><span class="badge badge-muted">Already imported</span></div>' : '') + '</div>' +
        '<div class="head-actions"><button class="btn btn-sm btn-primary" data-action="bridge-import" data-id="' + esc(x.s.id) + '" data-patient="' + p.id + '">' + (assign ? 'Import for ' + esc(p.caseCode) : 'Import') + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="bridge-dismiss" data-id="' + esc(x.s.id) + '">Dismiss</button></div></div></li>';
    };
    h += mine.length ? '<ul class="list flat">' + mine.map(function (x) { return row(x, false); }).join('') + '</ul>' : '<p class="small muted">No new sessions for ' + esc(p.caseCode) + '. Enter <strong>' + esc(p.caseCode) + '</strong> as the patient number in the fitting software so sessions match automatically.</p>';
    if (other.length) h += '<details><summary class="small">' + other.length + ' session' + (other.length === 1 ? '' : 's') + ' not matched to any patient</summary><ul class="list flat">' + other.map(function (x) { return row(x, true); }).join('') + '</ul></details>';
    return h + '</section>';
  }
  /* Import one bridge session into a patient: devices matched by serial (or added), one fitting per device. */
  function importBridgeSession(sessId, pid) {
    const sess = bridge.sessions.find(function (x) { return x.id === sessId; });
    const p = S.patient(pid);
    if (!sess || !p) return;
    const m = L.matchBridgeSession(S.state, Object.assign({}, sess, { patient: { number: p.caseCode } }));
    let added = 0;
    m.devices.forEach(function (x) {
      const inc = x.incoming;
      const d = x.existing || S.upsert('devices', { id: L.uid('dev'), patientId: p.id, type: inc.type || 'hearing-aid', side: inc.side || '', maker: inc.maker || '', model: inc.model || '', serial: inc.serial || '',
        firmware: inc.firmware || '', fittedAt: sess.at, warrantyTo: '', programs: inc.programs || [], status: 'active', notes: '', deptId: me().deptId || '' });
      if (x.existing) { d.firmware = inc.firmware || d.firmware; if ((inc.programs || []).length) d.programs = inc.programs; S.upsert('devices', d); } else added++;
      S.upsert('fittings', { id: L.uid('fit'), deviceId: d.id, patientId: p.id, at: sess.at, kind: (inc.electrodes || []).length ? 'mapping' : sess.kind || 'fine-tune', by: me().id,
        notes: [sess.software, sess.notes].filter(Boolean).join(' – '), data: (inc.electrodes || []).length ? { electrodes: inc.electrodes } : {}, source: 'bridge', bridgeRef: sess.id });
    });
    S.audit('Imported fitting session from the fitting PC', p.id, sess.devices.length + ' device(s)');
    bridgeCall('POST', '/ack', { id: sess.id }).catch(function () { /* stays in the bridge queue; already marked imported here */ });
    bridge.sessions = bridge.sessions.filter(function (x) { return x.id !== sess.id; });
    toast('Imported' + (added ? ' – ' + added + ' new device' + (added === 1 ? '' : 's') : ''));
    render();
  }
  Object.assign(ACTIONS, {
    'edit-device': function (el) { deviceForm(el.dataset.id, el.dataset.patient); },
    'new-fitting': function (el) { fittingForm(el.dataset.device); },
    'bridge-refresh': function () { refreshBridge(); },
    'bridge-unpair': function () { try { localStorage.removeItem(BRIDGE_KEY); } catch (e) { /* storage blocked */ } if (bridgeEvents) { bridgeEvents.close(); bridgeEvents = null; } bridge = { state: 'unpaired', sessions: [] }; render(); },
    'bridge-import': function (el) { importBridgeSession(el.dataset.id, el.dataset.patient); },
    'bridge-dismiss': function (el) {
      bridgeCall('POST', '/ack', { id: el.dataset.id }).then(function () { bridge.sessions = bridge.sessions.filter(function (x) { return x.id !== el.dataset.id; }); render(); }, function (e) { toast(e.message); });
    }
  });
  document.addEventListener('submit', function (ev) {
    if (ev.target.id !== 'bridge-pair') return;
    ev.preventDefault();
    const code = ev.target.querySelector('[name=code]').value.trim();
    bridgeCall('POST', '/pair', { code: code }, true).then(function (j) {
      try { localStorage.setItem(BRIDGE_KEY, JSON.stringify({ token: j.token, host: j.host, at: new Date().toISOString() })); } catch (e) { /* storage blocked */ }
      S.audit('Paired with the fitting PC bridge', null, j.host || '');
      toast('Paired with ' + (j.host || 'the fitting PC'));
      refreshBridge();
    }, function (e) { toast(e.status ? e.message : 'The bridge is not running on this PC.'); });
  });

  /* ---------- Overview: the organisation (or one department) at a glance ---------- */
  function viewOverview() {
    const u = me(), st = S.state, today = L.todayISO(), weekEnd = L.addDays(today, 6);
    const depts = deptsIManage();
    const ids = depts.map(function (d) { return d.id; });
    const lead = L.isOrgLead(u);
    const eps = st.episodes.filter(function (e) { return ids.indexOf(e.deptId) >= 0; });
    const inCare = eps.filter(function (e) { return e.status === 'active'; });
    const waiting = eps.filter(function (e) { return e.status === 'waiting'; });
    const refsIn = st.referrals.filter(function (r) { return r.status === 'pending' && (r.toDeptId ? ids.indexOf(r.toDeptId) >= 0 : lead || ids.indexOf('dep_slt') >= 0); });
    const pm = S.byId(st.patients);
    const apptDept = function (a) { return L.apptDept(st, a); };
    const appts = st.appointments.filter(function (a) { return a.status !== 'cancelled' && !a.busy && (lead || ids.indexOf(apptDept(a)) >= 0); });
    const todays = appts.filter(function (a) { return a.date === today; });
    const devices = st.devices.filter(function (d) { return lead || ids.indexOf(d.deptId) >= 0 || eps.some(function (e) { return e.patientId === d.patientId; }); });
    const devAlerts = devices.map(function (d) { return { d: d, a: L.deviceAlerts(d, st.fittings, today) }; }).filter(function (x) { return x.a.length; });
    const drafts = st.evaluations.filter(function (ev) { return ev.status === 'draft' && ids.indexOf(ev.deptId) >= 0; });
    const cover = st.appointments.filter(function (a) { return a.coverNeeded && a.date >= today; });
    const kpi = function (label, value, sub, href, alert) {
      return '<a class="kpi' + (alert ? ' alert' : '') + '" href="' + href + '"><span class="kpi-label">' + esc(label) + '</span><span class="kpi-value">' + value + '</span><span class="kpi-sub">' + esc(sub) + '</span></a>';
    };
    let html = '<header class="page-head"><div><p class="eyebrow">' + esc(lead ? 'Organisation' : depts[0] ? depts[0].name : '') + ' · ' + esc(L.formatDate(today, { weekday: 'long', day: 'numeric', month: 'long' })) + '</p>' +
      '<h1>Overview</h1><p class="muted">' + (lead ? depts.length + ' departments' : 'Your department') + ' · ' + esc(u.name) + '</p></div>' +
      '<div class="head-actions"><a class="btn" href="#/people">People</a><button class="btn btn-primary" data-action="request-patient">Request a patient</button></div></header>';
    html += '<section class="kpi-grid">' +
      kpi('In care', inCare.length, 'patients across ' + depts.length + ' department' + (depts.length === 1 ? '' : 's'), '#/dept?tab=care') +
      kpi('Today', todays.length, 'session' + (todays.length === 1 ? '' : 's') + ' booked', '#/team') +
      kpi('Referrals waiting', refsIn.length, 'to accept or allot', refsIn.some(function (r) { return r.toDeptId; }) ? '#/dept?tab=in' : '#/cases?tab=allot', refsIn.length > 0) +
      kpi('To allot', waiting.length, 'accepted, no clinician yet', '#/dept?tab=allot', waiting.length > 0) +
      kpi('Devices to review', devAlerts.length, 'warranty or overdue review', '#/patients', devAlerts.length > 0) +
      kpi('Needs cover', cover.length, 'upcoming sessions', '#/leave', cover.length > 0) + '</section>';
    const max = Math.max.apply(null, depts.map(function (d) { return eps.filter(function (e) { return e.deptId === d.id && e.status === 'active'; }).length; }).concat([1]));
    html += '<div class="overview-grid"><section class="card"><h2>Departments</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Department</th><th>Staff</th><th>In care</th><th></th><th>To allot</th><th>Referrals</th><th>This week</th></tr></thead><tbody>' +
      depts.map(function (d) {
        const de = eps.filter(function (e) { return e.deptId === d.id; });
        const care = de.filter(function (e) { return e.status === 'active'; }).length;
        const ins = st.referrals.filter(function (r) { return r.status === 'pending' && r.toDeptId === d.id; }).length + (d.discipline === 'slp' ? st.referrals.filter(function (r) { return r.status === 'pending' && !r.toDeptId; }).length : 0);
        const week = appts.filter(function (a) { return apptDept(a) === d.id && a.date >= today && a.date <= weekEnd; }).length;
        return '<tr><td><a href="#/dept?dept=' + d.id + '&tab=' + (isSpeechDept(d) ? 'in' : 'care') + '"><strong>' + esc(d.name) + '</strong></a>' + (deptLabel(d) !== d.name ? '<div class="muted small">' + esc(deptLabel(d)) + '</div>' : '') + '</td>' +
          '<td>' + st.users.filter(function (x) { return x.deptId === d.id; }).length + '</td><td>' + care + '</td><td><div class="bar" aria-hidden="true"><span style="width:' + Math.round(care / max * 100) + '%"></span></div></td>' +
          '<td>' + de.filter(function (e) { return e.status === 'waiting'; }).length + '</td><td>' + (ins ? '<span class="badge badge-warn">' + ins + '</span>' : '0') + '</td><td>' + week + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
    const attention = [];
    refsIn.slice().sort(function (a, b) { return PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || a.at.localeCompare(b.at); }).slice(0, 5).forEach(function (r) {
      const p = pm[r.patientId];
      attention.push('<li>' + prioBadge(r.priority) + ' <a href="' + (r.toDeptId ? '#/dept?dept=' + r.toDeptId + '&tab=in' : '#/cases?tab=allot') + '">' + esc(p ? pseud(p) : '—') + '</a> → ' + esc(r.toDeptId ? deptName(r.toDeptId) : 'Speech therapy') +
        '<div class="muted small">' + esc(r.reason || r.notes || '') + ' · since ' + esc(L.formatDate(r.at, { day: 'numeric', month: 'short' })) + '</div></li>');
    });
    devAlerts.slice(0, 4).forEach(function (x) {
      const p = pm[x.d.patientId];
      attention.push('<li><a href="#/patients/' + x.d.patientId + '?tab=devices">' + esc(deviceTitle(x.d)) + '</a> · ' + esc(p ? pseud(p) : '') + '<div class="muted small">' + esc(x.a.join(' · ')) + '</div></li>');
    });
    if (drafts.length) attention.push('<li>' + drafts.length + ' evaluation' + (drafts.length === 1 ? '' : 's') + ' still in draft</li>');
    html += '<div class="stack"><section class="card"><h2>Needs attention</h2>' + (attention.length ? '<ul class="feed">' + attention.join('') + '</ul>' : '<p class="muted small">Nothing waiting. All referrals answered and devices reviewed.</p>') + '</section>';
    if (lead) {
      const recent = st.audit.slice(-8).reverse();
      html += '<section class="card"><h2>Recent activity</h2>' + (recent.length ? '<ul class="feed">' + recent.map(function (e) {
        return '<li>' + esc(e.action) + (e.detail ? ' <span class="muted">' + esc(e.detail) + '</span>' : '') + '<div class="muted small">' + esc(e.user || '') + ' · ' + esc(fmtStamp(e.at)) + '</div></li>';
      }).join('') + '</ul>' : '<p class="muted small">No activity yet.</p>') + '</section>';
    }
    return html + '</div></div>';
  }

  /*
   * The director oversees the front desk but does not do its work: registering and booking patients, outside referrals,
   * check-in, payments and sending sessions to TJS Pay. The screens show it all; these buttons are left out for them
   * (and the server refuses the changes).
   */
  const DESK_WORK = ['new-intake', 'book-appt', 'outside-referral', 'register-ep', 'check-in', 'pay', 'pay-sync', 'undo-checkin'];
  /*
   * The director oversees: they look, refer patients and approve, and change nothing else. These are the actions open to
   * them (viewing, copying and printing, their own messages, leave, time and menu, referring, approving). A director who
   * also runs administration has the Administrator's actions too. Everything else is left off their screens, and the
   * server refuses the change anyway.
   */
  const DIRECTOR_ACTIONS = ['approve', 'decline', 'new-patient', 'request-patient', 'refer-dept', 'compose', 'leave-answer', 'invite-reply', 'new-event', 'clock-in', 'clock-out', 'clock-break', 'clock-fix',
    'customise-nav', 'customise-tabs', 'sign-out', 'lock-now', 'reconnect', 'choose-workspace', 'demo-login', 'toggle-names', 'sched-view', 'team-day', 'team-mode', 'team-set', 'team-toggle',
    'viewer-close', 'file-view', 'print', 'ics', 'ics-mine', 'consent-read', 'copy-audit', 'copy-consent-receipt', 'copy-doc', 'copy-log-report', 'copy-payroll', 'copy-picklist', 'copy-receipts',
    'copy-record', 'copy-record-one', 'copy-reminders', 'copy-report', 'letter-copy', 'make-backup', 'copy-backup', 'export', 'also-admin', 'review-register'];
  const ADMIN_ACTIONS = ['edit-branch', 'edit-dept', 'edit-service', 'user-dept', 'reset-pw', 'remove-user', 'copy-keys', 'erase', 'erase-selected', 'run-retention', 'deletion-test', 'mail-test',
    'mail-reminders-now', 'pay-disconnect', 'clean-start', 'clear-all', 'reset-demo', 'fake-patients', 'hr-reg', 'remove-pass', 'kiosk-staff'];
  function directorMay(act) {
    const u = me();
    if (!L.isOrgLead(u)) return true;
    return DIRECTOR_ACTIONS.indexOf(act) >= 0 || (L.runsAdmin(u) && ADMIN_ACTIONS.indexOf(act) >= 0);
  }
  function withoutDeskWork(html) {
    return html.replace(/<button[^>]*data-action="([a-z-]+)"[^>]*>[\s\S]*?<\/button>/g, function (m, act) { return directorMay(act) ? m : ''; });
  }
  // Forms on the director's own pages that they may still use: their leave, reviewing a register, and (running administration) the clinic's settings.
  const DIRECTOR_FORMS = ['leave-form', 'register-review', 'newpw-form', 'structure-form'];
  const ADMIN_FORMS = ['settings-form', 'modules-form', 'messaging-form', 'mail-form', 'tjs-pay-form', 'pass-form', 'user-form', 'autocover-form'];
  function readOnlyForDirector(root) {
    const admin = L.runsAdmin(me());
    root.querySelectorAll('form').forEach(function (f) {
      if (DIRECTOR_FORMS.indexOf(f.id) >= 0 || (admin && ADMIN_FORMS.indexOf(f.id) >= 0)) return;
      f.dataset.readonly = '1';
      f.querySelectorAll('input, select, textarea, button').forEach(function (x) { x.disabled = true; });
    });
    root.querySelectorAll('input[data-action], select[data-action], .cover-select, .file-pick, #currency-pick').forEach(function (x) { if (!directorMay(x.dataset.action || 'edit')) x.disabled = true; });
  }
  document.addEventListener('submit', function (ev) {
    if (ev.target.dataset && ev.target.dataset.readonly) { ev.preventDefault(); ev.stopImmediatePropagation(); toast('As director you oversee this.'); }
  }, true);

  /* ---------- TJS Pay: sessions marked "Due" are invoiced there; their billing status comes back ---------- */

  let payLast = null, paySyncing = false;
  function payConfig() { return S.isServer() ? (S.serverInfo().tjsPay || {}) : (S.state.settings.tjsPay || {}); }
  function payConnected() { const c = payConfig(); return S.isServer() ? !!c.connected : !!c.url; }
  function canPaySync() { return me().role === 'admin'; }
  /* Send what is due and fetch statuses. Browser on its own: straight to TJS Pay. Clinic server: the server does it (it holds the key). */
  function paySync(quiet) {
    if (paySyncing || !payConnected() || !canPaySync()) return Promise.resolve(null);
    paySyncing = true;
    const c = payConfig();
    let run;
    if (S.isServer()) run = S.call('POST', 'api/tjs-pay/sync', {});
    else {
      const payload = L.paySyncPayload(S.state);
      run = fetch(String(c.url).replace(/\/+$/, '') + '/api/tjs/sync', { method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: Object.assign({ 'Content-Type': 'application/json' }, c.key ? { 'X-TJS-Key': c.key } : {}), body: JSON.stringify(payload) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) { if (!res.ok) throw new Error(j.error || 'TJS Pay refused this (' + res.status + ').'); return j; }); },
          function () { throw new Error('Can’t reach TJS Pay at ' + c.url + '.'); })
        .then(function (res) {
          const changed = L.applyPayResult(S.state, res);
          changed.forEach(function (a) { S.upsert('appointments', a); });
          if (changed.length) S.audit('Billing status from TJS Pay', null, changed.length + ' sessions updated');
          res.changed = changed.length;
          return res;
        });
    }
    return run.then(function (res) {
      paySyncing = false;
      payLast = { at: Date.now(), ok: true, added: (res && res.added) || {}, warnings: (res && res.warnings) || [], changed: (res && res.changed) || 0, practice: res && res.practice };
      if (!quiet) toast('TJS Pay: ' + ((payLast.added.sessions || 0) ? payLast.added.sessions + ' sent to invoice' : 'nothing new to send') + (payLast.changed ? ' · ' + payLast.changed + ' updated' : ''));
      return payLast;
    }, function (e) {
      paySyncing = false;
      payLast = { at: Date.now(), ok: false, error: e.message };
      if (!quiet) toast(e.message);
      return payLast;
    });
  }
  /* Keep statuses fresh on the billing screens: at most every five minutes, in the background. */
  function payAutoSync() {
    if (!payConnected() || !canPaySync() || paySyncing || (payLast && Date.now() - payLast.at < 5 * 60 * 1000)) return;
    const here = route;
    paySync(true).then(function (r) { if (r && route === here) render(); });
  }
  function payState(a) {
    const t = a.payment && a.payment.tjsPay;
    if (!t) return a.payment && a.payment.status === 'due' && payConnected() ? '<span class="badge badge-muted nocap">Not sent to TJS Pay yet</span>' : '';
    const cls = { paid: 'badge-good', overdue: 'badge-warn', part_paid: 'badge-info', invoiced: 'badge-info', draft: 'badge-muted', to_invoice: 'badge-muted', withdrawn: 'badge-muted', cancelled: 'badge-muted' }[t.state] || 'badge-muted';
    return '<span class="badge ' + cls + ' nocap" title="TJS Pay' + (t.invoice ? ': invoice ' + esc(t.invoice) : '') + '">TJS Pay: ' + esc(L.PAY_STATES[t.state] || t.state) + '</span>';
  }
  function payLastLine() {
    if (!payLast) {
      // What the front desk last fetched, from the sessions themselves.
      const at = S.state.appointments.reduce(function (m, a) { const c = a.payment && a.payment.tjsPay && a.payment.tjsPay.checkedAt; return c && c > m ? c : m; }, '');
      return at ? '<span class="small">Last checked ' + esc(L.formatDate(at.slice(0, 10), { day: 'numeric', month: 'short' })) + ' ' + esc(new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) + ' by the front desk.</span>'
        : '<span class="muted small">Not checked yet.</span>';
    }
    const when = new Date(payLast.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return payLast.ok ? '<span class="small">Last checked ' + esc(when) + (payLast.practice ? ' · ' + esc(payLast.practice) : '') + '.</span>' + (payLast.warnings || []).map(function (w) { return '<div class="small bad">' + esc(w) + '</div>'; }).join('')
      : '<span class="small bad">' + esc(payLast.error) + ' (' + esc(when) + ')</span>';
  }
  /*
   * TJS Pay inside TJS: /pay/ on the same address (the clinic server, or the published site's Worker), opened as the
   * signed-in person's part of it. Returns the address, '' when it can only open in its own tab, null when not for them.
   */
  function payFrameSrc(extra) {
    const role = L.payRole(me());
    if (!role || !payConnected()) return null;
    const q = '?as=' + encodeURIComponent(role) + (extra || '');
    if (S.isServer()) return 'pay/' + q;
    const c = S.state.settings.tjsPay || {};
    const site = /^https:$/.test(location.protocol) && location.hostname !== 'localhost';
    return site && c.url === L.PAY_DEMO_URL ? 'pay/' + q : '';
  }
  function payFrame(extra, label) {
    const src = payFrameSrc(extra);
    if (src === null) return '<p class="muted">Billing is not part of your work in TJS.</p>';
    if (!src) {
      const c = payConfig(), href = String(c.url || '').replace(/\/+$/, '') + '/?as=' + encodeURIComponent(L.payRole(me())) + (extra || '');
      return '<section class="card"><p>TJS Pay opens in its own tab from here.</p><a class="btn btn-primary" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">Open TJS Pay ↗</a></section>';
    }
    return '<iframe class="pay-frame" title="' + esc(label || 'TJS Pay') + '" src="' + esc(src) + '"></iframe>';
  }
  function viewBilling(params) {
    const u = me(), role = L.payRole(u);
    const what = { billing: 'Invoices, payments, insurance and check-in links. Finance (budgets and department requests) is done by the Administrator.',
      finance: 'Department budgets, departments\u2019 money requests and payouts, outside providers and expenses. The director approves budgets and money requests; billing is done by the front desk and you see it.',
      'finance+approve': 'Department budgets, money requests and payouts are yours, and so is approving them. Billing is done by the front desk and you see it.',
      approve: 'You oversee billing and finance and approve department budgets and money requests. The front desk bills; the Administrator does finance.' }[role] ||
      'Your department\u2019s budget for the year, what it has spent, and money you ask for.';
    return '<header class="page-head"><div><p class="eyebrow">TJS Pay</p><h1>' + esc(role === 'billing' ? 'Billing' : /^dep_/.test(role) ? 'Budget · ' + deptName(role) : role === 'finance' ? 'Finance' : 'Billing & finance') + '</h1><p class="muted">' + esc(what) + '</p></div></header>' +
      payFrame('', 'TJS Pay');
  }

  /* Privacy & settings: connect TJS Pay (director). */
  function paySection() {
    const c = payConfig(), srv = S.isServer();
    let h = '<section class="card" id="tjs-pay"><div class="card-head"><h2>TJS Pay: billing</h2>' + (payConnected() ? '<span class="badge badge-good">Connected</span>' : '<span class="badge badge-muted">Not connected</span>') + '</div>' +
      '<p class="small">Sessions the front desk marks <strong>Due</strong> go to TJS Pay, which invoices the family (PayPal, or cash, UPI or bank transfer recorded there) and follows up. Each session here then shows <em>To invoice</em>, <em>Invoiced</em>, <em>Overdue</em> or <em>Paid</em>. ' +
      'Only billing facts are sent: the patient’s name, case code, parent or guardian and email, the department, service, fee and date. Never diagnoses, notes or goals. Departments and fees set here are used there.</p>';
    if (srv) {
      h += '<p class="small">On the clinic server, the connection is set on the server so its key never reaches a browser: start it with <code>TJS_PAY_URL</code> and <code>TJS_PAY_KEY</code> (the same key as <code>TJS_KEY</code> in TJS Pay).' + (c.url ? ' Connected to <strong>' + esc(c.url) + '</strong>.' : '') + '</p>';
    } else {
      h += '<form id="tjs-pay-form"><div class="grid-2"><label>TJS Pay address<input name="url" type="url" value="' + esc(c.url || '') + '" placeholder="https://tjs-pay.yourclinic.in"></label>' +
        '<label>Connection key<input name="key" type="password" autocomplete="off" value="' + esc(c.key || '') + '" placeholder="' + (S.isDemo() ? 'Not needed for the demo' : 'The TJS_KEY set in TJS Pay') + '"></label></div>' +
        (S.isDemo() ? '<p class="small muted">The demo is connected to the TJS Pay demo: the same clinic, departments and patients, in rupees, with PayPal simulated.</p>' : '<p class="small muted">The key is kept on this device only. Anyone who has it can send sessions to TJS Pay and read their billing status.</p>') +
        '<div class="actions"><button class="btn btn-primary" type="submit">Save</button>' + (c.url ? '<button class="btn" type="button" data-action="pay-disconnect">Disconnect</button>' : '') + '</div></form>';
    }
    h += '<p class="small muted">Who does what in TJS Pay: the front desk bills families; the Administrator does finance (department budgets, money requests and payouts); the director sees it all and approves budgets and money requests' +
      ' (a director who runs administration does both). Department heads see their own budget and ask for money there.</p>';
    if (payConnected()) h += '<div class="actions wrap"><button class="btn" data-action="pay-sync">Send due sessions and check now</button> ' + payLastLine() + (c.url && !srv ? ' <a class="small" href="' + esc(String(c.url).replace(/\/+$/, '')) + '" target="_blank" rel="noopener noreferrer">Open TJS Pay ↗</a>' : '') + '</div>';
    return h + '</section>';
  }
  /* Reports: where the money marked due stands in TJS Pay. */
  function payReportCard() {
    if (!payConnected()) return '';
    const by = {};
    S.state.appointments.forEach(function (a) {
      if (!a.payment || (!a.payment.tjsPay && !L.payBillable(a))) return;
      const k = a.payment.tjsPay ? a.payment.tjsPay.state : 'not_sent';
      by[k] = by[k] || { n: 0, amount: 0 }; by[k].n++; by[k].amount += Number(a.payment.amount) || 0;
    });
    const order = ['not_sent', 'to_invoice', 'draft', 'invoiced', 'part_paid', 'overdue', 'paid', 'cancelled', 'withdrawn'];
    const rows = order.filter(function (k) { return by[k]; });
    return '<section class="card"><div class="card-head"><h2>Billing in TJS Pay</h2><button class="btn btn-sm" data-action="pay-sync">Check now</button></div>' +
      (rows.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Stage</th><th class="num">Sessions</th><th class="num">Amount</th></tr></thead><tbody>' + rows.map(function (k) {
        return '<tr><td>' + esc(k === 'not_sent' ? 'Due, not sent yet' : L.PAY_STATES[k]) + '</td><td class="num">' + by[k].n + '</td><td class="num">' + esc(money(by[k].amount)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted small">Nothing has been marked due.</p>') + '<p>' + payLastLine() + '</p></section>';
  }
  Object.assign(ACTIONS, {
    'pay-sync': function () { paySync(false).then(function () { render(); }); },
    'pay-disconnect': function () {
      if (!confirm('Disconnect TJS Pay on this device? Sessions already sent stay in TJS Pay.')) return;
      delete S.state.settings.tjsPay; S.save(); payLast = null; S.audit('Disconnected TJS Pay'); render();
    }
  });
  Object.assign(SUBMITS, {
    'tjs-pay-form': function (form) {
      const url = form.querySelector('[name=url]').value.trim(), key = form.querySelector('[name=key]').value.trim();
      if (url && !/^https:\/\/[^\s/]+/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(url)) { toast('Use the https:// address of your TJS Pay.'); return; }
      S.state.settings.tjsPay = url ? { url: url.replace(/\/+$/, ''), key: key } : undefined;
      if (!url) delete S.state.settings.tjsPay;
      S.save(); payLast = null; S.audit(url ? 'Connected TJS Pay' : 'Disconnected TJS Pay', null, url);
      if (url) paySync(false).then(function () { render(); }); else render();
    }
  });

  /* ---------- fees and payments ---------- */

  function money(n) { return L.formatMoney(n, L.currencyFor(S.state.settings)); }
  function servicesOf(deptId) { return S.state.services.filter(function (x) { return x.deptId === deptId && x.active !== false; }); }
  function payBadge(a) {
    const p = a.payment;
    if (!p) return '<span class="badge badge-muted">No payment yet</span>';
    const cls = { paid: 'badge-good', insurance: 'badge-info', waived: 'badge-muted', due: 'badge-warn' }[p.status] || '';
    return '<span class="badge ' + cls + ' nocap">' + esc(L.PAY_STATUS[p.status] || p.status) + ' ' + esc(money(p.amount)) + '</span>' + (p.tjsPay || p.status === 'due' ? ' ' + payState(a) : '');
  }
  /* Check in (optionally) and record what was charged and how it was paid. */
  function paymentForm(a, checkIn) {
    const dId = apptDeptId(a), svcs = servicesOf(dId), p = a.payment || {};
    const pick = svcs.find(function (x) { return x.id === p.serviceId; }) || svcs.find(function (x) { return Number(x.minutes) === Number(a.duration); }) || svcs[0] || {};
    const form = openModal((checkIn ? 'Check in – ' : 'Payment – ') + pseud(S.patient(a.patientId)),
      '<p class="small muted">' + esc(deptName(dId)) + ' · ' + esc(L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + esc(L.formatTime(a.time)) + ' · ' + esc(userName(L.clinicianFor(a, S.patient(a.patientId)))) + '</p>' +
      '<div class="grid-2"><label>Service<select name="service" id="pay-service">' + opt('', svcs.length ? 'Choose…' : 'No fees set for this department') + svcs.map(function (x) { return '<option value="' + x.id + '" data-price="' + esc(x.price) + '"' + (x.id === (p.serviceId || pick.id) ? ' selected' : '') + '>' + esc(x.name + ' – ' + money(x.price)) + '</option>'; }).join('') + '</select></label>' +
      '<label>Amount<input type="number" min="0" step="1" name="amount" id="pay-amount" value="' + esc(p.amount != null ? p.amount : pick.price || '') + '"></label></div>' +
      '<div class="grid-3"><label>Payment<select name="status">' + Object.keys(L.PAY_STATUS).map(function (k) { return opt(k, L.PAY_STATUS[k], k === (p.status || 'paid')); }).join('') + '</select></label>' +
      '<label>Method<select name="method">' + opt('', '—') + L.PAY_METHODS.map(function (m) { return opt(m, m, m === p.method); }).join('') + '</select></label>' +
      '<label>Receipt no.<input name="receipt" value="' + esc(p.receipt || '') + '"></label></div>' +
      '<p class="small muted">Recorded for the department’s income report. Mark it <em>Due</em> to collect later' + (payConnected() ? ': TJS Pay then invoices the family.' : '.') + '</p>',
      function (fd) {
        const svc = S.state.services.find(function (x) { return x.id === fd.get('service'); }) || {};
        a.payment = { serviceId: svc.id || '', service: svc.name || '', amount: Number(fd.get('amount')) || 0, status: fd.get('status'), method: fd.get('method'), receipt: fd.get('receipt').trim(),
          at: new Date().toISOString(), by: me().id, deptId: dId };
        if (checkIn && !a.checkedInAt) {
          const now = new Date();
          a.checkedInAt = now.toISOString(); a.checkedInTime = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'); a.checkedInBy = me().id;
          const who = L.clinicianFor(a, S.patient(a.patientId));
          if (who && who !== me().id) S.send(who, { kind: 'note', patientId: a.patientId, link: '#/session/' + a.id, subject: 'Arrived – ' + pseud(S.patient(a.patientId)) + ', ' + L.formatTime(a.time), body: 'Checked in at the front desk.' });
          S.audit('Checked in', a.patientId);
        }
        S.upsert('appointments', a);
        S.audit('Recorded payment', a.patientId, (L.PAY_STATUS[a.payment.status] || '') + ' ' + money(a.payment.amount));
        toast(checkIn ? 'Checked in · ' + (L.PAY_STATUS[a.payment.status] || '') + ' ' + money(a.payment.amount) : 'Payment saved');
      });
    form.querySelector('[type=submit]').textContent = checkIn ? 'Check in' : 'Save';
  }
  document.addEventListener('change', function (ev) {
    if (ev.target.id !== 'pay-service') return;
    const o = ev.target.selectedOptions[0];
    if (o && o.dataset.price) document.getElementById('pay-amount').value = o.dataset.price;
  });
  function paymentsDue() {
    return visibleAppts(S.state.appointments).filter(function (a) { return a.payment && a.payment.status === 'due'; }).sort(function (a, b) { return a.date.localeCompare(b.date); });
  }

  /* Settings → Services & fees: each department sets its own; the director sees and can set them all. */
  function servicesSection() {
    // The Administrator sets every department's fees and the currency (the director sees them); a head their own department's.
    const u = me(), lead = L.runsAdmin(u) || L.isOrgLead(u);
    if (!lead && !L.isDeptHead(u)) return '';
    const depts = lead ? S.departments() : [S.dept(u.deptId)].filter(Boolean);
    return '<section class="card" id="fees"><div class="card-head"><h2>Services &amp; fees</h2>' +
      (lead ? '<label class="inline">Currency <select id="currency-pick">' + ['INR', 'GBP', 'EUR', 'SEK', 'USD'].map(function (c) { return opt(c, c, c === L.currencyFor(S.state.settings)); }).join('') + '</select></label>' : '') + '</div>' +
      '' +
      depts.map(function (d) {
        const list = S.state.services.filter(function (x) { return x.deptId === d.id; });
        return '<h3>' + esc(d.name) + '</h3><div class="table-wrap"><table class="tbl"><thead><tr><th>Service</th><th>Minutes</th><th>Fee</th><th></th></tr></thead><tbody>' +
          (list.length ? list.map(function (x) {
            return '<tr' + (x.active === false ? ' class="muted"' : '') + '><td>' + esc(x.name) + (x.active === false ? ' <span class="badge badge-muted">Not offered</span>' : '') + '</td><td>' + esc(x.minutes || '') + '</td><td>' + esc(money(x.price)) + '</td>' +
              '<td><button class="btn btn-sm btn-ghost" data-action="edit-service" data-id="' + x.id + '">Edit</button></td></tr>';
          }).join('') : '<tr><td colspan="4" class="muted">No services yet.</td></tr>') + '</tbody></table></div>' +
          '<div class="actions wrap"><button class="btn btn-sm" data-action="edit-service" data-dept="' + d.id + '">+ Add service</button></div>';
      }).join('') + '</section>';
  }

  /* ---------- registers: daily, weekly and monthly ---------- */

  const PERIODS = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];
  const REG_STATUS = { draft: 'Draft', submitted: 'Submitted', approved: 'Approved', returned: 'Sent back' };
  function regBadge(r) {
    if (!r) return '<span class="badge badge-muted">Not started</span>';
    const cls = { draft: '', submitted: 'badge-info', approved: 'badge-good', returned: 'badge-warn' }[r.status] || '';
    return '<span class="badge ' + cls + '">' + esc(r.scope === 'dept' && r.status === 'approved' ? 'Acknowledged' : REG_STATUS[r.status] || r.status) + '</span>';
  }
  function findRegister(scope, who, period, start) {
    return S.state.registers.find(function (r) { return r.scope === scope && r.period === period && r.start === start && (scope === 'dept' ? r.deptId === who : r.userId === who); });
  }
  function countsTable(c, withMoney) {
    const cells = [[(inVisits() ? 'Visits' : 'Sessions') + ' booked', c.booked], ['Attended', c.attended], ['Did not attend', c.missed], ['Cancelled', c.cancelled], ['Patients seen', c.patientsSeen], ['New patients', c.newPatients],
      ['Discharged', c.discharged], ['Assessments', c.assessments], ['Hours', c.hours]];
    if (withMoney) cells.push(['Collected', money(c.collected)], ['Insurance', money(c.insurance)], ['Due', money(c.due)]);
    return '<div class="reg-counts">' + cells.map(function (x) { return '<div><span class="kpi-label">' + esc(x[0]) + '</span><strong>' + esc(x[1]) + '</strong></div>'; }).join('') + '</div>';
  }
  function patientRows(rows) {
    if (!rows.length) return '<p class="small muted">No sessions in this period.</p>';
    return '<div class="table-wrap"><table class="tbl"><thead><tr><th>Patient</th><th>Booked</th><th>Attended</th><th>Did not attend</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + esc(r.caseCode) + '</td><td>' + r.booked + '</td><td>' + r.attended + '</td><td>' + r.missed + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }
  function regHistory(r) {
    return (r && (r.history || []).length) ? '<ol class="timeline small">' + r.history.slice().reverse().map(function (h) {
      return '<li><span class="muted">' + esc(fmtStamp(h.at)) + '</span> <strong>' + esc(userName(h.by)) + '</strong> ' + esc(h.action) + (h.note ? '<div>' + esc(h.note) + '</div>' : '') + '</li>';
    }).join('') + '</ol>' : '';
  }

  function viewRegisters(params) {
    const u = me();
    if (u.role === 'admin') return noAccess();
    if (L.isOrgLead(u)) return viewFigures(params);
    const head = L.isDeptHead(u);
    const tabsList = (head ? [['check', 'To check'], ['dept', 'Department monthly']] : []).concat(head ? [] : PERIODS).concat([['history', head ? 'Checked' : 'History']]);
    const tab = tabsList.some(function (t) { return t[0] === params.tab; }) ? params.tab : tabsList[0][0];
    const reviewers = L.leaveApprovers(S.state, u).map(userName).join(', ') || 'your supervisor';
    let html = '<header class="page-head"><div><p class="eyebrow">' + esc(deptName(u.deptId)) + '</p><h1>Registers</h1><p class="muted">' +
      (head ? 'Check your team’s registers, then send the department’s monthly register to the director' : 'Daily, weekly and monthly registers, filled in from your ' + unitWord() + 's. Add remarks and submit them to ' + esc(reviewers) + '.') + '</p></div></header>' +
      tabs('#/registers', tab, tabsList);
    if (tab === 'check') {
      const list = S.state.registers.filter(function (r) { return r.scope === 'person' && r.status === 'submitted' && L.registerReviewers(S.state, r).indexOf(u.id) >= 0; }).sort(function (a, b) { return a.start.localeCompare(b.start); });
      if (!list.length) return html + '<div class="empty"><p>No registers waiting to be checked.</p></div>';
      return html + '<ul class="list">' + list.map(function (r) {
        return '<li><a class="row" href="#/register/' + r.id + '"><div><strong>' + esc(userName(r.userId)) + '</strong> · ' + esc(PERIODS.find(function (p) { return p[0] === r.period; })[1]) + ' · ' + esc(L.periodLabel(r.period, r.start)) +
          '<div class="muted small">' + esc((r.counts || {}).attended || 0) + ' attended · ' + esc((r.counts || {}).patientsSeen || 0) + ' patients' + (r.remarks ? ' · “' + esc(r.remarks.slice(0, 60)) + '”' : '') + '</div></div><span class="btn btn-sm btn-primary">Check</span></a></li>';
      }).join('') + '</ul>';
    }
    if (tab === 'history') {
      const list = S.state.registers.filter(function (r) { return head ? (r.scope === 'dept' ? r.deptId === u.deptId : L.registerReviewers(S.state, r).indexOf(u.id) >= 0 && r.status !== 'draft') : r.userId === u.id; })
        .sort(function (a, b) { return b.start.localeCompare(a.start); });
      if (!list.length) return html + '<div class="empty"><p>No registers yet.</p></div>';
      return html + '<div class="table-wrap"><table class="tbl"><thead><tr><th>Register</th><th>Period</th>' + (head ? '<th>Who</th>' : '') + '<th>Status</th><th></th></tr></thead><tbody>' + list.map(function (r) {
        return '<tr><td>' + (r.scope === 'dept' ? 'Department monthly' : esc(PERIODS.find(function (p) { return p[0] === r.period; })[1])) + '</td><td>' + esc(L.periodLabel(r.period, r.start)) + '</td>' + (head ? '<td>' + esc(r.scope === 'dept' ? deptName(r.deptId) : userName(r.userId)) + '</td>' : '') +
          '<td>' + regBadge(r) + '</td><td><a class="btn btn-sm btn-ghost" href="#/register/' + r.id + '">Open</a></td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    // A register to fill in: a person's daily/weekly/monthly, or the department's monthly.
    const scope = tab === 'dept' ? 'dept' : 'person', period = tab === 'dept' ? 'month' : tab;
    const range = L.periodRange(period, params.date || (period === 'day' ? L.todayISO() : L.todayISO()));
    const reg = findRegister(scope, scope === 'dept' ? u.deptId : u.id, period, range.start);
    const live = L.registerCounts(S.state, scope === 'dept' ? { deptId: u.deptId, start: range.start, end: range.end } : { userId: u.id, start: range.start, end: range.end });
    const locked = reg && (reg.status === 'submitted' || reg.status === 'approved');
    const shown = locked && reg.counts ? { counts: reg.counts, patients: reg.patients || [] } : live;
    const prevDate = L.addDays(range.start, -1), nextDate = L.addDays(range.end, 1);
    html += '<div class="date-nav"><a class="btn btn-ghost" href="#/registers?tab=' + tab + '&date=' + prevDate + '" aria-label="Previous">‹</a><strong>' + esc(L.periodLabel(period, range.start)) + '</strong>' +
      (nextDate <= L.addDays(L.todayISO(), 1) ? '<a class="btn btn-ghost" href="#/registers?tab=' + tab + '&date=' + nextDate + '" aria-label="Next">›</a>' : '') + ' ' + regBadge(reg) + '</div>';
    if (reg && reg.status === 'returned') { const last = (reg.history || []).filter(function (h) { return h.action === 'sent back'; }).slice(-1)[0]; html += '<div class="callout warn"><strong>Sent back by ' + esc(userName(last && last.by)) + '</strong><span>' + esc(last && last.note || '') + '</span></div>'; }
    html += '<section class="card"><h2>' + (scope === 'dept' ? esc(deptName(u.deptId)) + ' – the month' : 'Your ' + esc(PERIODS.find(function (p) { return p[0] === period; })[1].toLowerCase()) + ' register') + '</h2>' +
      '<p class="small muted">Filled in from ' + unitWord() + 's, assessments' + (scope === 'dept' ? ' and payments' : '') + ' in TJS' + (locked ? ', as submitted' : '') + '.</p>' + countsTable(shown.counts, scope === 'dept') + '</section>';
    if (scope === 'dept') {
      const team = S.state.users.filter(function (x) { return x.deptId === u.deptId && ['therapist', 'student', 'diagnostician'].indexOf(x.role) >= 0; });
      html += '<section class="card"><h2>Team registers for the month</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Person</th><th>Monthly register</th></tr></thead><tbody>' + team.map(function (x) {
        const r = findRegister('person', x.id, 'month', range.start);
        return '<tr><td>' + esc(x.name) + ' <span class="muted small">' + esc(title(x)) + '</span></td><td>' + regBadge(r) + (r ? ' <a class="small" href="#/register/' + r.id + '">Open</a>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
    } else html += '<section class="card"><h2>Patients</h2>' + patientRows(shown.patients) + '</section>';
    html += '<form id="register-form" class="card" data-scope="' + scope + '" data-period="' + period + '" data-start="' + range.start + '" data-end="' + range.end + '">' +
      '<label>Remarks<textarea name="remarks" rows="3" placeholder="' + (scope === 'dept' ? 'Highlights, problems, staffing, equipment' : 'Anything your supervisor should know: cover, cancellations, concerns') + '"' + (locked ? ' disabled' : '') + '>' + esc(reg ? reg.remarks || '' : '') + '</textarea></label>' +
      (locked ? '' : '<div class="actions wrap end"><button class="btn" name="intent" value="draft">Save draft</button><button class="btn btn-primary" name="intent" value="submit">Submit to ' + esc(scope === 'dept' ? 'the director' : reviewers) + '</button></div>') + '</form>' + regHistory(reg);
    return html;
  }
  function submitRegister(form, intent) {
    const u = me(), scope = form.dataset.scope, period = form.dataset.period, start = form.dataset.start, end = form.dataset.end;
    let reg = findRegister(scope, scope === 'dept' ? u.deptId : u.id, period, start);
    const data = L.registerCounts(S.state, scope === 'dept' ? { deptId: u.deptId, start: start, end: end } : { userId: u.id, start: start, end: end });
    reg = Object.assign(reg || { id: L.uid('reg'), scope: scope, userId: scope === 'dept' ? '' : u.id, deptId: u.deptId, period: period, start: start, end: end, history: [] },
      { remarks: form.querySelector('[name=remarks]').value.trim(), counts: data.counts, patients: scope === 'dept' ? [] : data.patients, updatedAt: new Date().toISOString() });
    if (intent === 'submit') {
      reg.status = 'submitted'; reg.submittedAt = new Date().toISOString(); reg.submittedBy = u.id;
      reg.history = (reg.history || []).concat([{ at: reg.submittedAt, by: u.id, action: 'submitted' }]);
      const to = L.registerReviewers(S.state, reg);
      S.send(to, { kind: 'register', link: '#/register/' + reg.id, subject: (scope === 'dept' ? deptName(u.deptId) + ' monthly register' : PERIODS.find(function (p) { return p[0] === period; })[1] + ' register – ' + u.name) + ', ' + L.periodLabel(period, start), body: reg.remarks || 'Ready to check.' });
    } else reg.status = reg.status === 'returned' ? 'returned' : 'draft';
    S.upsert('registers', reg);
    S.audit(intent === 'submit' ? 'Submitted register' : 'Saved register draft', null, L.periodLabel(period, start));
    toast(intent === 'submit' ? 'Submitted' : 'Draft saved');
    render();
  }

  /* One register, for the person who checks it (supervisor or director). */
  function viewRegister(id) {
    const r = S.state.registers.find(function (x) { return x.id === id; });
    if (!r) return '<div class="empty"><p>Register not found.</p></div>';
    const u = me();
    const reviewer = L.registerReviewers(S.state, r).indexOf(u.id) >= 0, owner = r.scope === 'dept' ? L.isDeptHead(u) && u.deptId === r.deptId : r.userId === u.id;
    if (!reviewer && !owner) return noAccess();
    const name = r.scope === 'dept' ? deptName(r.deptId) + ' – department monthly' : userName(r.userId) + ' – ' + PERIODS.find(function (p) { return p[0] === r.period; })[1].toLowerCase();
    let html = '<a class="back" href="' + (L.isOrgLead(u) ? '#/figures' : '#/registers') + '">‹ ' + (L.isOrgLead(u) ? 'Reports' : 'Registers') + '</a>' +
      '<header class="page-head"><div><p class="eyebrow">' + esc(deptName(r.deptId)) + '</p><h1>' + esc(L.periodLabel(r.period, r.start)) + '</h1><p class="muted">' + esc(name) + ' ' + regBadge(r) + '</p></div></header>' +
      '<section class="card"><h2>Counts</h2>' + countsTable(r.counts || {}, r.scope === 'dept') + '</section>' +
      (r.scope === 'dept' ? '' : '<section class="card"><h2>Patients</h2>' + patientRows(r.patients || []) + '</section>') +
      '<section class="card"><h2>Remarks</h2><p class="pre">' + esc(r.remarks || '—') + '</p></section>';
    if (reviewer && r.status === 'submitted') {
      html += '<form id="register-review" data-id="' + r.id + '" class="card"><h2>Check</h2><label>Note (needed when sending back)<textarea name="note" rows="2"></textarea></label>' +
        '<div class="actions wrap end"><button class="btn" name="intent" value="return">Send back</button><button class="btn btn-primary" name="intent" value="approve">' + (r.scope === 'dept' ? 'Acknowledge' : 'Approve') + '</button></div></form>';
    }
    return html + regHistory(r);
  }
  function reviewRegister(form, intent) {
    const r = S.state.registers.find(function (x) { return x.id === form.dataset.id; });
    const note = form.querySelector('[name=note]').value.trim();
    if (intent === 'return' && !note) { toast('Say what needs changing.'); return; }
    r.status = intent === 'approve' ? 'approved' : 'returned';
    r.history = (r.history || []).concat([{ at: new Date().toISOString(), by: me().id, action: intent === 'approve' ? (r.scope === 'dept' ? 'acknowledged' : 'approved') : 'sent back', note: note }]);
    S.upsert('registers', r);
    S.send(r.scope === 'dept' ? L.headsOf(S.state, r.deptId) : [r.userId], { kind: 'register', link: '#/registers', subject: 'Register ' + (intent === 'approve' ? (r.scope === 'dept' ? 'acknowledged' : 'approved') : 'sent back') + ' – ' + L.periodLabel(r.period, r.start), body: note });
    S.audit((intent === 'approve' ? 'Approved' : 'Sent back') + ' register', null, L.periodLabel(r.period, r.start));
    toast(intent === 'approve' ? 'Done' : 'Sent back');
    go(L.isOrgLead(me()) ? '#/figures' : '#/registers?tab=check');
  }
  document.addEventListener('submit', function (ev) {
    if (ev.target.id === 'register-form') { ev.preventDefault(); submitRegister(ev.target, ev.submitter && ev.submitter.value); }
    if (ev.target.id === 'register-review') { ev.preventDefault(); reviewRegister(ev.target, ev.submitter && ev.submitter.value); }
  });

  /* ---------- the director's reports: patients and income by department and month ---------- */

  function viewFigures(params) {
    const u = me();
    if (!L.isOrgLead(u)) return noAccess();
    payAutoSync();
    const year = Number(params.year) || Number(L.todayISO().slice(0, 4));
    const metric = ['income', 'newPatients', 'patientsSeen', 'attended'].indexOf(params.metric) >= 0 ? params.metric : 'income';
    const rep = L.yearReport(S.state, year);
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const thisMonth = Number(L.todayISO().slice(5, 7)), current = year === Number(L.todayISO().slice(0, 4));
    const fmt = function (v) { return metric === 'income' ? money(v) : String(v); };
    const totIncome = rep.reduce(function (t, r) { return t + r.total.income; }, 0), totDue = rep.reduce(function (t, r) { return t + r.total.due; }, 0);
    const totNew = rep.reduce(function (t, r) { return t + r.total.newPatients; }, 0), totSessions = rep.reduce(function (t, r) { return t + r.total.attended; }, 0);
    const monthIncome = current ? rep.reduce(function (t, r) { return t + r.months[thisMonth - 1].income; }, 0) : 0;
    const href = function (y, m) { return '#/figures?year=' + y + '&metric=' + m; };
    let html = '<header class="page-head"><div><p class="eyebrow">Organisation</p><h1>Reports</h1></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="' + href(year - 1, metric) + '">‹ ' + (year - 1) + '</a><strong>' + year + '</strong>' + (year < Number(L.todayISO().slice(0, 4)) ? '<a class="btn btn-ghost" href="' + href(year + 1, metric) + '">' + (year + 1) + ' ›</a>' : '') + '</div></header>';
    html += '<section class="kpi-grid">' +
      '<div class="kpi"><span class="kpi-label">Income ' + year + '</span><span class="kpi-value">' + esc(money(totIncome)) + '</span><span class="kpi-sub">paid and insurance</span></div>' +
      (current ? '<div class="kpi"><span class="kpi-label">This month</span><span class="kpi-value">' + esc(money(monthIncome)) + '</span><span class="kpi-sub">' + esc(MONTHS[thisMonth - 1]) + ' so far</span></div>' : '') +
      '<div class="kpi' + (totDue ? ' alert' : '') + '"><span class="kpi-label">Still due</span><span class="kpi-value">' + esc(money(totDue)) + '</span><span class="kpi-sub">to collect</span></div>' +
      '<div class="kpi"><span class="kpi-label">New patients</span><span class="kpi-value">' + totNew + '</span><span class="kpi-sub">in ' + year + '</span></div>' +
      '<div class="kpi"><span class="kpi-label">Sessions held</span><span class="kpi-value">' + totSessions + '</span><span class="kpi-sub">attended</span></div></section>';
    if (multiBranch()) html += branchReport();
    // Which department brings in most
    const maxInc = Math.max.apply(null, rep.map(function (r) { return r.total.income; }).concat([1]));
    html += '<section class="card"><h2>Income by department, ' + year + '</h2><ul class="bars">' + rep.map(function (r) {
      return '<li><span class="bars-label">' + esc(r.dept.name) + '</span><span class="bar"><span style="width:' + Math.round(r.total.income / maxInc * 100) + '%"></span></span><span class="bars-value">' + esc(money(r.total.income)) + '</span></li>';
    }).join('') + '</ul></section>';
    // Where patients first came, by the year they were registered (the letters of their case code).
    const firsts = {};
    S.state.patients.forEach(function (p) {
      if (p.status === 'requested' || String(p.registeredAt || p.referredAt || '').slice(0, 4) !== String(year)) return;
      const f = L.firstDeptOf(S.state, p); if (f) firsts[f] = (firsts[f] || 0) + 1;
    });
    const maxF = Math.max.apply(null, Object.keys(firsts).map(function (k) { return firsts[k]; }).concat([1]));
    html += '<section class="card"><h2>Where new patients came first, ' + year + '</h2><ul class="bars">' +
      S.departments().filter(function (d) { return firsts[d.id]; }).sort(function (a, b) { return firsts[b.id] - firsts[a.id]; }).map(function (d) {
        return '<li><span class="bars-label"><a href="#/patients?first=' + d.id + '">' + esc(d.name) + '</a></span><span class="bar"><span style="width:' + Math.round(firsts[d.id] / maxF * 100) + '%"></span></span><span class="bars-value">' + firsts[d.id] + '</span></li>';
      }).join('') + '</ul></section>';
    html += payReportCard();
    // Register status: each department's monthly register
    html += '<section class="card"><h2>Department monthly registers, ' + year + '</h2><div class="table-wrap"><table class="tbl reg-grid"><thead><tr><th>Department</th>' + MONTHS.map(function (m) { return '<th>' + m + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rep.map(function (r) {
        return '<tr><td>' + esc(r.dept.name) + '</td>' + MONTHS.map(function (m, i) {
          const start = year + '-' + String(i + 1).padStart(2, '0') + '-01';
          if (current && i + 1 > thisMonth) return '<td></td>';
          const reg = findRegister('dept', r.dept.id, 'month', start);
          const mark = !reg ? (current && i + 1 === thisMonth ? '<span class="muted">·</span>' : '<span class="reg-dot missing" title="Not submitted">–</span>')
            : '<a class="reg-dot ' + reg.status + '" href="#/register/' + reg.id + '" title="' + esc(reg.status === 'approved' ? 'Acknowledged' : REG_STATUS[reg.status]) + '">' + (reg.status === 'approved' ? '✓' : reg.status === 'submitted' ? '●' : reg.status === 'returned' ? '↩' : '○') + '</a>';
          return '<td>' + mark + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div><p class="small muted">● waiting for you · ✓ acknowledged · ↩ sent back · – not submitted</p></section>';
    // Month by month table
    html += '<section class="card"><div class="card-head"><h2>Month by month</h2><nav class="seg">' + [['income', 'Income'], ['newPatients', 'New patients'], ['patientsSeen', 'Patients seen'], ['attended', 'Sessions']].map(function (m) {
      return '<a class="seg-btn' + (m[0] === metric ? ' active' : '') + '" href="' + href(year, m[0]) + '">' + m[1] + '</a>';
    }).join('') + '</nav></div><div class="table-wrap"><table class="tbl month-tbl"><thead><tr><th>Department</th>' + MONTHS.map(function (m) { return '<th>' + m + '</th>'; }).join('') + '<th>Year</th></tr></thead><tbody>' +
      rep.map(function (r) {
        const yearVal = metric === 'patientsSeen' ? '' : r.total[metric];
        return '<tr><td>' + esc(r.dept.name) + '</td>' + r.months.map(function (m) { return '<td>' + (m[metric] ? esc(fmt(m[metric])) : '<span class="muted">–</span>') + '</td>'; }).join('') + '<td><strong>' + (yearVal === '' ? '' : esc(fmt(yearVal))) + '</strong></td></tr>';
      }).join('') +
      '<tr class="total"><td>All departments</td>' + MONTHS.map(function (m, i) { const v = rep.reduce(function (t, r) { return t + r.months[i][metric]; }, 0); return '<td>' + (v ? esc(fmt(v)) : '<span class="muted">–</span>') + '</td>'; }).join('') +
      '<td><strong>' + (metric === 'patientsSeen' ? '' : esc(fmt(rep.reduce(function (t, r) { return t + r.total[metric]; }, 0)))) + '</strong></td></tr></tbody></table></div></section>';
    return html;
  }

  /* ---------- sign-in times (kept on this device), choices, and the time clock ---------- */

  const SIGNINS_KEY = 'tjs-signins';
  const SIGNED_AT_KEY = 'tjs-signed-in-at';
  function signIns(uid) { try { return (JSON.parse(localStorage.getItem(SIGNINS_KEY) || '{}')[uid] || []); } catch (e) { return []; } }
  function noteSignIn(uid) {
    const now = new Date().toISOString();
    try {
      const all = JSON.parse(localStorage.getItem(SIGNINS_KEY) || '{}');
      all[uid] = [now].concat(all[uid] || []).slice(0, 10);
      localStorage.setItem(SIGNINS_KEY, JSON.stringify(all));
      sessionStorage.setItem(SIGNED_AT_KEY, now);
    } catch (e) { /* storage blocked */ }
  }
  function signedInAt(uid) { let s = ''; try { s = sessionStorage.getItem(SIGNED_AT_KEY) || ''; } catch (e) { /* storage blocked */ } return s || signIns(uid)[0] || ''; }
  function stampLabel(iso) {
    if (!iso) return '—';
    const d = new Date(iso), day = iso.slice(0, 10) === L.todayISO() ? 'Today' : iso.slice(0, 10) === L.addDays(L.todayISO(), -1) ? 'Yesterday' : L.formatDate(L.localISO ? L.localISO(d) : iso.slice(0, 10), { day: 'numeric', month: 'short' });
    return day + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  function nowHM() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

  /* A small question with several answers (buttons: [value, label, primary?]). Resolves with the value, or '' if closed. */
  function choose(message, buttons, detail) {
    const dlg = document.getElementById('confirm');
    dlg.innerHTML = '<form method="dialog" class="confirm-form"><p>' + esc(message) + '</p>' + (detail ? '<p class="small muted">' + esc(detail) + '</p>' : '') + '<div class="actions wrap">' +
      buttons.map(function (b) { return '<button class="btn' + (b[2] ? ' btn-primary' : '') + '" value="' + esc(b[0]) + '">' + esc(b[1]) + '</button>'; }).join(' ') + '</div></form>';
    return new Promise(function (resolve) {
      dlg.addEventListener('close', function done() { dlg.removeEventListener('close', done); resolve(dlg.returnValue || ''); });
      dlg.returnValue = '';
      dlg.showModal();
      const p = dlg.querySelector('.btn-primary');
      if (p) p.focus();
    });
  }

  function clockOf(uid, date) { return S.state.timeclock.find(function (r) { return r.userId === uid && r.date === date; }) || null; }
  function myClock() { return clockOf(me().id, L.todayISO()); }
  function clockState(uid) { return L.clockStatus(clockOf(uid || me().id, L.todayISO())); }
  function missingTimeOuts(uid) {
    return S.state.timeclock.filter(function (r) { return r.userId === uid && L.clockStatus(r) === 'missing'; }).sort(function (a, b) { return b.date.localeCompare(a.date); });
  }
  const CLOCK_TEXT = { none: 'Not timed in', in: 'In', break: 'On a break', done: 'Timed out', missing: 'No time out' };
  function clockLine(rec) {
    const st = L.clockStatus(rec);
    if (st === 'none') return 'Not timed in today';
    if (st === 'in') return 'In since ' + L.formatTime(rec.in);
    if (st === 'break') return 'On a break since ' + L.formatTime(rec.breaks[rec.breaks.length - 1].from);
    return L.formatTime(rec.in) + ' – ' + L.formatTime(rec.out) + (L.workedMinutes(rec) != null ? ' · ' + L.hoursLabel(L.workedMinutes(rec)) : '');
  }
  function onLeaveToday(uid) {
    const t = L.todayISO();
    return S.state.leave.some(function (l) { return l.userId === uid && l.status === 'approved' && l.from <= t && l.to >= t; });
  }
  function tellClockReviewers(subject, body) {
    const to = L.leaveApprovers(S.state, me()).filter(function (x) { return x !== me().id; });
    if (to.length) S.send(to, { kind: 'attendance', subject: subject, body: body, link: '#/attendance' });
  }
  function clockIn() {
    const u = me(), t = L.todayISO();
    const rec = myClock() || { id: L.uid('clk'), userId: u.id, deptId: u.deptId || '', date: t, in: '', out: '', breaks: [], edits: [] };
    if (rec.in) { toast('You timed in at ' + L.formatTime(rec.in) + '.'); return; }
    rec.in = nowHM();
    S.upsert('timeclock', rec);
    S.audit('Timed in', null, rec.in);
    if (onLeaveToday(u.id)) tellClockReviewers('Timed in on a day of leave – ' + u.name, u.name + ' timed in at ' + rec.in + ' on ' + t + ', a day of approved leave.');
    toast('Timed in at ' + L.formatTime(rec.in));
  }
  function clockOut() {
    const rec = myClock();
    if (!rec || !rec.in) { toast('You have not timed in today.'); return; }
    const b = rec.breaks[rec.breaks.length - 1];
    if (b && !b.to) b.to = nowHM();
    rec.out = nowHM();
    S.upsert('timeclock', rec);
    S.audit('Timed out', null, rec.out);
    toast('Timed out at ' + L.formatTime(rec.out) + ' · ' + L.hoursLabel(L.workedMinutes(rec)));
  }
  function clockBreak() {
    const rec = myClock();
    if (!rec || !rec.in || rec.out) return;
    const b = rec.breaks[rec.breaks.length - 1];
    if (b && !b.to) { b.to = nowHM(); toast('Back from your break'); } else { rec.breaks.push({ from: nowHM(), to: '' }); toast('On a break'); }
    S.upsert('timeclock', rec);
  }
  /* Correct a time (or add a forgotten one). Kept with who, when and why; the person's supervisor is told. */
  function clockFixForm(date, field) {
    const u = me(), rec = clockOf(u.id, date);
    openModal('Correct my time – ' + L.formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' }),
      '<div class="grid-2"><label>Date<input type="date" name="date" value="' + esc(date) + '" max="' + L.todayISO() + '" required></label>' +
      '<label>Which time<select name="field">' + opt('in', 'Time in', field === 'in') + opt('out', 'Time out', field !== 'in') + '</select></label></div>' +
      '<label>Correct time<input type="time" name="value" required value="' + esc(rec && rec[field || 'out'] || '') + '"></label>' +
      '<label>Why<input name="reason" required placeholder="e.g. Forgot to time out; left at 5:30"></label>' +
      '<p class="small muted">The first time and every change stay in the record. ' + (L.leaveApprovers(S.state, u).length ? 'Your supervisor is told.' : '') + '</p>',
      function (fd) {
        const d = fd.get('date');
        const r = clockOf(u.id, d) || { id: L.uid('clk'), userId: u.id, deptId: u.deptId || '', date: d, in: '', out: '', breaks: [], edits: [] };
        const err = L.correctClock(r, fd.get('field'), fd.get('value'), fd.get('reason'), u.id);
        if (err) { toast(err); return false; }
        S.upsert('timeclock', r);
        S.audit('Corrected time ' + fd.get('field'), null, d + ' ' + fd.get('value') + ': ' + fd.get('reason'));
        tellClockReviewers('Time corrected – ' + u.name, u.name + ' changed their time ' + fd.get('field') + ' on ' + d + ' to ' + fd.get('value') + '. Reason: ' + fd.get('reason'));
        toast('Time corrected');
      });
  }
  function clockCard() {
    const rec = myClock(), st = L.clockStatus(rec), miss = missingTimeOuts(me().id);
    return '<section class="card clock-card" data-state="' + st + '"><div class="card-head"><h2>Time in / time out</h2><span class="clock-dot" data-state="' + st + '" aria-hidden="true"></span></div>' +
      '<p class="clock-line">' + esc(clockLine(rec)) + '</p>' +
      (onLeaveToday(me().id) ? '<p class="small muted">You are on approved leave today.</p>' : '') +
      '<div class="actions wrap">' +
      (st === 'none' ? '<button class="btn btn-primary" data-action="clock-in">Time in</button>' : '') +
      (st === 'in' ? '<button class="btn btn-primary" data-action="clock-out">Time out</button><button class="btn" data-action="clock-break">Break</button>' : '') +
      (st === 'break' ? '<button class="btn btn-primary" data-action="clock-break">Back from break</button><button class="btn" data-action="clock-out">Time out</button>' : '') +
      '<button class="btn btn-ghost btn-sm" data-action="clock-fix" data-date="' + L.todayISO() + '" data-field="' + (st === 'none' ? 'in' : 'out') + '">Correct a time</button></div>' +
      (miss.length ? '<p class="small clock-miss">No time out on ' + miss.slice(0, 3).map(function (r) { return '<button class="link" data-action="clock-fix" data-date="' + r.date + '" data-field="out">' + esc(L.formatDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' })) + '</button>'; }).join(', ') + '. Add it with a reason.</p>' : '') +
      '<p class="small"><a href="#/attendance">My hours this month ›</a></p></section>';
  }
  function promptClockIn() {
    if (!clockOn() || (myClock() && myClock().in)) return Promise.resolve();
    return choose('Time in now? ' + L.formatTime(nowHM()), [['no', 'Not now'], ['yes', 'Time in', true]], 'Signing in does not time you in, because you may be signing in from home or a second device.').then(function (v) { if (v === 'yes') { clockIn(); render(); } });
  }

  /* ---------- the name panel, top right ---------- */
  function meMenu() {
    const u = me(), st = clockState(u.id), rec = myClock();
    const prev = signIns(u.id).filter(function (x) { return x !== signedInAt(u.id); })[0] || '';
    const row = function (k, v) { return '<div class="me-row"><span class="muted">' + esc(k) + '</span><span>' + v + '</span></div>'; };
    return '<details class="me-menu"><summary>' + (clockOn() ? '<span class="clock-dot" data-state="' + st + '" title="' + esc(CLOCK_TEXT[st]) + '"></span>' : '') + '<strong>' + esc(u.name) + '</strong><span class="muted rb-title"> · ' + esc(title(u)) + '</span></summary>' +
      '<div class="me-panel" role="group" aria-label="Your account"><p class="me-name"><strong>' + esc(u.name) + '</strong><br><span class="muted small">' + esc(title(u)) + (u.deptId ? ' · ' + esc(deptName(u.deptId)) : '') + '</span></p>' +
      row('Email', esc(u.email || '—')) + row('Signed in', esc(stampLabel(signedInAt(u.id)))) + row('Sign-in before this', esc(prev ? stampLabel(prev) : '—')) +
      (clockOn() ? row('Today', '<span class="clock-dot" data-state="' + st + '"></span> ' + esc(clockLine(rec))) : '') +
      (multiBranch() ? row('Branch', esc(L.userBranchIds(u).map(branchName).join(' + ') || 'All branches')) : '') +
      '<p class="small muted">Sign-in times are kept on this device.</p><div class="actions wrap">' +
      (!clockOn() ? '' : st === 'none' ? '<button class="btn btn-sm btn-primary" data-action="clock-in">Time in</button>' : st === 'in' || st === 'break' ? '<button class="btn btn-sm btn-primary" data-action="clock-out">Time out</button>' : '') +
      '<a class="btn btn-sm btn-ghost" href="#/privacy">' + (L.seesSecurity(u) ? 'Settings' : L.isDeptHead(u) ? 'Settings' : 'My account') + '</a>' +
      (S.hasPassphrase() ? '<button class="btn btn-sm btn-ghost" data-action="lock-now">Lock</button>' : '') +
      '<button class="btn btn-sm" data-action="sign-out">Sign out</button></div></div></details>';
  }

  /* ---------- Home: greeting, things to do today, today's sessions, time clock and a short calendar ---------- */
  function mineAppt(a) {
    const u = me();
    return !a.busy && (Sync.clinicianOf(a, maps().patients) === u.id || a.coverBy === u.id || (a.observers || []).some(function (o) { return o.userId === u.id && o.status === 'accepted'; }));
  }
  function myApptsOn(date) {
    return visibleAppts(S.appointmentsOn(date)).filter(function (a) { return a.status !== 'cancelled' && mineAppt(a); }).sort(function (a, b) { return a.time.localeCompare(b.time); });
  }
  function homeHref(date) { return me().role === 'admin' ? '#/appointments?date=' + date : '#/schedule?date=' + date; }
  function lastVisitDate(pid) {
    return S.appointmentsFor(pid).filter(function (a) { return a.status === 'attended' && a.date < L.todayISO(); }).map(function (a) { return a.date; }).sort().pop() || '';
  }
  function newDiary(pid) {
    const since = lastVisitDate(pid);
    return S.state.diary.filter(function (d) { return d.patientId === pid && (!since || d.date > since); });
  }
  function homeTodo(u, todays) {
    const items = [], t = L.todayISO();
    if (todays.length) items.push({ label: units(todays.length) + ' today' + (todays[0] ? ' · next ' + L.formatTime(todays[0].time) + ' ' + pseud(S.patient(todays[0].patientId)) : ''), href: homeHref(t) });
    const recent = visibleAppts(S.state.appointments).filter(function (a) { return mineAppt(a) && a.date <= t && a.date >= L.addDays(t, -7) && a.status === 'attended' && !S.logForAppointment(a.id); });
    if (recent.length) items.push({ label: recent.length + ' session note' + (recent.length === 1 ? '' : 's') + ' to write', href: '#/session/' + recent[0].id + '?tab=log', alert: true });
    const seen = {};
    todays.forEach(function (a) {
      if (seen[a.patientId]) return; seen[a.patientId] = true;
      const p = S.patient(a.patientId);
      if (!p) return;
      const hist = intakesFor(p.id).filter(function (x) { return x.answers && Object.keys(x.answers).length; });
      if (hist.length && !S.state.logs.some(function (l) { return l.patientId === p.id; })) items.push({ label: 'Read the pre-visit history before ' + L.formatTime(a.time) + ' (' + pseud(p) + ')', href: '#/patients/' + p.id + '?tab=previsit' });
      const nd = newDiary(p.id);
      if (nd.length) items.push({ label: nd.length + ' new diary entr' + (nd.length === 1 ? 'y' : 'ies') + ' from ' + pseud(p) + ' since the last visit', href: '#/patients/' + p.id + '?tab=diary', alert: nd.some(function (d) { return (d.flags || []).length; }) });
    });
    if (u.role === 'admin' || isDirector()) {
      const reqs = S.state.intakes.filter(function (x) { return x.status === 'new'; });
      if (reqs.length) items.push({ label: reqs.length + ' online request' + (reqs.length === 1 ? '' : 's') + ' to call back', href: '#/requests', alert: reqs.some(function (x) { return (x.flags || []).length; }) });
    }
    quickLinks(u).forEach(function (l) { if (l.n > 0) items.push({ label: l.label + ' (' + l.n + ')', href: l.href, alert: l.alert }); });
    const unread = S.unread(u.id);
    if (unread) items.push({ label: unread + ' unread message' + (unread === 1 ? '' : 's'), href: '#/inbox' });
    missingTimeOuts(u.id).slice(0, 1).forEach(function (r) { items.push({ label: 'Add your time out for ' + L.formatDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' }), action: 'clock-fix', date: r.date, alert: true }); });
    return items;
  }
  function miniCalendar(month) {
    const u = me(), t = L.todayISO();
    const ym = /^\d{4}-\d{2}$/.test(month || '') ? month : t.slice(0, 7);
    const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7)) - 1;
    const prev = mo === 0 ? (y - 1) + '-12' : y + '-' + String(mo).padStart(2, '0');
    const next = mo === 11 ? (y + 1) + '-01' : y + '-' + String(mo + 2).padStart(2, '0');
    const busy = {}, away = {};
    visibleAppts(S.state.appointments).forEach(function (a) { if (a.date.slice(0, 7) === ym && a.status !== 'cancelled' && (u.role === 'admin' || isDirector() ? true : mineAppt(a))) busy[a.date] = (busy[a.date] || 0) + 1; });
    S.state.events.forEach(function (e) { if (e.date && e.date.slice(0, 7) === ym && Sync.isAttendee(e, u.id)) busy[e.date] = (busy[e.date] || 0) + 1; });
    S.state.leave.forEach(function (l) { if (l.userId === u.id && l.status !== 'declined') for (let d = l.from; d <= l.to; d = L.addDays(d, 1)) away[d] = l.status; });
    const label = new Date(Date.UTC(y, mo, 1)).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return '<section class="card mini-cal"><div class="card-head"><a class="btn btn-sm btn-ghost" href="#/home?month=' + prev + '" aria-label="Previous month">‹</a><h2>' + esc(label) + '</h2><a class="btn btn-sm btn-ghost" href="#/home?month=' + next + '" aria-label="Next month">›</a></div>' +
      '<table class="mc"><thead><tr>' + ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(function (d) { return '<th scope="col">' + d + '</th>'; }).join('') + '</tr></thead><tbody>' +
      L.monthGrid(y, mo).map(function (w) {
        return '<tr>' + w.map(function (d) {
          if (!d) return '<td></td>';
          const cls = [d === t ? 'today' : '', away[d] ? 'away' : '', busy[d] ? 'busy' : ''].filter(Boolean).join(' ');
          return '<td class="' + cls + '"><a href="' + homeHref(d) + '" aria-label="' + esc(L.formatDate(d) + (busy[d] ? ', ' + busy[d] + ' booked' : '') + (away[d] ? ', leave' : '')) + '">' + Number(d.slice(8)) + '</a></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table><p class="mc-key small muted"><span class="mc-dot"></span> ' + (u.role === 'admin' || isDirector() ? 'sessions booked' : 'your ' + unitWord() + 's or meetings') + ' <span class="mc-away"></span> leave</p></section>';
  }
  function teamTodayCard() {
    const u = me();
    if (!clockOn()) return '';
    const everyone = isDirector() || u.role === 'hr';
    const people = S.state.users.filter(function (x) { return x.id !== u.id && (everyone ? true : x.deptId === u.deptId && L.handlesLeaveOf(S.state, u, x.id)); });
    if (!people.length || !(everyone || L.isDeptHead(u))) return '';
    const counts = { in: 0, break: 0, done: 0, none: 0, leave: 0 };
    people.forEach(function (x) { if (onLeaveToday(x.id)) counts.leave++; else counts[L.clockStatus(clockOf(x.id, L.todayISO())) === 'missing' ? 'none' : L.clockStatus(clockOf(x.id, L.todayISO()))]++; });
    return '<section class="card"><div class="card-head"><h2>' + (everyone ? 'Everyone today' : 'Your team today') + '</h2><a class="btn btn-sm btn-ghost" href="#/attendance?view=team">Attendance</a></div>' +
      '<p class="small"><span class="clock-dot" data-state="in"></span> ' + (counts.in + counts.break) + ' in · <span class="clock-dot" data-state="done"></span> ' + counts.done + ' gone home · <span class="clock-dot" data-state="none"></span> ' + counts.none + ' not timed in · ' + counts.leave + ' on leave</p></section>';
  }
  function viewHome(params) {
    const u = me(), t = L.todayISO(), now = new Date();
    const first = (u.name || '').replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, '').split(' ')[0];
    const todays = u.role === 'admin' || u.role === 'manager' || (isDirector() && !L.practises(u)) ? [] : myApptsOn(t);
    const todo = homeTodo(u, todays);
    const all = visibleAppts(S.appointmentsOn(t)).filter(function (a) { return a.status !== 'cancelled' && !a.busy; });
    let html = '<header class="page-head home-head"><div><h1>' + esc(L.greeting(now.getHours())) + ', ' + esc(first) + '</h1><p class="muted">' + esc(L.formatDate(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '</p></div></header>';
    html += '<div class="home-grid"><div class="stack">' +
      '<section class="card"><h2>Things to do today</h2>' + (todo.length ? '<ul class="todo">' + todo.map(function (x) {
        const inner = '<span class="todo-box" aria-hidden="true"></span><span>' + esc(x.label) + '</span>';
        return '<li' + (x.alert ? ' class="alert"' : '') + '>' + (x.action ? '<button class="link todo-link" data-action="' + x.action + '" data-date="' + esc(x.date || '') + '" data-field="out">' + inner + '</button>' : '<a class="todo-link" href="' + x.href + '">' + inner + '</a>') + '</li>';
      }).join('') + '</ul>' : '<p class="muted small">Nothing waiting for you. Enjoy the day.</p>') + '</section>';
    html += approvalsCard() + structureCard();
    if (u.role === 'hr') html += hrHomeCard();
    else if (u.role === 'manager') {
      const people = S.state.users.filter(function (x) { return !x.pending; }).length;
      html += '<section class="card"><div class="card-head"><h2>The clinic</h2><a class="btn btn-sm btn-ghost" href="#/people">People \u203a</a></div><p>' + people + ' staff · ' + S.departments().length + ' departments' +
        (S.branches().length > 1 ? ' · ' + S.branches().length + ' branches' : '') + '</p><p class="small muted">You run the clinic around the patients: accounts, departments, settings, finance, security and privacy. Patients\u2019 records stay with the clinical staff.</p></section>';
    } else if (u.role === 'admin' || isDirector()) {
      html += '<section class="card"><div class="card-head"><h2>Today in the clinic</h2><a class="btn btn-sm btn-ghost" href="' + (u.role === 'admin' ? '#/intake' : '#/overview') + '">' + (u.role === 'admin' ? 'Front desk' : 'Overview') + ' ›</a></div>' +
        '<p>' + all.length + ' session' + (all.length === 1 ? '' : 's') + ' booked · ' + all.filter(function (a) { return a.checkedInAt; }).length + ' checked in</p></section>';
    } else {
      html += '<section class="card"><div class="card-head"><h2>Today’s ' + unitWord() + 's</h2><a class="btn btn-sm btn-ghost" href="#/schedule">Timetable ›</a></div>' + (todays.length ? '<ul class="list">' + todays.map(function (a) {
        const p = S.patient(a.patientId);
        return '<li><a class="row" href="#/session/' + a.id + '"><div><strong>' + esc(L.formatTime(a.time)) + '</strong> ' + esc(pseud(p)) + '<div class="muted small">' + esc([deptName(apptDeptId(a)), a.room].filter(Boolean).join(' · ')) + '</div></div>' + statusBadge(a) + '</a></li>';
      }).join('') + '</ul>' : '<p class="muted small">No sessions booked for you today.</p>') + '</section>';
    }
    html += '</div><div class="stack">' + (clockOn() ? clockCard() : '') + teamTodayCard() + miniCalendar(params.month) + '</div></div>';
    return html;
  }

  /* ---------- attendance: my month, and my team's ---------- */
  function viewAttendance(params) {
    const u = me(), ym = /^\d{4}-\d{2}$/.test(params.month || '') ? params.month : L.todayISO().slice(0, 7);
    const everyone = isDirector() || u.role === 'hr';
    const team = params.view === 'team' && (everyone || L.isDeptHead(u));
    const people = team ? S.state.users.filter(function (x) { return x.id !== u.id && (everyone || (x.deptId === u.deptId && L.handlesLeaveOf(S.state, u, x.id))); }) : [u];
    const recs = function (uid) { return S.state.timeclock.filter(function (r) { return r.userId === uid && r.date.slice(0, 7) === ym; }).sort(function (a, b) { return a.date.localeCompare(b.date); }); };
    const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7)) - 1;
    const prev = mo === 0 ? (y - 1) + '-12' : y + '-' + String(mo).padStart(2, '0');
    const next = mo === 11 ? (y + 1) + '-01' : y + '-' + String(mo + 2).padStart(2, '0');
    const base = '#/attendance?' + (team ? 'view=team&' : '');
    let html = '<header class="page-head"><div><h1>' + (team ? 'Team attendance' : 'My hours') + '</h1><p class="muted">' + esc(new Date(Date.UTC(y, mo, 1)).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' })) + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="' + base + 'month=' + prev + '">‹ Previous</a><a class="btn btn-ghost" href="' + base + 'month=' + next + '">Next ›</a></div></header>';
    if (everyone || L.isDeptHead(u)) html += tabs('#/attendance', team ? 'team' : 'me', [['me', 'Mine'], ['team', everyone ? 'Everyone' : 'My team']]).replace(/#\/attendance\?tab=(\w+)/g, function (m, k) { return '#/attendance?view=' + k + '&month=' + ym; });
    if (team) {
      const today = L.todayISO();
      html += '<section class="card"><h2>Today</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Status</th><th>Time</th></tr></thead><tbody>' + people.map(function (x) {
        const r = clockOf(x.id, today), st = onLeaveToday(x.id) ? 'leave' : L.clockStatus(r);
        return '<tr><td>' + esc(x.name) + '<div class="muted small">' + esc(title(x)) + '</div></td><td><span class="clock-dot" data-state="' + st + '"></span> ' + esc(st === 'leave' ? 'On leave' : CLOCK_TEXT[st]) + '</td><td>' + esc(r ? clockLine(r) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
      html += '<section class="card"><h2>This month</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Days in</th><th>Hours</th><th>No time out</th><th>Corrected</th></tr></thead><tbody>' + people.map(function (x) {
        const list = recs(x.id), mins = list.reduce(function (n, r) { return n + (L.workedMinutes(r) || 0); }, 0);
        const miss = list.filter(function (r) { return L.clockStatus(r) === 'missing'; }).length, fixed = list.filter(function (r) { return (r.edits || []).length; }).length;
        return '<tr><td>' + esc(x.name) + '</td><td>' + list.filter(function (r) { return r.in; }).length + '</td><td>' + esc(L.hoursLabel(mins)) + '</td><td>' + (miss ? '<span class="badge badge-warn">' + miss + '</span>' : '0') + '</td><td>' + fixed + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="small muted">Corrections are shown with their reason on each person’s days below.</p></section>';
    }
    people.forEach(function (x) {
      const list = recs(x.id);
      if (team && !list.length) return;
      const mins = list.reduce(function (n, r) { return n + (L.workedMinutes(r) || 0); }, 0);
      html += '<section class="card"><div class="card-head"><h2>' + esc(team ? x.name : 'Days') + '</h2><span class="muted small">' + list.filter(function (r) { return r.in; }).length + ' days · ' + esc(L.hoursLabel(mins)) + '</span></div>' +
        (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Day</th><th>In</th><th>Out</th><th>Breaks</th><th>Hours</th><th>Changes</th>' + (team ? '' : '<th></th>') + '</tr></thead><tbody>' + list.map(function (r) {
          const st = L.clockStatus(r);
          return '<tr><td class="nowrap">' + esc(L.formatDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' })) + '</td><td>' + esc(r.in ? L.formatTime(r.in) : '—') + '</td><td>' + (r.out ? esc(L.formatTime(r.out)) : st === 'missing' ? '<span class="badge badge-warn">No time out</span>' : '—') + '</td>' +
            '<td>' + esc((r.breaks || []).filter(function (b) { return b.to; }).map(function (b) { return L.formatTime(b.from) + '–' + L.formatTime(b.to); }).join(', ') || '—') + '</td><td>' + esc(L.hoursLabel(L.workedMinutes(r)) || '—') + '</td>' +
            '<td class="small">' + ((r.edits || []).map(function (e) { return esc('Time ' + e.field + ' ' + (e.from ? L.formatTime(e.from) + ' → ' : '') + L.formatTime(e.to) + ' (' + e.reason + ', ' + stampLabel(e.at) + ')'); }).join('<br>') || '—') + '</td>' +
            (team ? '' : '<td><button class="btn btn-sm btn-ghost" data-action="clock-fix" data-date="' + r.date + '" data-field="' + (r.out || st !== 'missing' ? 'in' : 'out') + '">Correct</button></td>') + '</tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted small">No times recorded this month.</p>') + '</section>';
    });
    return html;
  }

  Object.assign(ACTIONS, {
    'clock-in': function () { clockIn(); render(); },
    'clock-out': function () { clockOut(); render(); },
    'clock-break': function () { clockBreak(); render(); },
    'clock-fix': function (el) { clockFixForm(el.dataset.date || L.todayISO(), el.dataset.field || 'out'); }
  });

  /* ---------- the patient summary: seen by every department caring for the patient ---------- */
  function intakesFor(pid) { return S.state.intakes.filter(function (x) { return x.patientId === pid; }).sort(function (a, b) { return String(b.receivedAt).localeCompare(String(a.receivedAt)); }); }
  function historyOf(pid) { const x = intakesFor(pid).find(function (i) { return i.answers && Object.keys(i.answers).length; }); return x || null; }
  function isChildPatient(p) { return p.ageGroup === 'Child' || (p.dob && L.age(p.dob) < 18); }
  function fmtDay(d) { return d ? L.formatDate(String(d).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
  function patientJourney(p) {
    const out = [];
    intakesFor(p.id).slice().reverse().forEach(function (x) { out.push({ date: String(x.receivedAt).slice(0, 10), text: 'Online request via ' + (L.INTAKE_SOURCES[x.source] || x.source || 'unknown') }); });
    S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined'; }).sort(function (a, b) { return String(a.openedAt).localeCompare(String(b.openedAt)); }).forEach(function (e) {
      const from = e.origin ? e.origin.label : L.EPISODE_SOURCE[e.source] || '';
      out.push({ date: String(e.openedAt || '').slice(0, 10), dept: e.deptId, text: deptName(e.deptId), sub: [from, e.reason].filter(Boolean).join(': '), status: e.status });
      if (e.status === 'discharged' && e.closedAt) out.push({ date: String(e.closedAt).slice(0, 10), text: 'Discharged from ' + deptName(e.deptId) });
    });
    return out.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  }
  function firstConcern(p) {
    const h = historyOf(p.id);
    if (h && h.answers.concern) return { text: h.answers.concern, from: 'pre-visit history' };
    const ep = S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined'; }).sort(function (a, b) { return String(a.openedAt).localeCompare(String(b.openedAt)); })[0];
    return ep && ep.reason ? { text: ep.reason, from: 'reason for the first visit' } : null;
  }
  function patientSummary(p) {
    if (me().role === 'admin') return '';
    const first = L.firstDeptOf(S.state, p), journey = patientJourney(p), concern = firstConcern(p);
    const firstEp = S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined'; }).sort(function (a, b) { return String(a.openedAt).localeCompare(String(b.openedAt)); })[0];
    const intake = intakesFor(p.id)[intakesFor(p.id).length - 1];
    const how = intake ? 'Online request via ' + (L.INTAKE_SOURCES[intake.source] || intake.source) : firstEp ? (firstEp.origin ? firstEp.origin.label : L.EPISODE_SOURCE[firstEp.source] || '') : '';
    const findings = [];
    careTeam(p).forEach(function (t) {
      const ev = S.state.evaluations.filter(function (x) { return x.patientId === p.id && x.deptId === t.dept.id && x.status === 'completed' && !(L.TEMPLATES[x.template] || {}).journey; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })[0];
      const s2 = ev && L.evaluationSummary(ev);
      if (s2) findings.push('<li><span class="chip">' + esc(t.dept.name) + '</span> ' + esc(s2) + '</li>');
    });
    const diary = S.state.diary.filter(function (d) { return d.patientId === p.id; }), nd = newDiary(p.id);
    const row = function (k, v) { return v ? '<div><dt>' + esc(k) + '</dt><dd>' + v + '</dd></div>' : ''; };
    return '<section class="card summary-card" aria-label="Patient summary"><div class="card-head"><h2>Summary</h2></div><dl class="summary-dl">' +
      row('First came', first ? '<strong>' + esc(deptName(first)) + '</strong>' + (p.registeredAt ? ', ' + esc(fmtDay(p.registeredAt)) : '') : '') +
      row('How they came', esc(how)) +
      row('Attends', attendsLine(p)) +
      row('First concern', concern ? '“' + esc(concern.text) + '”' : '') +
      row('Diagnosis', esc(p.diagnosis || '')) +
      row('Alerts', p.alerts ? '<span class="badge badge-warn">' + esc(p.alerts) + '</span>' : '') +
      row('Findings so far', findings.length ? '<ul class="plain small">' + findings.join('') + '</ul>' : '') +
      row('Diary', diary.length ? '<a href="#/patients/' + p.id + '?tab=diary">' + diary.length + ' entr' + (diary.length === 1 ? 'y' : 'ies') + (nd.length ? ', <strong>' + nd.length + ' new since the last visit</strong>' : '') + '</a>' + (diary.some(function (d) { return (d.flags || []).length; }) ? ' <span class="badge badge-bad">Warning sign noted</span>' : '') : '') +
      row('Pre-visit history', historyOf(p.id) ? '<a href="#/patients/' + p.id + '?tab=previsit">Answered by the family' + (historyOf(p.id).voice && historyOf(p.id).voice.length ? ', with ' + historyOf(p.id).voice.length + ' voice note' + (historyOf(p.id).voice.length === 1 ? '' : 's') : '') + '</a>' : '') +
      '</dl>' + (journey.length ? '<ol class="journey" aria-label="Journey">' + journey.map(function (j) {
        return '<li class="' + (j.status ? 'jy-' + j.status : 'jy-note') + '"><span class="jy-date">' + esc(L.formatDate(j.date, { day: 'numeric', month: 'short' })) + '</span><strong>' + esc(j.text) + '</strong>' + (j.sub ? '<span class="muted small">' + esc(j.sub) + '</span>' : '') + '</li>';
      }).join('') + '</ol>' : '') + '</section>';
  }

  /* Department pockets: a chip per department; open one to see its arrival, assessments, plan and progress. */
  function pocketChips(p, team, sel) {
    return '<nav class="pockets" aria-label="Departments">' + team.map(function (t) {
      const e = t.episode;
      return '<a class="pocket' + (sel === t.dept.id ? ' on' : '') + '" href="#/patients/' + p.id + '?tab=team&dept=' + t.dept.id + '"' + (sel === t.dept.id ? ' aria-current="true"' : '') + '><strong>' + esc(t.dept.name) + '</strong>' +
        (e ? ' <span class="small">' + esc(L.EPISODE_STATUS[e.status] || e.status) + '</span>' : '') + (t.dept.id === me().deptId ? ' <span class="pocket-mine" title="Your department">●</span>' : '') + '</a>';
    }).join('') + '<a class="pocket' + (sel === 'all' ? ' on' : '') + '" href="#/patients/' + p.id + '?tab=team&dept=all">All</a></nav>';
  }
  function pocketArrival(p, d, e) {
    if (!e) return '';
    const appts = S.state.appointments.filter(function (a) { return a.patientId === p.id && !a.busy && L.apptDept(S.state, a) === d.id; });
    const att = appts.filter(function (a) { return a.status === 'attended'; }).length;
    return '<div class="pocket-arrival small"><div><span class="muted">Arrived</span> ' + esc(fmtDay(e.openedAt)) + '</div><div><span class="muted">Came from</span> ' + esc(e.origin ? e.origin.label : L.EPISODE_SOURCE[e.source] || '—') + '</div>' +
      (e.reason ? '<div><span class="muted">Concern here</span> ' + esc(e.reason) + '</div>' : '') +
      '<div><span class="muted">' + (d.discipline === 'audiology' || d.discipline === 'medical' ? 'Visits' : 'Sessions') + '</span> ' + att + ' attended of ' + appts.filter(function (a) { return a.status !== 'cancelled'; }).length + ' booked</div></div>';
  }

  /* ---------- audiology: first visit, tests and the hearing aid journey ---------- */
  function audDeptFor(p) {
    const u = me();
    if ((S.dept(u.deptId) || {}).discipline === 'audiology') return S.dept(u.deptId);
    const e = S.episodesFor(p.id).find(function (x) { return (S.dept(x.deptId) || {}).discipline === 'audiology'; });
    return e ? S.dept(e.deptId) : null;
  }
  function canStartAud(p) {
    const d = audDeptFor(p), u = me();
    return !!d && u.deptId === d.id && u.role !== 'admin' && S.episodesFor(p.id).some(function (e) { return e.deptId === d.id && ['waiting', 'active'].indexOf(e.status) >= 0; });
  }
  function audiologyPanel(p) {
    const d = audDeptFor(p);
    if (!d) return '';
    const evs = S.evaluationsFor(p.id).filter(function (x) { return x.deptId === d.id; });
    const ep = S.episodesFor(p.id).filter(function (e) { return e.deptId === d.id; }).sort(function (a, b) { return String(a.openedAt).localeCompare(String(b.openedAt)); })[0];
    const hist = evs.filter(function (x) { return x.template === 'aud-history'; })[0];
    const hd = (hist && hist.data) || {};
    const j = L.haJourney(evs), can = canStartAud(p);
    const tests = evs.filter(function (x) { return /^aud-/.test(x.template) && x.template !== 'aud-history'; });
    const start = function (tpl, label, cls) { return can ? '<button class="btn btn-sm ' + (cls || '') + '" data-action="new-eval-tpl" data-patient="' + p.id + '" data-tpl="' + tpl + '">' + esc(label) + '</button>' : ''; };
    const row = function (k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + (v || '<span class="muted">—</span>') + '</dd></div>'; };
    let html = '<section class="card aud-panel"><div class="card-head"><div><p class="eyebrow">' + esc(d.name) + '</p><h2>First visit</h2></div>' + (hist ? '<a class="btn btn-sm btn-ghost" href="#/eval/' + hist.id + '">Open</a>' : start('aud-history', 'Record first visit', 'btn-primary')) + '</div>' +
      '<dl class="summary-dl">' + row('Referred by', esc([hd.referredBy, hd.referrer].filter(Boolean).join(' · ') || (ep && ep.origin ? ep.origin.label : ''))) +
      row('First date', esc(fmtDay(hd.firstVisit || (ep && ep.openedAt)))) + row('Chief complaint', esc(hd.complaint || (ep && ep.reason) || '')) + '</dl></section>';
    html += '<section class="card"><div class="card-head"><h2>Tests</h2><div class="actions wrap">' +
      [['aud-pta', 'PTA'], ['aud-tymp', 'Tympanometry'], ['aud-oae', 'OAE'], ['aud-abr', 'ABR'], ['aud-assr', 'ASSR'], ['aud-speech', 'Speech'], ['aud-paeds', 'Child tests'], ['aud-aided', 'Aided']].map(function (t) { return start(t[0], '+ ' + t[1]); }).join('') + '</div></div>' +
      (tests.length ? '<ul class="list">' + tests.map(function (x) {
        return '<li><a class="row" href="#/eval/' + x.id + '"><div><strong>' + esc(L.TEMPLATES[x.template].label) + '</strong><div class="muted small">' + esc(fmtDay(x.date)) + ' · ' + esc(userName(x.assessorId)) + (L.evaluationSummary(x) ? ' · ' + esc(L.evaluationSummary(x)) : '') + '</div></div>' + (x.status === 'draft' ? '<span class="badge">Draft</span>' : '<span class="badge badge-good">Completed</span>') + '</a></li>';
      }).join('') + '</ul>' : '<p class="muted small">No tests yet.</p>') + '</section>';
    html += '<section class="card ha-journey"><div class="card-head"><h2>Hearing aid journey</h2>' + (j.next ? start(j.next.template, 'Next: ' + j.next.label, 'btn-primary') : '') + '</div>' +
      '<ol class="stages">' + j.stages.map(function (s2, i) {
        const state = s2.done ? 'done' : i === j.current + 1 ? 'next' : 'todo';
        const inner = '<span class="st-mark" aria-hidden="true">' + (s2.done ? '✓' : s2.draft ? '…' : i + 1) + '</span><span class="st-label">' + esc(s2.label) + '</span>' +
          (s2.last ? '<span class="st-date">' + esc(L.formatDate(s2.last.date, { day: 'numeric', month: 'short' })) + (s2.count > 1 ? ' · ' + s2.count : '') + '</span>' : '');
        return '<li class="st-' + state + '">' + (s2.last ? '<a href="#/eval/' + s2.last.id + '">' + inner + '</a>' : can ? '<button class="link" data-action="new-eval-tpl" data-patient="' + p.id + '" data-tpl="' + s2.template + '">' + inner + '</button>' : '<span>' + inner + '</span>') + '</li>';
      }).join('') + '</ol>';
    const hand = j.stages[5].last;
    if (hand && hand.status === 'completed') {
      const hd2 = hand.data || {};
      html += '<p class="small"><strong>Handed over:</strong> ' + esc(L.handoverLine({ data: Object.assign({}, hd2, { handedOn: fmtDay(hd2.handedOn) }) })) + (hd2.idSeen ? ' · ' + esc(hd2.idSeen) : '') + (hd2.signature ? ' · signed' : '') +
        (hd2.warrantyTo ? ' · warranty to ' + esc(fmtDay(hd2.warrantyTo)) : '') + (hd2.payment ? ' · ' + esc(hd2.payment) : '') + '</p>';
    }
    html += '<div class="card-head"><h3 class="small-head">Repairs, remoulds and replacements</h3>' + start('ha-repair', '+ Add') + '</div>' +
      (j.repairs.length ? '<ul class="plain small">' + j.repairs.map(function (r) { const rd = r.data || {}; return '<li><a href="#/eval/' + r.id + '">' + esc([rd.what, rd.ear, rd.sentOn ? 'sent ' + fmtDay(rd.sentOn) : '', rd.backOn ? 'back ' + fmtDay(rd.backOn) : 'not back yet'].filter(Boolean).join(' · ')) + '</a></li>'; }).join('') + '</ul>' : '<p class="muted small">None.</p>') + '</section>';
    return html;
  }
  function startEval(pid, tpl, apptId) {
    const p = S.patient(pid), u = me();
    const d = (L.TEMPLATES[tpl] || {}).discipline === 'audiology' ? audDeptFor(p) : S.dept(u.deptId);
    if (!d || u.deptId !== d.id) { toast('Only ' + (d ? d.name : 'the department') + ' can add this.'); return; }
    const hist = historyOf(pid);
    const data = hist ? L.prefillFromHistory(tpl, hist.answers) : {};
    if (tpl === 'aud-history') {
      const ep = S.episodesFor(pid).find(function (e) { return e.deptId === d.id; });
      if (ep && !data.firstVisit) data.firstVisit = String(ep.openedAt || '').slice(0, 10);
      if (ep && !data.complaint && ep.reason) data.complaint = ep.reason;
      if (hist && !data.referredBy) data.referredBy = 'Online request';
    }
    const appt = apptId ? S.appointment(apptId) : null;
    const ev = S.upsert('evaluations', { id: L.uid('ev'), patientId: pid, deptId: d.id, template: tpl, date: appt ? appt.date : L.todayISO(), appointmentId: appt ? appt.id : undefined, assessorId: u.id, status: 'draft', data: data,
      prefilled: Object.keys(data).filter(function (k) { return hist && k in L.prefillFromHistory(tpl, hist.answers); }), prefilledFrom: hist ? hist.id : '', createdAt: new Date().toISOString() });
    S.audit('Started ' + L.TEMPLATES[tpl].label, pid);
    go('#/eval/' + ev.id);
  }
  Object.assign(ACTIONS, {
    'new-eval-tpl': function (el) { startEval(el.dataset.patient, el.dataset.tpl); },
    'visit-eval': function (el) { const a = S.appointment(el.dataset.appt); if (a) startEval(a.patientId, el.dataset.tpl, a.id); }
  });
  SUBMITS['visit-form'] = function (form) {
    const a = S.appointment(form.dataset.appt);
    if (!a || !canEditRec('appointments', a)) { toast('Read only.'); return; }
    const log = Object.assign(S.logForAppointment(a.id) || { appointmentId: a.id, patientId: a.patientId, entries: [] }, {
      date: a.date, notes: form.querySelector('[name=notes]').value.trim(), homework: form.querySelector('[name=advice]').value.trim() });
    S.upsert('logs', log);
    if (a.status === 'scheduled') a.status = 'attended';
    S.save(); toast('Visit note saved'); render();
  };

  /* Signature pads in forms: drawn on screen, kept as an image in the form. */
  function initSigPads() {
    document.querySelectorAll('canvas.sig-pad').forEach(function (c) {
      if (c.dataset.ready) return;
      c.dataset.ready = '1';
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.lineWidth = 2.5; g.lineCap = 'round'; g.strokeStyle = '#182426';
      let down = false;
      const pos = function (e) { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
      c.addEventListener('pointerdown', function (e) { down = true; c.setPointerCapture(e.pointerId); const p = pos(e); g.beginPath(); g.moveTo(p[0], p[1]); });
      c.addEventListener('pointermove', function (e) { if (!down) return; const p = pos(e); g.lineTo(p[0], p[1]); g.stroke(); c.dataset.signed = '1'; });
      c.addEventListener('pointerup', function () { down = false; });
    });
  }
  Object.assign(ACTIONS, { 'sig-clear': function (el) { const c = el.parentNode.querySelector('canvas.sig-pad'); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); delete c.dataset.signed; const h = el.parentNode.querySelector('input[type=hidden]'); if (h) h.value = ''; const im = el.parentNode.querySelector('img'); if (im) im.remove(); } });

  /* ---------- online requests: whichever channel they came through ---------- */
  function canSeeRequests() { return me().role === 'admin' || isDirector(); }
  function intake(id) { return S.state.intakes.find(function (x) { return x.id === id; }); }
  function requestRow(x) {
    const flags = x.flags || [];
    return '<tr><td><a href="#/request/' + x.id + '"><strong>' + esc(x.patientName || x.contactName || 'Unnamed') + '</strong></a>' + (x.age ? ' <span class="muted small">' + esc(x.age) + '</span>' : '') +
      (flags.length ? ' <span class="badge badge-bad">' + esc(flags[0]) + '</span>' : '') + '<div class="muted small">' + esc([x.contactName && x.contactName !== x.patientName ? x.contactName + (x.relation ? ' (' + x.relation + ')' : '') : '', x.phone].filter(Boolean).join(' · ')) + '</div></td>' +
      '<td><span class="chip">' + esc(L.INTAKE_SOURCES[x.source] || x.source || '—') + '</span></td><td class="small">' + esc(String((x.answers || {}).concern || '').slice(0, 120)) + '</td>' +
      '<td class="nowrap small">' + esc(stampLabel(x.receivedAt)) + '</td><td><span class="badge ' + (x.status === 'new' ? 'badge-warn' : x.status === 'registered' ? 'badge-good' : 'badge-muted') + '">' + esc(L.INTAKE_STATUS[x.status] || x.status) + '</span></td></tr>';
  }
  function requestsCard(limit) {
    const open = S.state.intakes.filter(function (x) { return x.status === 'new' || x.status === 'contacted'; }).sort(function (a, b) { return (b.flags || []).length - (a.flags || []).length || String(a.receivedAt).localeCompare(String(b.receivedAt)); });
    return '<section class="card requests-card"><div class="card-head"><h2>Online requests (' + open.length + ')</h2><div class="actions"><a class="btn btn-sm btn-ghost" href="#/requests">All</a>' + (me().role === 'admin' ? '<button class="btn btn-sm btn-primary" data-action="new-request">+ Add request</button>' : '') + '</div></div>' +
      (open.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Who</th><th>Came via</th><th>Concern</th><th>Received</th><th>Status</th></tr></thead><tbody>' + open.slice(0, limit || 50).map(requestRow).join('') + '</tbody></table></div>' : '<p class="muted small">No requests waiting.</p>') + '</section>';
  }
  function viewRequests(params) {
    if (!canSeeRequests()) return noAccess();
    const f = params.status || 'open';
    const list = S.state.intakes.filter(function (x) { return f === 'all' || (f === 'open' ? x.status === 'new' || x.status === 'contacted' : x.status === f); }).sort(function (a, b) { return String(b.receivedAt).localeCompare(String(a.receivedAt)); });
    const by = {};
    S.state.intakes.filter(function (x) { return String(x.receivedAt).slice(0, 7) === L.todayISO().slice(0, 7); }).forEach(function (x) { by[x.source] = (by[x.source] || 0) + 1; });
    return '<header class="page-head"><div><p class="eyebrow">Front desk</p><h1>Online requests</h1></div>' +
      (me().role === 'admin' ? '<button class="btn btn-primary" data-action="new-request">+ Add request</button>' : '') + '</header>' +
      '<p class="small">This month: ' + (Object.keys(by).length ? Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).map(function (k) { return '<span class="chip">' + esc(L.INTAKE_SOURCES[k] || k) + ' ' + by[k] + '</span>'; }).join(' ') : 'none yet') + '</p>' +
      tabs('#/requests', f, [['open', 'Open'], ['registered', 'Registered'], ['closed', 'Closed'], ['all', 'All']]).replace(/#\/requests\?tab=/g, '#/requests?status=') +
      '<section class="card">' + (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Who</th><th>Came via</th><th>Concern</th><th>Received</th><th>Status</th></tr></thead><tbody>' + list.map(requestRow).join('') + '</tbody></table></div>' : '<p class="muted small">None.</p>') + '</section>' +
      '<section class="card"><h2>Links for each channel</h2><p class="small muted">When the clinic is online, families fill in the form themselves from these links, and the channel is recorded automatically. Until then, add each request here as it comes in.</p><ul class="plain small">' +
      ['instagram', 'whatsapp', 'website', 'linkedin', 'poster'].map(function (k) { return '<li><span class="chip">' + esc(L.INTAKE_SOURCES[k]) + '</span> <code>…/register?from=' + k + '</code></li>'; }).join('') + '</ul></section>';
  }
  function requestForm(id) {
    const x = id ? intake(id) : {};
    openModal(id ? 'Edit request' : 'New request',
      '<div class="grid-2"><label>Came via<select name="source" required>' + Object.keys(L.INTAKE_SOURCES).map(function (k) { return opt(k, L.INTAKE_SOURCES[k], x.source === k); }).join('') + '</select></label>' +
      '<label>Received<input type="datetime-local" name="receivedAt" value="' + esc(String(x.receivedAt || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString()).slice(0, 16)) + '"></label></div>' +
      '<div class="grid-2"><label>Patient’s name<input name="patientName" required value="' + esc(x.patientName || '') + '"></label><label>Age<input name="age" placeholder="e.g. 4 years" value="' + esc(x.age || '') + '"></label></div>' +
      '<div class="grid-2"><label>Filled in by<input name="contactName" placeholder="Name" value="' + esc(x.contactName || '') + '"></label><label>Relationship<select name="relation">' + ['', 'The patient', 'Parent', 'Guardian', 'Spouse', 'Carer', 'Other'].map(function (r) { return opt(r, r || '—', x.relation === r); }).join('') + '</select></label></div>' +
      '<div class="grid-2"><label>Phone<input name="phone" type="tel" value="' + esc(x.phone || '') + '"></label><label>Email<input name="email" type="email" value="' + esc(x.email || '') + '"></label></div>' +
      '<div class="grid-2"><label>Language<input name="language" value="' + esc(x.language || '') + '"></label><label>Department they think they need<select name="deptWanted">' + opt('', 'Not sure') + S.departments().map(function (d) { return opt(d.id, d.name, x.deptWanted === d.id); }).join('') + '</select></label></div>' +
      '<label>Times that suit them<input name="times" value="' + esc(x.times || '') + '"></label>' +
      '<label>Main concern, in their words<textarea name="concern" rows="3">' + esc((x.answers || {}).concern || '') + '</textarea></label>' +
      '<label class="check"><input type="checkbox" name="consent"' + (x.consentAt || !id ? '' : '') + (x.consentAt ? ' checked' : '') + '> They agreed that the clinic keeps these details until the first visit</label>',
      function (fd) {
        const rec = Object.assign({ id: L.uid('req'), status: 'new', answers: {}, voice: [], flags: [], by: me().id }, x);
        ['source', 'patientName', 'age', 'contactName', 'relation', 'phone', 'email', 'language', 'deptWanted', 'times'].forEach(function (k) { rec[k] = String(fd.get(k) || '').trim(); });
        rec.receivedAt = fd.get('receivedAt') ? new Date(fd.get('receivedAt')).toISOString() : new Date().toISOString();
        rec.answers = Object.assign({}, rec.answers, { concern: String(fd.get('concern') || '').trim() });
        if (fd.get('consent') && !rec.consentAt) rec.consentAt = new Date().toISOString();
        rec.flags = L.redFlags(JSON.stringify(rec.answers));
        S.upsert('intakes', rec);
        S.audit(id ? 'Edited online request' : 'Added online request', null, L.INTAKE_SOURCES[rec.source]);
        if (rec.flags.length) urgentNotice(rec.flags, 'request');
        if (!id) { route = '#/request/' + rec.id; try { history.replaceState(null, '', route); } catch (e) { /* sandboxed */ } }
      });
  }
  function urgentNotice(flags, kind) {
    const phone = (S.state.settings.messaging || {}).clinicName || 'the clinic';
    choose('Warning sign: ' + flags.join(', '), [['ok', 'I will act on it now', true]],
      kind === 'request' ? 'Call the family back now. If it could be an emergency, tell them to go to the nearest emergency department or call 112.' :
        'Tell the clinician caring for the patient now. If it could be an emergency, the family should go to the nearest emergency department or call 112 (' + phone + ').');
  }
  function viewRequest(id) {
    const x = intake(id);
    if (!x) return '<div class="empty"><p>Request not found.</p><a href="#/requests">Back</a></div>';
    const p = x.patientId && S.patient(x.patientId);
    if (!canSeeRequests() && !(p && canSee(p))) return noAccess();
    const desk = me().role === 'admin';
    let html = '<a class="back" href="' + (p && !desk ? '#/patients/' + p.id + '?tab=previsit' : '#/requests') + '">‹ ' + (p && !desk ? esc(nm(p)) : 'Online requests') + '</a>' +
      '<header class="page-head"><div><p class="eyebrow">Online request · ' + esc(L.INTAKE_SOURCES[x.source] || x.source) + ' · ' + esc(stampLabel(x.receivedAt)) + '</p><h1>' + esc(x.patientName || 'Unnamed') + '</h1>' +
      '<p class="muted">' + esc([x.age, x.contactName ? 'from ' + x.contactName + (x.relation ? ' (' + x.relation + ')' : '') : '', x.phone, x.email, x.language].filter(Boolean).join(' · ')) + '</p>' +
      '<p class="small">' + '<span class="badge">' + esc(L.INTAKE_STATUS[x.status]) + '</span>' + (x.deptWanted ? ' Asked for <strong>' + esc(deptName(x.deptWanted)) + '</strong>' : '') + (x.times ? ' · suits ' + esc(x.times) : '') +
      (x.consentAt ? ' · agreed to keep details ' + esc(stampLabel(x.consentAt)) : ' · <span class="badge badge-warn">No agreement to keep details yet</span>') + '</p></div>' +
      '<div class="head-actions">' + (desk ? '<button class="btn btn-ghost" data-action="edit-request" data-id="' + x.id + '">Edit</button>' : '') +
      (desk && x.status === 'new' ? '<button class="btn" data-action="request-status" data-id="' + x.id + '" data-status="contacted">Called back</button>' : '') +
      (desk && !x.patientId && x.status !== 'closed' ? '<button class="btn btn-primary" data-action="register-request" data-id="' + x.id + '">Register as patient</button>' : '') +
      (desk && !x.patientId && x.status !== 'closed' ? '<button class="btn btn-ghost" data-action="link-request" data-id="' + x.id + '">Already registered…</button>' : '') +
      (desk && x.status !== 'closed' && x.status !== 'registered' ? '<button class="btn btn-ghost" data-action="request-status" data-id="' + x.id + '" data-status="closed">Close</button>' : '') + '</div></header>';
    if ((x.flags || []).length) html += '<div class="callout callout-bad"><strong>Warning sign: ' + esc(x.flags.join(', ')) + '</strong><span>Call the family back now. If it could be an emergency, they should go to the nearest emergency department or call 112.</span></div>';
    if (p) html += '<p class="small">Registered as <a href="#/patients/' + p.id + '">' + esc(nm(p)) + ' · ' + esc(p.caseCode) + '</a>.</p>';
    html += historyForm(x, false);
    return html;
  }
  Object.assign(ACTIONS, {
    'new-request': function () { requestForm(null); },
    'edit-request': function (el) { requestForm(el.dataset.id); },
    'request-status': function (el) {
      const x = intake(el.dataset.id);
      x.status = el.dataset.status; x[el.dataset.status + 'At'] = new Date().toISOString();
      S.upsert('intakes', x); S.audit('Online request: ' + L.INTAKE_STATUS[x.status]); render();
    },
    'register-request': function (el) {
      const x = intake(el.dataset.id);
      const kid = /\b([0-9]|1[0-7])\s*(y|yr|year|month|mo)/i.test(x.age || '') || x.relation === 'Parent';
      patientForm(null, { intake: true, prefill: { name: x.patientName, guardian: x.relation && x.relation !== 'The patient' ? x.contactName : '', contact: x.phone || x.email, ageGroup: kid ? 'Child' : 'Adult' },
        dept: x.deptWanted, reason: (x.answers || {}).concern, onSaved: function (p) { linkRequest(x, p.id); } });
    },
    'link-request': function (el) {
      const x = intake(el.dataset.id);
      openModal('Link to a registered patient', '<label>Patient<select name="pid" required>' + opt('', 'Choose…') + S.state.patients.filter(function (p) { return p.caseCode; }).sort(function (a, b) { return a.name.localeCompare(b.name); })
        .map(function (p) { return opt(p.id, p.name + ' · ' + p.caseCode); }).join('') + '</select></label>', function (fd) { linkRequest(x, fd.get('pid')); });
    }
  });
  function linkRequest(x, pid) {
    x.patientId = pid; x.status = 'registered'; x.registeredAt = new Date().toISOString();
    S.upsert('intakes', x);
    S.audit('Linked online request to patient', pid, L.INTAKE_SOURCES[x.source]);
    (x.voice || []).forEach(function (v) { S.fileTo(v.fileId, pid, 'Voice recording').catch(function () { /* file not on this device */ }); });
  }

  /* ---------- the pre-visit history: the questions that apply, each answerable by voice ---------- */
  function intakeIsChild(x) {
    const p = x.patientId && S.patient(x.patientId);
    if (p) return isChildPatient(p);
    return x.relation === 'Parent' || /\b([0-9]|1[0-7])\s*(y|yr|year|month|mo)/i.test(x.age || '') || /^\s*([0-9]|1[0-7])\s*$/.test(x.age || '');
  }
  function qInput(x, q, dis) {
    const v = (x.answers || {})[q.k], n = 'h:' + q.k, d = dis ? ' disabled' : '';
    if (q.type === 'textarea') return '<textarea name="' + n + '" rows="2"' + d + '>' + esc(v || '') + '</textarea>';
    if (q.type === 'select') return '<div class="choice-row" role="radiogroup">' + q.options.map(function (o) { return '<label class="choice"><input type="radio" name="' + n + '" value="' + esc(o) + '"' + (v === o ? ' checked' : '') + d + '><span>' + esc(o) + '</span></label>'; }).join('') + '</div>';
    if (q.type === 'multi') return '<div class="choice-row">' + q.options.map(function (o) { return '<label class="choice"><input type="checkbox" name="' + n + '" value="' + esc(o) + '"' + ((v || []).indexOf(o) >= 0 ? ' checked' : '') + d + '><span>' + esc(o) + '</span></label>'; }).join('') + '</div>';
    return '<input name="' + n + '" value="' + esc(v || '') + '"' + d + '>';
  }
  function voiceFor(x, k) { return (x.voice || []).filter(function (v) { return v.k === k; }); }
  function voiceBits(x, k, canEdit) {
    return voiceFor(x, k).map(function (v) {
      return '<div class="voice-note"><button type="button" class="btn btn-sm btn-ghost" data-action="file-view" data-id="' + esc(v.fileId) + '">▶ Play voice note</button> <span class="muted small">' + esc(stampLabel(v.at)) + (v.seconds ? ' · ' + v.seconds + ' s' : '') + '</span>' +
        (v.transcript ? '<p class="small transcript"><span class="badge badge-info">From voice note: check</span> ' + esc(v.transcript) + '</p>'
          : '<p class="small muted">Not transcribed yet. Automatic transcription needs the clinic’s speech service.' + (canEdit ? ' <button type="button" class="link" data-action="type-transcript" data-id="' + x.id + '" data-file="' + esc(v.fileId) + '">Type what was said</button>' : '') + '</p>') + '</div>';
    }).join('');
  }
  function micButton(x, k) { return '<button type="button" class="btn btn-sm mic-btn" data-action="record-voice" data-id="' + x.id + '" data-k="' + k + '" aria-pressed="false">🎤 Record</button>'; }
  function historyForm(x, kiosk) {
    const isChild = intakeIsChild(x), canEdit = kiosk || me().role === 'admin' || (!!x.patientId && me().role !== 'admin');
    const secs = L.historySections(x.answers, isChild);
    let html = '<form id="history-form" class="history-form' + (kiosk ? ' kiosk-form' : '') + '" data-id="' + x.id + '">';
    html += '<section class="card tell-us"><h2>' + (kiosk ? 'Rather talk than type?' : 'In their own words') + '</h2><p class="small">' + (kiosk ? 'Press record and tell us everything in your own words, in any language. You can still answer the questions below too.' : 'One recording instead of answering question by question.') + '</p>' +
      (canEdit ? micButton(x, 'all') : '') + voiceBits(x, 'all', canEdit && !kiosk) + '</section>';
    secs.forEach(function (sec) {
      html += '<section class="card hq-section"><h2>' + esc(sec.title) + '</h2>' + sec.questions.map(function (q) {
        return '<div class="hq"><div class="hq-q"><span>' + esc(q.q) + '</span>' + (canEdit ? micButton(x, q.k) : '') + '</div>' + qInput(x, q, !canEdit) + voiceBits(x, q.k, canEdit && !kiosk) + '</div>';
      }).join('') + '</section>';
    });
    if (kiosk) html += '<div class="actions end"><button class="btn btn-primary btn-lg" name="intent" value="finish">I have finished</button></div>';
    else if (canEdit) html += '<div class="actions end"><span class="muted small">Answers save as you type.</span></div>';
    return html + '</form>';
  }
  function readHistory(form, x) {
    const out = Object.assign({}, x.answers || {}), qs = L.historyQuestions();
    Object.keys(qs).forEach(function (k) {
      const q = qs[k], els = form.querySelectorAll('[name="h:' + k + '"]');
      if (!els.length) return;
      if (q.type === 'multi') out[k] = Array.prototype.filter.call(els, function (e) { return e.checked; }).map(function (e) { return e.value; });
      else if (q.type === 'select') { const c = Array.prototype.find.call(els, function (e) { return e.checked; }); out[k] = c ? c.value : ''; }
      else out[k] = els[0].value.trim();
    });
    return out;
  }
  let historySaveT = null;
  document.addEventListener('input', function (ev) { if (ev.target.closest && ev.target.closest('#history-form')) saveHistorySoon(ev.target.closest('#history-form'), false); });
  document.addEventListener('change', function (ev) { if (ev.target.closest && ev.target.closest('#history-form')) saveHistorySoon(ev.target.closest('#history-form'), ev.target.name === 'h:areas'); });
  function saveHistorySoon(form, redraw) {
    clearTimeout(historySaveT);
    const go2 = function () {
      const x = intake(form.dataset.id);
      if (!x) return;
      x.answers = readHistory(form, x);
      x.updatedAt = new Date().toISOString();
      const flags = L.redFlags(JSON.stringify(x.answers) + ' ' + (x.voice || []).map(function (v) { return v.transcript || ''; }).join(' '));
      const fresh = flags.filter(function (f) { return (x.flags || []).indexOf(f) < 0; });
      x.flags = flags;
      S.upsert('intakes', x);
      if (fresh.length) urgentNotice(fresh, document.body.classList.contains('kiosk') ? 'kiosk' : 'request');
      if (redraw) render();
    };
    if (redraw) go2(); else historySaveT = setTimeout(go2, 500);
  }
  Object.assign(ACTIONS, {
    'type-transcript': function (el) {
      const x = intake(el.dataset.id), v = (x.voice || []).find(function (y) { return y.fileId === el.dataset.file; });
      openModal('What was said', '<p class="small muted">Listen to the voice note and type what was said. It is marked as from a voice note until a clinician checks it.</p><label>Transcript<textarea name="t" rows="5">' + esc(v.transcript || '') + '</textarea></label>' +
        (v.k !== 'all' ? '<label class="check"><input type="checkbox" name="fill" checked> Also use it as the answer to this question if it is empty</label>' : ''), function (fd) {
        v.transcript = String(fd.get('t') || '').trim(); v.transcribedBy = me().id; v.transcribedAt = new Date().toISOString();
        const qs = L.historyQuestions();
        if (fd.get('fill') && qs[v.k] && ['text', 'textarea'].indexOf(qs[v.k].type) >= 0 && !L.answered(x.answers[v.k])) x.answers[v.k] = v.transcript;
        x.flags = L.redFlags(JSON.stringify(x.answers) + ' ' + x.voice.map(function (y) { return y.transcript || ''; }).join(' '));
        S.upsert('intakes', x);
      });
    }
  });

  /* Recording: the browser's own recorder; the recording is encrypted and filed like any other file. */
  let recorder = null;
  Object.assign(ACTIONS, {
    'record-voice': function (el) {
      if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
      if (!navigator.mediaDevices || !window.MediaRecorder) { toast('This browser cannot record. Add a voice note under Files instead.'); return; }
      const x = intake(el.dataset.id), k = el.dataset.k;
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        const chunks = [], started = Date.now();
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          document.querySelectorAll('.mic-btn.on').forEach(function (b) { b.classList.remove('on'); b.textContent = '🎤 Record'; b.setAttribute('aria-pressed', 'false'); });
          const type = (recorder.mimeType || (chunks[0] && chunks[0].type) || 'audio/webm').split(';')[0];
          const file = new File(chunks, 'voice-' + k + '-' + Date.now() + '.' + (type.indexOf('mp4') >= 0 ? 'm4a' : type.indexOf('ogg') >= 0 ? 'ogg' : 'webm'), { type: type });
          recorder = null;
          if (!file.size) { toast('Nothing was recorded.'); return; }
          const q = L.historyQuestions()[k];
          S.addFile(file, { patientId: x.patientId || null, category: 'Voice recording', source: 'upload', note: 'Pre-visit history: ' + (q ? q.label : 'in their own words') }).then(function (meta) {
            const cur = intake(x.id);
            cur.voice = (cur.voice || []).concat([{ fileId: meta.id, k: k, at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), transcript: '' }]);
            S.upsert('intakes', cur);
            toast('Voice note saved');
            render();
          }, function (e) { toast('Could not save the recording: ' + e.message); });
        };
        recorder.start();
        el.classList.add('on'); el.textContent = '■ Stop'; el.setAttribute('aria-pressed', 'true');
      }, function () { toast('The microphone was not allowed. Check the browser’s permission for this site.'); });
    }
  });

  /* The family fills it in on a tablet in the waiting room. Leaving needs the staff member's password. */
  function viewFamilyForm(id, params) {
    const x = intake(id);
    if (!x || (!canSeeRequests() && !(x.patientId && canSee(S.patient(x.patientId))))) return noAccess();
    if (params.done) return '<div class="kiosk-done card"><h1>Thank you</h1><p>Please hand the tablet back to the front desk.</p><form id="kiosk-exit" class="stack"><label>Staff password to continue<input type="password" name="pass" autocomplete="current-password" required></label><p class="form-error" id="kiosk-error" hidden></p><button class="btn btn-primary">Unlock</button></form></div>';
    return '<div class="kiosk-head"><p class="eyebrow">' + esc((S.state.settings.messaging || {}).clinicName || 'Clinic') + '</p><h1>Before your visit</h1><p>A few questions so your clinician can spend your visit on what matters. Skip anything you don’t know. Your answers save as you go.</p>' +
      '<p class="small muted">For ' + esc(x.patientName || 'the patient') + '. If something is urgent, tell the front desk now.</p></div>' + historyForm(x, true) +
      '<p class="small muted kiosk-staff"><button class="link" data-action="kiosk-staff" data-id="' + x.id + '">Staff</button></p>';
  }
  Object.assign(ACTIONS, {
    'kiosk-start': function (el) { go('#/family-form/' + el.dataset.id); },
    'kiosk-staff': function (el) { go('#/family-form/' + el.dataset.id + '?done=1'); }
  });
  SUBMITS['history-form'] = function (form, intent) {
    saveHistorySoon(form, true);
    if (intent === 'finish') go('#/family-form/' + form.dataset.id + '?done=1');
  };
  SUBMITS['kiosk-exit'] = function (form) {
    const u = me(), err = document.getElementById('kiosk-error');
    S.signIn(u.email || u.name, form.querySelector('[name=pass]').value).then(function () {
      const x = intake(parseHash().parts[1]);
      S.audit('Family finished the pre-visit questions on the tablet');
      go(x && x.patientId && me().role !== 'admin' ? '#/patients/' + x.patientId + '?tab=previsit' : '#/request/' + (x ? x.id : ''));
    }, function () { err.textContent = 'Password not recognised.'; err.hidden = false; });
  };

  /* The clinician's view: answers grouped, where each came from, gaps and questions to ask. */
  function previsitTab(p) {
    const list = intakesFor(p.id), can = me().role !== 'admin' && !isDirector() && me().role !== 'student';
    let html = '<div class="actions">' + (can ? '<button class="btn" data-action="new-history" data-patient="' + p.id + '">Fill in with the family</button>' : '') + '</div>';
    if (!list.length) return html + '<p class="muted">No pre-visit history yet. Online requests come in at the front desk; you can also go through the questions with the family here, or hand them a tablet.</p>';
    return html + list.map(function (x) {
      const isChild = isChildPatient(p), gaps = L.historyGaps(x.answers, isChild), sugg = L.historySuggestions(x.answers, isChild), qs = L.historyQuestions();
      const secs = L.historySections(x.answers, isChild);
      return '<article class="card previsit"><div class="card-head"><div><p class="eyebrow">' + esc(L.INTAKE_SOURCES[x.source] || x.source) + ' · ' + esc(stampLabel(x.receivedAt)) + '</p><h2>Pre-visit history</h2></div>' +
        '<div class="actions"><a class="btn btn-sm btn-ghost" href="#/request/' + x.id + '">Open answers</a>' + (can ? '<button class="btn btn-sm" data-action="kiosk-start" data-id="' + x.id + '">Hand to the family (tablet)</button>' : '') + '</div></div>' +
        ((x.flags || []).length ? '<div class="callout callout-bad"><strong>Warning sign: ' + esc(x.flags.join(', ')) + '</strong></div>' : '') +
        voiceBits(x, 'all', false) +
        secs.map(function (sec) {
          const rows = sec.questions.filter(function (q) { return L.answered(x.answers[q.k]) || voiceFor(x, q.k).length; });
          if (!rows.length) return '';
          return '<h3 class="small-head">' + esc(sec.title) + '</h3><dl class="summary-dl">' + rows.map(function (q) {
            const v = x.answers[q.k];
            return '<div><dt>' + esc(q.label) + '</dt><dd>' + esc(Array.isArray(v) ? v.join(', ') : v || '') + voiceBits(x, q.k, false) + '</dd></div>';
          }).join('') + '</dl>';
        }).join('') +
        '<div class="grid-2 previsit-help"><div><h3 class="small-head">Not answered yet</h3>' + (gaps.length ? '<ul class="plain small">' + gaps.map(function (g) { return '<li>' + esc(g.label) + ' <span class="muted">(' + esc(g.section) + ')</span></li>'; }).join('') + '</ul>' : '<p class="small muted">All key questions answered.</p>') + '</div>' +
        '<div><h3 class="small-head">Questions to ask</h3>' + (sugg.length ? '<ul class="plain small">' + sugg.map(function (s2) { return '<li>' + esc(s2) + '</li>'; }).join('') + '</ul>' : '<p class="small muted">Nothing suggested.</p>') + '</div></div>' +
        '<p class="small muted">Your first-visit form fills in from these answers; check each one with the family.</p></article>';
    }).join('');
  }
  Object.assign(ACTIONS, {
    'new-history': function (el) {
      const p = S.patient(el.dataset.patient);
      const x = S.upsert('intakes', { id: L.uid('req'), source: 'walk-in', status: 'registered', patientId: p.id, patientName: p.name, contactName: p.guardian || p.name, relation: p.guardian ? 'Parent' : 'The patient',
        receivedAt: new Date().toISOString(), answers: {}, voice: [], flags: [], by: me().id, consentAt: '' });
      S.audit('Started a pre-visit history with the family', p.id);
      go('#/request/' + x.id);
    }
  });

  /* ---------- symptom diary ---------- */
  function diaryTab(p, params) {
    const all = S.state.diary.filter(function (d) { return d.patientId === p.id; }).sort(function (a, b) { return (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')); });
    const kind = params.kind || '', list = all.filter(function (d) { return !kind || d.kind === kind; });
    const since = lastVisitDate(p.id), can = me().role !== 'admin' && !isDirector();
    const kinds = Object.keys(L.DIARY_KINDS).filter(function (k) { return all.some(function (d) { return d.kind === k; }); });
    let html = '<div class="actions wrap">' + (can ? '<button class="btn btn-primary" data-action="new-diary" data-patient="' + p.id + '">+ Add entry</button>' : '') +
      (kinds.length > 1 ? '<span class="seg-toggle">' + [['', 'All']].concat(kinds.map(function (k) { return [k, L.DIARY_KINDS[k].label]; })).map(function (k) { return '<a class="' + (kind === k[0] ? 'on' : '') + '" href="#/patients/' + p.id + '?tab=diary' + (k[0] ? '&kind=' + k[0] : '') + '">' + esc(k[1]) + '</a>'; }).join('') + '</span>' : '') + '</div>' +
      '<p class="small muted">What the family notices between visits, added as it happens. Until the family app is online, add what they tell you by phone, message or at a visit. The diary is not watched live: families are told to call the clinic for anything urgent.</p>';
    if (!list.length) return html + '<p class="muted">No diary entries yet.</p>';
    // A simple chart: how bad, day by day, for the last 60 days.
    const from = L.addDays(L.todayISO(), -59), W = 600, H = 120, pts = list.filter(function (d) { return d.date >= from && d.severity != null && d.severity !== ''; });
    if (pts.length) {
      const x = function (d) { return 30 + (Math.round((Date.parse(d) - Date.parse(from)) / 864e5) / 59) * (W - 40); }, y = function (v) { return H - 20 - (Number(v) / 10) * (H - 30); };
      html += '<figure class="card diary-chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="How bad, last 60 days">' +
        [0, 5, 10].map(function (v) { return '<line class="ag-grid" x1="30" x2="' + (W - 10) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="ag-tick" x="24" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>'; }).join('') +
        (since && since >= from ? '<line class="dc-visit" x1="' + x(since) + '" x2="' + x(since) + '" y1="8" y2="' + (H - 20) + '"/><text class="ag-tick" x="' + (x(since) + 4) + '" y="16">last visit</text>' : '') +
        pts.map(function (d) { return '<circle class="dc-pt' + ((d.flags || []).length ? ' flag' : '') + '" cx="' + x(d.date) + '" cy="' + y(d.severity) + '" r="5"><title>' + esc(d.date + ': ' + d.severity + '/10 ' + d.what) + '</title></circle>'; }).join('') +
        '<text class="ag-tick" x="30" y="' + (H - 4) + '">' + esc(L.formatDate(from, { day: 'numeric', month: 'short' })) + '</text><text class="ag-tick" x="' + (W - 10) + '" y="' + (H - 4) + '" text-anchor="end">today</text></svg>' +
        '<figcaption class="small muted">How bad (0–10) for each entry in the last 60 days</figcaption></figure>';
    }
    return html + '<ul class="list diary">' + list.map(function (d) {
      const k = L.DIARY_KINDS[d.kind] || L.DIARY_KINDS.general, isNew = !since || d.date > since;
      return '<li class="diary-entry' + (isNew ? ' new' : '') + '"><div class="card-head"><div><strong>' + esc(L.formatDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })) + (d.time ? ' ' + esc(L.formatTime(d.time)) : '') + '</strong> <span class="chip">' + esc(k.label) + '</span>' +
        (d.severity != null && d.severity !== '' ? ' <span class="badge' + (d.severity >= 7 ? ' badge-bad' : d.severity >= 4 ? ' badge-warn' : '') + '">' + esc(d.severity) + '/10</span>' : '') + (isNew ? ' <span class="badge badge-info">New since last visit</span>' : '') +
        ((d.flags || []).length ? ' <span class="badge badge-bad">' + esc(d.flags.join(', ')) + '</span>' : '') + '</div>' +
        (can && d.enteredBy === me().id ? '<button class="btn btn-sm btn-ghost" data-action="edit-diary" data-id="' + d.id + '">Edit</button>' : '') + '</div>' +
        '<p>' + esc(d.what) + '</p><p class="small muted">' + esc([d.lasted ? 'Lasted ' + d.lasted : '', d.doing ? 'Doing: ' + d.doing : ''].concat(k.extra.map(function (e) { return (d.extra || {})[e[0]] ? e[1] + ': ' + d.extra[e[0]] : ''; })).filter(Boolean).join(' · ')) + '</p>' +
        '<p class="small muted">' + esc(L.DIARY_VIA[d.via] || '') + ' · added by ' + esc(userName(d.enteredBy)) + '</p></li>';
    }).join('') + '</ul>';
  }
  function diaryForm(pid, id) {
    const p = S.patient(pid), d = id ? S.state.diary.find(function (x) { return x.id === id; }) : { kind: defaultDiaryKind(p), date: L.todayISO(), time: nowHM(), via: 'phone', extra: {} };
    const extras = function (k) { return (L.DIARY_KINDS[k] || L.DIARY_KINDS.general).extra.map(function (e) { return '<label>' + esc(e[1]) + '<input name="x:' + e[0] + '" value="' + esc((d.extra || {})[e[0]] || '') + '"></label>'; }).join(''); };
    const form = openModal((id ? 'Edit diary entry' : 'Diary entry') + ' – ' + pseud(p),
      '<div class="grid-3"><label>Type<select name="kind">' + Object.keys(L.DIARY_KINDS).map(function (k) { return opt(k, L.DIARY_KINDS[k].label, d.kind === k); }).join('') + '</select></label>' +
      '<label>Date<input type="date" name="date" max="' + L.todayISO() + '" value="' + esc(d.date) + '" required></label><label>Time<input type="time" name="time" value="' + esc(d.time || '') + '"></label></div>' +
      '<label>What happened, in their words<textarea name="what" rows="3" required placeholder="e.g. Felt giddy getting out of bed, the room spun for about a minute">' + esc(d.what || '') + '</textarea></label>' +
      '<div class="grid-3"><label>How bad (0–10)<input type="number" name="severity" min="0" max="10" value="' + esc(d.severity == null ? '' : d.severity) + '"></label><label>How long it lasted<input name="lasted" value="' + esc(d.lasted || '') + '"></label><label>What they were doing<input name="doing" value="' + esc(d.doing || '') + '"></label></div>' +
      '<div id="diary-extra" class="grid-2">' + extras(d.kind) + '</div>' +
      '<label>How we heard<select name="via">' + Object.keys(L.DIARY_VIA).map(function (k) { return opt(k, L.DIARY_VIA[k], d.via === k); }).join('') + '</select></label>',
      function (fd) {
        const rec = Object.assign({ id: L.uid('dia'), patientId: pid, enteredBy: me().id, at: new Date().toISOString() }, d);
        ['kind', 'date', 'time', 'what', 'lasted', 'doing', 'via'].forEach(function (k) { rec[k] = String(fd.get(k) || '').trim(); });
        rec.severity = fd.get('severity') === '' ? null : Math.max(0, Math.min(10, Number(fd.get('severity'))));
        rec.extra = {};
        (L.DIARY_KINDS[rec.kind] || L.DIARY_KINDS.general).extra.forEach(function (e) { const v = String(fd.get('x:' + e[0]) || '').trim(); if (v) rec.extra[e[0]] = v; });
        rec.flags = L.redFlags(rec.what + ' ' + Object.keys(rec.extra).map(function (k) { return rec.extra[k]; }).join(' '));
        S.upsert('diary', rec);
        S.audit(id ? 'Edited diary entry' : 'Added diary entry', pid, L.DIARY_KINDS[rec.kind].label);
        if (rec.flags.length) {
          const to = S.episodesFor(pid).filter(function (e) { return e.status === 'active' && e.assignedTo && e.assignedTo !== me().id; }).map(function (e) { return e.assignedTo; }).concat(p.assignedTo && p.assignedTo !== me().id ? [p.assignedTo] : []);
          if (to.length) S.send(to.filter(function (v, i, a) { return a.indexOf(v) === i; }), { kind: 'note', patientId: pid, subject: 'Warning sign in the diary – ' + p.caseCode, body: rec.flags.join(', ') + ' (' + rec.date + '). Please call the family.', link: '#/patients/' + pid + '?tab=diary' });
          setTimeout(function () { urgentNotice(rec.flags, 'diary'); }, 50);
        }
      }, id ? function () { S.remove('diary', id); } : null);
    form.querySelector('[name=kind]').addEventListener('change', function (e) { form.querySelector('#diary-extra').innerHTML = extras(e.target.value); });
  }
  function defaultDiaryKind(p) {
    const ds = S.episodesFor(p.id).filter(function (e) { return e.status === 'active'; }).map(function (e) { return (S.dept(e.deptId) || {}); });
    const mine = S.dept(me().deptId) || {};
    const disc = mine.discipline || (ds[0] || {}).discipline;
    return { audiology: 'giddiness', avt: 'hearing-aid', bt: 'abc', pt: 'pain', slp: 'stammer' }[disc] || (mine.specialty === 'neuro' ? 'seizure' : 'general');
  }
  Object.assign(ACTIONS, {
    'new-diary': function (el) { diaryForm(el.dataset.patient, null); },
    'edit-diary': function (el) { const d = S.state.diary.find(function (x) { return x.id === el.dataset.id; }); diaryForm(d.patientId, d.id); }
  });

  /* ---------- router ---------- */

  function render() {
    const ver = document.getElementById('app-version');
    if (ver && !ver.textContent) ver.textContent = 'Version ' + L.APP_VERSION;
    const bar = document.getElementById('rolebar');
    if (S.isLocked()) {
      document.body.classList.add('locked');
      bar.innerHTML = '';
      view.innerHTML = lockScreen();
      const f = document.getElementById('unlock-pass');
      if (f) f.focus();
      return;
    }
    const cur = S.currentUser();
    document.body.classList.toggle('demo-mode', S.isDemo());
    if (S.demoRefreshed && S.demoRefreshed()) setTimeout(function () { toast('The demo was updated: it now has every department, a front desk and new staff.'); }, 300);
    if (!S.isServer() && !S.workspace()) { document.body.classList.add('locked'); bar.innerHTML = ''; view.innerHTML = welcomeScreen(); return; }
    if (!S.isServer() && !S.state.users.length) { document.body.classList.add('locked'); bar.innerHTML = ''; view.innerHTML = setupScreen(); const f = view.querySelector('input'); if (f) f.focus(); return; }
    if (!cur && S.isServer() && (S.syncStatus() === 'connecting' || S.syncStatus() === 'unreachable')) {
      document.body.classList.add('locked');
      bar.innerHTML = '';
      view.innerHTML = serverScreen(S.syncStatus());
      return;
    }
    if (!cur || cur.mustChange) {
      document.body.classList.add('locked');
      bar.innerHTML = '';
      view.innerHTML = (S.isDemo() ? '<div class="demo-banner" role="note"><strong>Demo – fake data only.</strong> <span>Sign in with any demo account below.</span></div>' : '') + (cur ? newPasswordScreen(cur) : loginScreen());
      const f = view.querySelector('input');
      if (f) f.focus();
      return;
    }
    document.body.classList.remove('locked');
    const u = me();
    const r = parseHash();
    let section = r.parts[0];
    if (section === 'settings') section = 'privacy';
    const navList = navFor(u);
    if (!section) { const start = (myPrefs() || {}).start; section = start && navList.some(function (n) { return n[0] === start; }) ? start : navList[0][0]; }
    // The speech pages now live on the Department page as tabs.
    if (section === 'diagnostics' || (section === 'cases' && !r.parts[1] && u.role !== 'student')) {
      const disc = section === 'diagnostics' ? 'slp-dx' : 'slp';
      const dd = S.departments().find(function (x) { return x.discipline === disc; });
      const map = { waiting: 'waiting', done: 'assessed', letters: 'letters', allot: 'allot', allotted: 'care', review: 'review', reschedules: 'reschedules', consent: 'consent' };
      if (dd) { section = 'dept'; r.params = { dept: dd.id, tab: map[r.params.tab] || (disc === 'slp-dx' ? 'waiting' : u.role === 'supervisor' ? 'allot' : 'care') }; }
    }
    bar.innerHTML = (S.isDemo() ? demoBanner() : '') + rolebar();
    const navEl = document.querySelector('.nav');
    const shown = {};
    navList.forEach(function (n) {
      const a = navEl.querySelector('[data-nav="' + n[0] + '"]');
      if (!a) return;
      shown[n[0]] = true;
      const label = Array.prototype.find.call(a.childNodes, function (c) { return c.nodeType === 3 && c.textContent.trim(); });
      if (label) label.textContent = ' ' + n[1] + ' ';
      navEl.appendChild(a);
    });
    navEl.querySelectorAll('a').forEach(function (a) { a.hidden = !shown[a.dataset.nav]; });
    const unread = S.unread(u.id);
    const badge = document.querySelector('.nav-count');
    badge.textContent = unread; badge.hidden = !unread;
    let html;
    document.body.classList.toggle('kiosk', section === 'family-form');
    if (section === 'family-form') bar.innerHTML = '';
    if (NAV_ROLES[section] && !navAllowed(section, u)) html = noAccess();
    else if (section === 'home') html = viewHome(r.params);
    else if (section === 'hr') html = viewHr(r.params);
    else if (section === 'staff') html = viewStaff(r.parts[1]);
    else if (section === 'attendance') html = viewAttendance(r.params);
    else if (section === 'requests') html = viewRequests(r.params);
    else if (section === 'request') html = viewRequest(r.parts[1]);
    else if (section === 'family-form') html = viewFamilyForm(r.parts[1], r.params);
    else if (section === 'intake') html = viewIntake(r.params);
    else if (section === 'billing') html = viewBilling(r.params);
    else if (section === 'overview') html = viewOverview();
    else if (section === 'appointments') html = viewAppointments(r.params);
    else if (section === 'registers') html = viewRegisters(r.params);
    else if (section === 'register') html = viewRegister(r.parts[1]);
    else if (section === 'figures') html = viewFigures(r.params);
    else if (section === 'people') html = viewPeople();
    else if (section === 'dept') html = viewDept(r.params);
    else if (section === 'eval') html = viewEval(r.parts[1]);
    else if (section === 'diagnostics') html = viewDiagnostics(r.params);
    else if (section === 'assessment') html = viewAssessment(r.parts[1]);
    else if (section === 'cases' && r.parts[1]) html = viewCase(r.parts[1]);
    else if (section === 'cases') html = viewCases(r.params);
    else if (section === 'doc') html = viewDoc(r.parts[1]);
    else if (section === 'privacy') html = viewPrivacy();
    else if (section === 'approvals') html = viewApprovals();
    else if (section === 'structure') html = L.isOrgLead(u) || L.runsAdmin(u) ? viewStructure() : noAccess();
    else if (section === 'inbox') html = viewInbox(r.parts[1]);
    else if (section === 'leave') html = viewLeave();
    else if (section === 'team') html = viewTeam(r.params);
    else if (section === 'consent') html = viewConsent(r.parts[1], r.params);
    else if (section === 'files-to-file') html = viewFilesToFile(r.params);
    else if (section === 'consent-receipt') html = viewConsentReceipt(r.parts[1], r.params);
    else if (section === 'session') html = viewSession(r.parts[1], r.params);
    else if (section === 'patients' && r.parts[1]) html = viewPatient(r.parts[1], r.params);
    else if (section === 'patients') html = viewPatients(r.params);
    else if (section === 'goals') html = viewGoals(r.params);
    else if (section === 'materials') html = viewMaterials(r.params);
    else if (section === 'reports') html = viewReports(r.params);
    else html = viewSchedule(r.params);
    // An overseeing or business director reads; a practising director works like any clinician.
    const ro = L.isOrgLead(u) && !L.practises(u);
    if (ro) html = withoutDeskWork(html);
    view.innerHTML = html;
    if (ro) readOnlyForDirector(view);
    const cf = document.getElementById('consent-form');
    if (cf) consentFormState(cf);
    syncWhen(document.getElementById('structure-form'));

    initSigPads();
    const navKey = { staff: L.seesHr(u) ? 'hr' : 'privacy', request: u.role === 'admin' || isDirector() ? 'requests' : 'patients', attendance: 'home', 'family-form': 'requests', register: L.isOrgLead(u) ? 'figures' : 'registers', eval: u.role === 'admin' ? 'patients' : 'patients', session: u.role === 'admin' ? 'appointments' : 'schedule', assessment: 'diagnostics', doc: 'cases', consent: 'patients', 'consent-receipt': 'patients', 'files-to-file': 'inbox' }[section] || section;
    collectShared();
    if (S.isServer() && !mailStatus) loadMailStatus().then(function (m) { if (m && (section === 'reports' || section === 'diagnostics' || section === 'patients' || section === 'assessment')) render(); });
    document.querySelectorAll('.nav a').forEach(function (a) {
      a.classList.toggle('active', a.dataset.nav === navKey);
      if (a.dataset.nav === navKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (pendingNotice) { pendingNotice = false; showNotices(); }
    if (S.state.settings.autoErase && S.state.settings.lastRetentionRun !== L.todayISO() && L.isOrgLead(u)) {
      const erased = S.runRetention();
      if (erased.length) toast(erased.length + ' record' + (erased.length === 1 ? '' : 's') + ' erased by the retention rule – see Privacy → Deletion receipts');
    }
  }

  /* ---------- branches: one organisation, several sites ---------- */

  function multiBranch() { return L.multiBranch(S.state); }
  function branchName(id) { const b = S.branch(id); return b ? b.name : ''; }
  /*
   * The branch chosen in the top bar ('' = all branches). Remembered per person on this device. The front desk starts on
   * its own branch; everyone else on all branches.
   */
  function branchView() {
    if (!multiBranch()) return '';
    const u = me(), saved = (S.state.settings.branchView || {})[u.id];
    if (saved === 'all') return '';
    const b = saved && S.branch(saved);
    if (b && b.active !== false) return saved;
    return u.role === 'admin' && u.branchId ? u.branchId : '';
  }
  function apptInView(a) { return L.inBranch(branchView(), a.busy ? a.branchId : L.apptBranch(S.state, a)); }
  function epInView(e) { return L.inBranch(branchView(), e.branchId); }
  /* A patient belongs to a branch's view if it is their usual branch or a department sees them there. */
  function patientInView(p) {
    const bv = branchView();
    if (!bv) return true;
    const eps = S.episodesFor(p.id).filter(function (e) { return e.status !== 'declined' && e.branchId; });
    if (p.homeBranchId === bv || eps.some(function (e) { return e.branchId === bv; })) return true;
    return !p.homeBranchId && !eps.length;
  }
  function patientBranchTags(p) {
    if (!multiBranch()) return '';
    const ids = [];
    L.patientBranches(S.state, p.id).forEach(function (x) { if (ids.indexOf(x.branchId) < 0) ids.push(x.branchId); });
    if (!ids.length && p.homeBranchId) ids.push(p.homeBranchId);
    return ids.map(function (id) { return ' <span class="chip branch-chip">' + esc(branchName(id)) + '</span>'; }).join('');
  }
  function branchSwitcher() {
    if (!multiBranch()) return '';
    const v = branchView();
    return '<label class="rb-branch"><span class="sr-only">Branch</span><select id="branch-view" title="Show one branch, or all">' + opt('all', 'All branches', !v) +
      S.branches().map(function (b) { return opt(b.id, b.name, b.id === v); }).join('') + '</select></label>';
  }
  function setBranchView(v) {
    const u = me();
    S.state.settings.branchView = Object.assign({}, S.state.settings.branchView || {});
    S.state.settings.branchView[u.id] = v;
    S.save();
  }
  /* Where each department sees the patient, for the summary. */
  function attendsLine(p) {
    if (!multiBranch()) return '';
    const pb = L.patientBranches(S.state, p.id);
    const usual = p.homeBranchId ? ' <span class="muted small">(usual branch: ' + esc(branchName(p.homeBranchId)) + ')</span>' : '';
    if (!pb.length) return p.homeBranchId ? esc(branchName(p.homeBranchId)) : '';
    return '<ul class="plain small">' + pb.map(function (x) { return '<li>' + esc(deptName(x.deptId)) + ' at <strong>' + esc(branchName(x.branchId)) + '</strong></li>'; }).join('') + '</ul>' + usual;
  }
  /* The referral form's branch list follows the department chosen, suggesting the branch the patient already uses. */
  function wireReferBranch(form, p) {
    const dsel = form.querySelector('[name=dept]'), bsel = form.querySelector('#refer-branch'), note = form.querySelector('#refer-branch-note');
    const mine = S.episodesFor(p.id).find(function (e) { return e.deptId === me().deptId && e.branchId && e.status !== 'declined'; });
    const here = (mine && mine.branchId) || me().branchId || '';
    const upd = function () {
      note.textContent = here && bsel.value && bsel.value !== here ? 'Another branch: the family will go to ' + branchName(bsel.value) + ' for ' + deptName(dsel.value) + '.' : '';
    };
    const fill = function () {
      if (!dsel.value) { bsel.innerHTML = '<option value="">Choose a department first</option>'; note.textContent = ''; return; }
      const def = L.defaultBranchFor(S.state, dsel.value, [here, p.homeBranchId]);
      bsel.innerHTML = L.deptBranches(S.state, dsel.value).map(function (b) { return opt(b.id, b.name + (b.id === p.homeBranchId ? ' (usual branch)' : ''), b.id === def); }).join('');
      upd();
    };
    dsel.addEventListener('change', fill);
    bsel.addEventListener('change', upd);
    fill();
  }
  function branchesSection() {
    const list = S.branches(true), st = S.state;
    return '<section class="card"><div class="card-head"><h2>Branches</h2><button class="btn btn-sm" data-action="edit-branch">+ Add branch</button></div>' +
      '<p class="small muted">' + (list.length > 1 ? 'Each department runs at the branches ticked on it, and each department sees a patient at one branch, so a patient can have therapy at one branch and audiology at another. Case codes stay unique across all branches.'
        : 'One site? Leave this empty. Add two or more branches and TJS asks which branch for referrals, bookings and staff, and adds a branch switcher to the top bar.') + '</p>' +
      (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Branch</th><th>Address</th><th>Departments</th><th>Staff</th><th>In care</th><th></th></tr></thead><tbody>' + list.map(function (b) {
        const depts = S.departments().filter(function (d) { return L.runsAt(st, d.id, b.id); });
        return '<tr' + (b.active === false ? ' class="muted"' : '') + '><td><strong>' + esc(b.name) + '</strong>' + (b.code ? ' <span class="muted small">' + esc(b.code) + '</span>' : '') + (b.active === false ? ' <span class="badge badge-muted">Inactive</span>' : '') + '</td>' +
          '<td class="small">' + esc(b.address || '') + (b.phone ? '<div class="muted">' + esc(b.phone) + '</div>' : '') + '</td>' +
          '<td class="small">' + esc(depts.map(function (d) { return d.name; }).join(', ')) + '</td>' +
          '<td>' + st.users.filter(function (u) { return L.userBranchIds(u).indexOf(b.id) >= 0; }).length + '</td>' +
          '<td>' + st.episodes.filter(function (e) { return e.branchId === b.id && e.status === 'active'; }).length + '</td>' +
          '<td><button class="btn btn-sm btn-ghost" data-action="edit-branch" data-id="' + b.id + '">Edit</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '') +
      (list.length > 1 ? '<p class="small muted">Records from before you added branches have none set; they show in every branch until you set one (on the patient page, <em>Change branch</em> by the department).</p>' : '') + '</section>';
  }
  /* Reports: one row per branch for the last 30 days. */
  function branchReport() {
    const t = L.todayISO(), from = L.addDays(t, -29);
    const rows = L.branchSummary(S.state, from, t);
    const cross = S.state.referrals.filter(function (r) { return L.crossBranch(r) && r.at >= from; });
    return '<section class="card"><div class="card-head"><h2>Branches, last 30 days</h2><span class="muted small">' + esc(L.formatDate(from, { day: 'numeric', month: 'short' })) + ' to ' + esc(L.formatDate(t, { day: 'numeric', month: 'short' })) + '</span></div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>Branch</th><th>Departments</th><th>Staff</th><th>In care</th><th>New to a department</th><th>Sessions</th><th>Attended</th><th>Did not attend</th><th>Income</th><th>Referrals from other branches</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td><strong>' + esc(r.branch.name) + '</strong></td><td>' + r.depts + '</td><td>' + r.staff + '</td><td>' + r.inCare + '</td><td>' + r.newPatients + '</td><td>' + r.sessions + '</td><td>' + r.attended + '</td><td>' + r.missed + '</td><td>' + esc(money(r.income)) + '</td><td>' + r.referralsIn + ' in · ' + r.referralsOut + ' out</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (cross.length ? '<p class="small muted">' + cross.length + ' referral' + (cross.length === 1 ? '' : 's') + ' between branches in these 30 days, e.g. ' + esc(deptName(cross[0].toDeptId)) + ' at ' + esc(branchName(cross[0].toBranchId)) + ' from ' + esc(branchName(cross[0].fromBranchId)) + '.</p>' : '') + '</section>';
  }

  Object.assign(ACTIONS, {
    'edit-branch': function (el) {
      const b = el.dataset.id ? S.branch(el.dataset.id) : { active: true };
      openModal(el.dataset.id ? 'Edit branch' : 'New branch',
        '<div class="grid-3"><label class="span-2">Name<input name="name" required value="' + esc(b.name) + '" placeholder="e.g. Velachery"></label><label>Short code<input name="code" maxlength="4" value="' + esc(b.code) + '" placeholder="VL"></label></div>' +
        '<label>Address<input name="address" value="' + esc(b.address) + '"></label><label>Phone<input name="phone" value="' + esc(b.phone) + '"></label>' +
        '<label class="check"><input type="checkbox" name="active"' + (b.active !== false ? ' checked' : '') + '> Open (offered for referrals and bookings)</label>',
        function (fd) {
          const name = fd.get('name').trim();
          if (S.branches(true).some(function (o) { return o.id !== b.id && o.name.toLowerCase() === name.toLowerCase(); })) { toast('There is already a branch called ' + name + '.'); return false; }
          const x = S.upsert('branches', Object.assign({}, b, { id: b.id || L.uid('br'), name: name, code: fd.get('code').trim().toUpperCase(), address: fd.get('address').trim(), phone: fd.get('phone').trim(), active: !!fd.get('active') }));
          S.audit(el.dataset.id ? 'Edited branch' : 'Added branch', null, x.name);
          toast(x.name + ' saved');
        });
    },
    'ep-branch': function (el) {
      const e = S.state.episodes.find(function (x) { return x.id === el.dataset.id; });
      if (!e) return;
      const p = S.patient(e.patientId), today = L.todayISO();
      const upcoming = S.state.appointments.filter(function (a) { return !a.busy && a.patientId === e.patientId && apptDeptId(a) === e.deptId && a.date >= today && a.status === 'scheduled'; });
      openModal('Change branch – ' + deptName(e.deptId),
        '<label>' + esc(deptName(e.deptId)) + ' sees ' + esc(pseud(p)) + ' at<select name="branch">' + L.deptBranches(S.state, e.deptId).map(function (b) { return opt(b.id, b.name + (b.id === p.homeBranchId ? ' (usual branch)' : ''), b.id === e.branchId); }).join('') + '</select></label>' +
        (upcoming.length ? '<label class="check"><input type="checkbox" name="moveSessions" checked> Move the ' + upcoming.length + ' upcoming session' + (upcoming.length === 1 ? '' : 's') + ' too</label>' : '') +
        '<p class="small muted">Other departments keep their own branch.' + (e.assignedTo ? ' ' + esc(userName(e.assignedTo)) + ' is told.' : '') + '</p>',
        function (fd) {
          const from = e.branchId, to = fd.get('branch');
          if (to === from) return;
          e.branchId = to;
          S.upsert('episodes', e);
          if (fd.get('moveSessions')) upcoming.forEach(function (a) { a.branchId = to; S.upsert('appointments', a); });
          S.audit('Changed branch', p.id, deptName(e.deptId) + ': ' + (branchName(from) || 'none') + ' → ' + branchName(to));
          if (e.assignedTo && e.assignedTo !== me().id) S.send(e.assignedTo, { kind: 'note', patientId: p.id, link: '#/patients/' + p.id, subject: pseud(p) + ' – ' + deptName(e.deptId) + ' now at ' + branchName(to), body: 'Changed by ' + me().name + '.' });
          toast(deptName(e.deptId) + ' now at ' + branchName(to));
        });
    }
  });

  /* ---------- a menu and tabs each person can shape ---------- */

  function myPrefs() { const u = S.currentUser(); return u ? S.prefs(u.id) : null; }
  function savePrefs(key, value) {
    const u = me();
    const rec = Object.assign({ id: 'prf_' + u.id, userId: u.id }, myPrefs() || {});
    if (value == null || value === '') delete rec[key]; else rec[key] = value;
    S.upsert('prefs', rec);
  }
  function clockOn() { return L.moduleOn(S.state.settings, 'attendance'); }
  // The tabs each page offered when it was last drawn, so the customise dialog can list them all, hidden ones included.
  const tabCatalog = {};
  const TAB_KINDS = { patientTabs: 'Patient page tabs', deptTabs: 'Department page tabs' };
  /* A page's tabs, less those the clinic switched off, in this person's order, without those they hid (always at least one). */
  function arrangeTabs(kind, list) {
    const off = L.modulesOff(S.state.settings, 'tabs');
    const all = list.filter(function (t) { return off.indexOf(t[0]) < 0; });
    tabCatalog[kind] = all;
    const out = L.arrange(all, (myPrefs() || {})[kind]);
    return out.length ? out : all.slice(0, 1);
  }
  function tabGear(kind) { return '<button type="button" class="tab tab-gear" data-action="customise-tabs" data-kind="' + kind + '" title="Choose and order these tabs" aria-label="Customise tabs">⚙</button>'; }
  function patientTabs(base, current, list) { return tabs(base, current, list).replace(/<\/nav>$/, tabGear('patientTabs') + '</nav>'); }
  function plainLabel(l) { return String(l).replace(/\s*\(\d+\)$/, ''); }

  function customiseForm(kind, items, title, note) {
    const pref = (myPrefs() || {})[kind] || {};
    const locked = kind === 'nav' ? L.LOCKED_NAV : [];
    const ordered = L.arrange(items, { order: pref.order });
    const hidden = (pref.hidden || []).filter(function (k) { return locked.indexOf(k) < 0; });
    const start = (myPrefs() || {}).start || '';
    const body = '<p class="small muted">' + esc(note) + '</p><ol class="cust-list">' + ordered.map(function (t) {
      const lock = locked.indexOf(t[0]) >= 0;
      return '<li data-key="' + esc(t[0]) + '"><label class="check"><input type="checkbox" name="show" value="' + esc(t[0]) + '"' + (hidden.indexOf(t[0]) < 0 ? ' checked' : '') + (lock ? ' disabled' : '') + '> ' + esc(plainLabel(t[1])) +
        (lock ? ' <span class="muted small">always shown</span>' : '') + '</label><span class="cust-move"><button type="button" class="btn btn-sm btn-ghost" data-move="-1" aria-label="Move ' + esc(plainLabel(t[1])) + ' up">↑</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-move="1" aria-label="Move ' + esc(plainLabel(t[1])) + ' down">↓</button></span></li>';
    }).join('') + '</ol>' +
      (kind === 'nav' ? '<label>Open TJS on<select name="start">' + opt('', 'Home') + ordered.filter(function (t) { return t[0] !== 'home'; }).map(function (t) { return opt(t[0], plainLabel(t[1]), start === t[0]); }).join('') + '</select></label>' : '') +
      '<p><button type="submit" class="btn btn-sm btn-ghost" value="reset" formnovalidate>Reset to the default</button></p>';
    const form = openModal(title, body, function (fd, f) {
      if (f.dataset.intent === 'reset') { savePrefs(kind, null); if (kind === 'nav') savePrefs('start', null); toast('Back to the default'); return; }
      const order = Array.prototype.map.call(f.querySelectorAll('.cust-list li'), function (li) { return li.dataset.key; });
      const shown = fd.getAll('show');
      const hide = order.filter(function (k) { return shown.indexOf(k) < 0 && locked.indexOf(k) < 0; });
      if (hide.length >= order.length) { toast('Keep at least one.'); return false; }
      savePrefs(kind, { order: order, hidden: hide });
      if (kind === 'nav') savePrefs('start', hide.indexOf(fd.get('start')) >= 0 ? null : fd.get('start'));
      toast('Saved. Only you see this change.');
    });
    form.querySelector('.cust-list').addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-move]');
      if (!b) return;
      const li = b.closest('li');
      if (b.dataset.move === '-1' && li.previousElementSibling) li.parentNode.insertBefore(li, li.previousElementSibling);
      else if (b.dataset.move === '1' && li.nextElementSibling) li.parentNode.insertBefore(li.nextElementSibling, li);
      b.focus();
    });
  }
  Object.assign(ACTIONS, {
    'customise-nav': function () {
      customiseForm('nav', navDefault(me()), 'Customise your menu', 'Tick what you want in the menu on the left, and move items up or down. Hidden pages still open from links in messages. Home and Settings always stay.');
    },
    'customise-tabs': function (el) {
      const kind = el.dataset.kind;
      if (!tabCatalog[kind]) { toast('Open a ' + (kind === 'deptTabs' ? 'Department page' : 'patient') + ' first, then use ⚙ at the end of its tabs.'); return; }
      customiseForm(kind, tabCatalog[kind], 'Customise ' + TAB_KINDS[kind].toLowerCase(), 'Tick the tabs you use and put them in your order. The first one opens by default. This changes only your view.');
    }
  });
  function myMenuSection() {
    const u = me(), mine = S.hrOf(u.id);
    const p = myPrefs() || {};
    const changed = ['nav', 'patientTabs', 'deptTabs'].filter(function (k) { return p[k] && ((p[k].hidden || []).length || (p[k].order || []).length); }).length;
    return '<section class="card"><h2>Your menu and tabs</h2>' + (changed ? '<p class="small muted">' + changed + ' changed.</p>' : '') + '' +
      '<div class="actions wrap"><button class="btn" data-action="customise-nav">Customise menu</button>' +
      (u.role !== 'admin' && u.role !== 'hr' ? '<button class="btn" data-action="customise-tabs" data-kind="patientTabs">Patient page tabs</button>' : '') +
      (navAllowed('dept', u) ? '<button class="btn" data-action="customise-tabs" data-kind="deptTabs">Department page tabs</button>' : '') +
      (mine && !L.seesHr(u) ? '<a class="btn btn-ghost" href="#/staff/' + u.id + '">My staff file</a>' : '') + '</div></section>';
  }
  function modulesSection() {
    const set = S.state.settings;
    return '<form class="card" id="modules-form"><h2>Modules</h2><p class="small muted">Switch off what your clinic does not use. Its menu items and tabs disappear for everyone. Nothing is deleted: switch it back on and everything is there.</p>' +
      '<div class="module-grid">' + Object.keys(L.MODULES).map(function (k) {
        return '<label class="check"><input type="checkbox" name="mod" value="' + k + '"' + (L.moduleOn(set, k) ? ' checked' : '') + '> ' + esc(L.MODULES[k].label) + '</label>';
      }).join('') + '</div><div class="actions"><button class="btn btn-primary" type="submit">Save modules</button></div></form>';
  }
  SUBMITS['modules-form'] = function (form) {
    const on = Array.prototype.map.call(form.querySelectorAll('[name=mod]:checked'), function (x) { return x.value; });
    const m = {};
    Object.keys(L.MODULES).forEach(function (k) { if (on.indexOf(k) < 0) m[k] = false; });
    S.state.settings.modules = m;
    S.save();
    S.audit('Changed modules', null, Object.keys(m).length ? 'Off: ' + Object.keys(m).map(function (k) { return L.MODULES[k].label; }).join(', ') : 'All on');
    toast('Modules saved');
    render();
  };

  /* ---------- HR: staff files, leave balances, attendance and payroll ---------- */

  function staffList() { return S.state.users.filter(function (x) { return !x.busy; }).sort(function (a, b) { return a.name.localeCompare(b.name); }); }
  function staffInView() { const bv = branchView(); return staffList().filter(function (x) { return !bv || L.worksAt(x, bv); }); }
  function staffAlerts(people) {
    return (people || staffList()).reduce(function (out, x) {
      return out.concat(L.hrAlerts(S.hrOf(x.id), x).map(function (a) { return Object.assign({ user: x }, a); }));
    }, []).sort(function (a, b) { return (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1); });
  }
  function alertBadge(a) { return '<span class="badge ' + (a.level === 'bad' ? 'badge-bad' : 'badge-warn') + '">' + esc(a.text) + '</span>'; }
  function onLeaveOn(uid, date) { return S.state.leave.some(function (l) { return !l.busy && l.userId === uid && ['approved', 'covered'].indexOf(l.status) >= 0 && l.from <= date && l.to >= date; }); }
  function hrHomeCard() {
    const people = staffInView(), alerts = staffAlerts(people), t = L.todayISO();
    const away = people.filter(function (x) { return onLeaveOn(x.id, t); });
    return '<section class="card"><div class="card-head"><h2>Staff</h2><a class="btn btn-sm btn-ghost" href="#/hr">HR ›</a></div>' +
      '<p>' + people.length + ' people' + (branchView() ? ' at ' + esc(branchName(branchView())) : '') + ' · ' + away.length + ' on leave today' + (away.length ? ' (' + esc(away.map(function (x) { return x.name; }).join(', ')) + ')' : '') + '</p>' +
      (alerts.length ? '<ul class="feed">' + alerts.slice(0, 6).map(function (a) { return '<li><a href="#/staff/' + a.user.id + '"><strong>' + esc(a.user.name) + '</strong></a> ' + alertBadge(a) + '</li>'; }).join('') + '</ul>' +
        (alerts.length > 6 ? '<p class="small"><a href="#/hr?tab=alerts">All ' + alerts.length + ' alerts ›</a></p>' : '') : '<p class="muted small">No staff alerts.</p>') + '</section>';
  }
  function viewHr(params) {
    const u = me();
    if (!L.seesHr(u)) return noAccess();
    const st = S.state, t = L.todayISO(), year = Number(t.slice(0, 4));
    const tab = ['staff', 'leave', 'payroll', 'alerts'].indexOf(params.tab) >= 0 ? params.tab : 'staff';
    const people = staffInView(), alerts = staffAlerts(people);
    const away = people.filter(function (x) { return onLeaveOn(x.id, t); });
    const ym = /^\d{4}-\d{2}$/.test(params.month || '') ? params.month : t.slice(0, 7);
    const rows = L.payrollRows(st, ym).filter(function (r) { return people.indexOf(r.user) >= 0; });
    let html = '<header class="page-head"><div><p class="eyebrow">HR' + (branchView() ? ' · ' + esc(branchName(branchView())) : multiBranch() ? ' · All branches' : '') + '</p><h1>Staff</h1>' +
      '<p class="muted">Staff files, leave, hours and renewals. HR never sees patient records.</p></div></header>' +
      '<section class="kpi-grid">' +
      '<a class="kpi" href="#/hr?tab=staff"><span class="kpi-label">Staff</span><span class="kpi-value">' + people.length + '</span><span class="kpi-sub">' + people.filter(function (x) { return x.role === 'student'; }).length + ' students</span></a>' +
      '<a class="kpi" href="#/hr?tab=leave"><span class="kpi-label">On leave today</span><span class="kpi-value">' + away.length + '</span><span class="kpi-sub">' + st.leave.filter(function (l) { return !l.busy && l.status === 'requested'; }).length + ' waiting for approval</span></a>' +
      '<a class="kpi' + (alerts.some(function (a) { return a.level === 'bad'; }) ? ' alert' : '') + '" href="#/hr?tab=alerts"><span class="kpi-label">Alerts</span><span class="kpi-value">' + alerts.length + '</span><span class="kpi-sub">renewals, documents, appraisals</span></a>' +
      '<a class="kpi" href="#/hr?tab=payroll"><span class="kpi-label">Hours this month</span><span class="kpi-value">' + Math.round(rows.reduce(function (n, r) { return n + r.minutes; }, 0) / 60) + '</span><span class="kpi-sub">timed in</span></a></section>' +
      tabs('#/hr', tab, [['staff', 'Staff (' + people.length + ')'], ['leave', 'Leave balances'], ['payroll', 'Attendance & payroll'], ['alerts', 'Alerts (' + alerts.length + ')']]);
    if (tab === 'staff') {
      return html + '<div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Department</th>' + (multiBranch() ? '<th>Branch</th>' : '') + '<th>Employment</th><th>Started</th><th>Registration</th><th>Needs attention</th></tr></thead><tbody>' +
        people.map(function (x) {
          const h = S.hrOf(x.id), reg = h && (h.registrations || [])[0];
          return '<tr><td><a href="#/staff/' + x.id + '"><strong>' + esc(x.name) + '</strong></a><div class="muted small">' + esc(title(x)) + (h && h.employeeId ? ' · ' + esc(h.employeeId) : '') + '</div></td>' +
            '<td>' + esc(x.deptId ? deptName(x.deptId) : '—') + '</td>' + (multiBranch() ? '<td class="small">' + esc(L.userBranchIds(x).map(branchName).join(' + ') || 'All') + '</td>' : '') +
            '<td>' + esc(h ? L.EMPLOYMENT_TYPES[h.type] || '' : '') + (h && h.hoursPerWeek ? '<div class="muted small">' + esc(h.hoursPerWeek) + ' h/week</div>' : '') + '</td>' +
            '<td class="nowrap">' + esc(h && h.startDate ? fmtDay(h.startDate) : '—') + '</td>' +
            '<td class="small">' + (reg ? esc(reg.body + ' ' + reg.number) + '<div class="muted">to ' + esc(fmtDay(reg.expires)) + '</div>' : '<span class="muted">—</span>') + '</td>' +
            '<td>' + L.hrAlerts(h, x).map(alertBadge).join(' ') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (tab === 'leave') {
      const cell = function (b) { return b.allowed == null ? String(b.taken + b.booked) : '<strong' + (b.left < 0 ? ' class="bad"' : '') + '>' + b.left + '</strong> <span class="muted small">of ' + b.allowed + '</span>'; };
      const soon = st.leave.filter(function (l) { return !l.busy && l.status !== 'declined' && l.to >= t && l.from <= L.addDays(t, 30) && people.some(function (x) { return x.id === l.userId; }); }).sort(function (a, b) { return a.from.localeCompare(b.from); });
      return html + '<section class="card"><h2>Coming up (next 30 days)</h2>' + (soon.length ? '<ul class="feed">' + soon.map(function (l) {
        return '<li><strong>' + esc(userName(l.userId)) + '</strong> · ' + esc(L.formatDate(l.from, { day: 'numeric', month: 'short' }) + (l.to !== l.from ? ' – ' + L.formatDate(l.to, { day: 'numeric', month: 'short' }) : '')) + ' · ' + esc(l.reason) +
          ' <span class="badge ' + (l.status === 'requested' ? 'badge-warn' : 'badge-info') + '">' + esc(l.status === 'requested' ? 'Waiting for ' + (L.leaveApprovers(st, S.user(l.userId)).map(userName).join(', ') || 'approval') : 'Approved') + '</span></li>';
      }).join('') + '</ul>' : '<p class="muted small">No leave in the next 30 days.</p>') + '</section>' +
        '<section class="card"><h2>Days left in ' + year + '</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Annual</th><th>Sick</th><th>Study &amp; training</th><th>Other (taken)</th><th>Booked or asked</th></tr></thead><tbody>' +
        people.filter(function (x) { return x.role !== 'student'; }).map(function (x) {
          const b = L.leaveBalance(st, x.id, year);
          return '<tr><td><a href="#/staff/' + x.id + '">' + esc(x.name) + '</a>' + (onLeaveOn(x.id, t) ? ' <span class="badge badge-info">Away today</span>' : '') + '</td><td>' + cell(b.annual) + '</td><td>' + cell(b.sick) + '</td><td>' + cell(b.study) + '</td><td>' + b.other.taken + '</td><td>' + (b.annual.booked + b.sick.booked + b.study.booked + b.other.booked) + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="small muted">Working days, Monday to Saturday. Entitlements are set in each staff file (default ' + L.DEFAULT_ENTITLEMENT.annual + ' annual, ' + L.DEFAULT_ENTITLEMENT.sick + ' sick, ' + L.DEFAULT_ENTITLEMENT.study + ' study).</p></section>';
    }
    if (tab === 'payroll') {
      const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7)) - 1;
      const prev = mo === 0 ? (y - 1) + '-12' : y + '-' + String(mo).padStart(2, '0');
      const next = mo === 11 ? (y + 1) + '-01' : y + '-' + String(mo + 2).padStart(2, '0');
      return html + '<div class="date-nav"><a class="btn btn-ghost" href="#/hr?tab=payroll&month=' + prev + '">‹</a><strong>' + esc(new Date(Date.UTC(y, mo, 1)).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' })) + '</strong>' +
        '<a class="btn btn-ghost" href="#/hr?tab=payroll&month=' + next + '">›</a><button class="btn" data-action="copy-payroll" data-month="' + ym + '">Copy as CSV for payroll</button></div>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Employment</th><th>Days in</th><th>Hours</th><th>Leave days</th><th>No time out</th></tr></thead><tbody>' + rows.map(function (r) {
          const lv = r.leave.annual + r.leave.sick + r.leave.study + r.leave.other;
          return '<tr><td>' + esc(r.user.name) + (r.employeeId ? '<div class="muted small">' + esc(r.employeeId) + '</div>' : '') + '</td><td>' + esc(r.type) + '</td><td>' + r.days + '</td><td>' + esc(L.hoursLabel(r.minutes)) + '</td><td>' + lv + '</td><td>' + (r.missing ? '<span class="badge badge-warn">' + r.missing + '</span>' : '0') + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="small muted">From time in / out and approved leave.</p>';
    }
    return html + (alerts.length ? '<ul class="list">' + alerts.map(function (a) {
      return '<li><a class="row" href="#/staff/' + a.user.id + '"><div><strong>' + esc(a.user.name) + '</strong><div class="muted small">' + esc(title(a.user)) + '</div></div>' + alertBadge(a) + '</a></li>';
    }).join('') + '</ul>' : '<div class="empty"><p>Nothing needs attention.</p></div>');
  }

  /* A person's staff file: HR and the director edit it; the person sees their own, without HR's notes. */
  function hrDraft(uid) {
    return JSON.parse(JSON.stringify(S.hrOf(uid) || { id: 'hr_' + uid, userId: uid, employeeId: '', type: 'full', startDate: '', probationEnd: '', endDate: '', hoursPerWeek: '', reportsTo: '', phone: '',
      emergency: { name: '', phone: '', relation: '' }, qualifications: '', registrations: [], docs: {}, entitlement: {}, cpd: [], appraisals: [], cpdTarget: 0, notes: '' }));
  }
  function saveHr(rec, what) {
    S.upsert('hr', rec);
    S.audit('Updated staff file', null, userName(rec.userId) + ': ' + what);
    toast('Staff file saved');
  }
  function viewStaff(uid) {
    const u = me(), x = S.user(uid);
    if (!x) return '<div class="empty"><p>Not found.</p></div>';
    const hr = L.seesHr(u);
    if (!hr && uid !== u.id) return noAccess();
    const h = S.hrOf(uid), t = L.todayISO(), year = Number(t.slice(0, 4));
    const edit = function (action, label) { return hr ? '<button class="btn btn-sm btn-ghost" data-action="' + action + '" data-id="' + uid + '">' + label + '</button>' : ''; };
    const row = function (k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + (v || '<span class="muted">—</span>') + '</dd></div>'; };
    let html = '<a class="back" href="' + (hr ? '#/hr' : '#/privacy') + '">‹ ' + (hr ? 'HR' : 'Settings') + '</a><header class="page-head"><div><p class="eyebrow">Staff file' + (hr ? '' : ' · yours') + '</p><h1>' + esc(x.name) + '</h1>' +
      '<p class="muted">' + esc([title(x), x.deptId ? deptName(x.deptId) : '', multiBranch() ? L.userBranchIds(x).map(branchName).join(' + ') || 'All branches' : '', x.email].filter(Boolean).join(' · ')) + '</p></div></header>';
    if (!h) return html + '<div class="empty"><p>' + (hr ? 'No staff file yet.' : 'HR has not set up your staff file yet.') + '</p>' + edit('hr-edit', 'Start the staff file') + '</div>';
    const alerts = L.hrAlerts(h, x);
    if (alerts.length) html += '<div class="callout"><strong>Needs attention</strong><span>' + alerts.map(alertBadge).join(' ') + '</span></div>';
    html += '<div class="overview-grid"><div class="stack">' +
      '<section class="card"><div class="card-head"><h2>Job</h2>' + edit('hr-edit', 'Edit') + '</div><dl class="summary-dl">' +
      row('Employee ID', esc(h.employeeId)) + row('Employment', esc(L.EMPLOYMENT_TYPES[h.type] || '') + (h.hoursPerWeek ? ' · ' + esc(h.hoursPerWeek) + ' hours a week' : '')) +
      row('Started', esc(fmtDay(h.startDate))) + row('Probation ends', esc(fmtDay(h.probationEnd))) + (h.endDate ? row('Leaving date', esc(fmtDay(h.endDate))) : '') +
      row('Reports to', esc(h.reportsTo ? userName(h.reportsTo) : '')) + row('Phone', esc(h.phone)) +
      row('Emergency contact', esc([h.emergency && h.emergency.name, h.emergency && h.emergency.relation, h.emergency && h.emergency.phone].filter(Boolean).join(' · '))) + '</dl></section>' +
      '<section class="card"><div class="card-head"><h2>Registration &amp; qualifications</h2>' + edit('hr-reg', '+ Registration') + '</div>' +
      '<p class="small"><strong>Qualifications:</strong> ' + (esc(h.qualifications) || '<span class="muted">—</span>') + '</p>' +
      ((h.registrations || []).length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>Body</th><th>Number</th><th>Valid until</th><th></th></tr></thead><tbody>' + h.registrations.map(function (r, i) {
        const d = r.expires ? Math.round((Date.parse(r.expires) - Date.parse(t)) / 864e5) : null;
        return '<tr><td>' + esc(r.body) + '</td><td>' + esc(r.number) + '</td><td>' + esc(fmtDay(r.expires)) + (d != null && d < 0 ? ' <span class="badge badge-bad">Expired</span>' : d != null && d <= 60 ? ' <span class="badge badge-warn">Renew</span>' : '') + '</td>' +
          '<td>' + (hr ? '<button class="btn btn-sm btn-ghost" data-action="hr-reg" data-id="' + uid + '" data-i="' + i + '">Edit</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted small">No professional registration recorded.</p>') + '</section>' +
      '<section class="card"><div class="card-head"><h2>Documents</h2>' + edit('hr-docs', 'Update') + '</div><ul class="plain doc-check">' + L.HR_DOCS.map(function (k) {
        return '<li>' + tick(!!(h.docs || {})[k]) + ' ' + esc(k) + '</li>';
      }).join('') + '</ul></section></div><div class="stack">';
    const b = L.leaveBalance(S.state, uid, year);
    html += '<section class="card"><div class="card-head"><h2>Leave in ' + year + '</h2>' + edit('hr-ent', 'Entitlement') + '</div><div class="table-wrap"><table class="tbl"><thead><tr><th></th><th>Allowed</th><th>Taken</th><th>Booked or asked</th><th>Left</th></tr></thead><tbody>' +
      Object.keys(L.LEAVE_BUCKETS).map(function (k) {
        const v = b[k];
        return '<tr><td>' + esc(L.LEAVE_BUCKETS[k]) + '</td><td>' + (v.allowed == null ? '—' : v.allowed) + '</td><td>' + v.taken + '</td><td>' + v.booked + '</td><td>' + (v.left == null ? '—' : '<strong' + (v.left < 0 ? ' class="bad"' : '') + '>' + v.left + '</strong>') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
    const cpdYear = (h.cpd || []).filter(function (c) { return String(c.date).slice(0, 4) === String(year); });
    const cpdHours = cpdYear.reduce(function (n, c) { return n + (Number(c.hours) || 0); }, 0);
    html += '<section class="card"><div class="card-head"><h2>CPD</h2>' + edit('hr-cpd', '+ CPD') + '</div><p class="small"><strong>' + cpdHours + '</strong> hours in ' + year + (h.cpdTarget ? ' of ' + esc(h.cpdTarget) + ' expected' : '') + '</p>' +
      ((h.cpd || []).length ? '<ul class="feed">' + h.cpd.slice().sort(function (a, c) { return String(c.date).localeCompare(String(a.date)); }).map(function (c) { return '<li>' + esc(fmtDay(c.date)) + ' · ' + esc(c.title) + ' <span class="muted small">' + esc(c.hours) + ' h</span></li>'; }).join('') + '</ul>' : '') + '</section>';
    html += '<section class="card"><div class="card-head"><h2>Appraisals</h2>' + edit('hr-appraisal', '+ Appraisal') + '</div>' + ((h.appraisals || []).length ? '<ul class="feed">' + h.appraisals.slice().sort(function (a, c) { return String(c.date).localeCompare(String(a.date)); }).map(function (a) {
      return '<li><strong>' + esc(fmtDay(a.date)) + '</strong> · ' + esc(a.rating || '') + (a.by ? ' <span class="muted small">by ' + esc(userName(a.by)) + '</span>' : '') + '<div class="small">' + esc(a.summary || '') + '</div>' + (a.nextDate ? '<div class="muted small">Next: ' + esc(fmtDay(a.nextDate)) + '</div>' : '') + '</li>';
    }).join('') + '</ul>' : '<p class="muted small">None yet.</p>') + '</section>';
    if (hr) html += '<section class="card"><div class="card-head"><h2>HR notes</h2>' + edit('hr-notes', 'Edit') + '</div><p class="small muted">Seen only by HR and the director, never by ' + esc(x.name.split(' ')[0]) + '.</p><p>' + (esc(h.notes) || '<span class="muted">None.</span>') + '</p></section>';
    return html + '</div></div>';
  }

  Object.assign(ACTIONS, {
    'hr-edit': function (el) {
      const h = hrDraft(el.dataset.id), x = S.user(el.dataset.id);
      const bosses = S.state.users.filter(function (o) { return o.id !== x.id && (o.role === 'supervisor' || o.role === 'hr'); });
      openModal('Staff file – ' + x.name,
        '<div class="grid-3"><label>Employee ID<input name="employeeId" value="' + esc(h.employeeId) + '"></label><label>Employment<select name="type">' + Object.keys(L.EMPLOYMENT_TYPES).map(function (k) { return opt(k, L.EMPLOYMENT_TYPES[k], h.type === k); }).join('') + '</select></label>' +
        '<label>Hours a week<input type="number" min="0" max="80" name="hoursPerWeek" value="' + esc(h.hoursPerWeek) + '"></label></div>' +
        '<div class="grid-3"><label>Started<input type="date" name="startDate" value="' + esc(h.startDate) + '"></label><label>Probation ends<input type="date" name="probationEnd" value="' + esc(h.probationEnd) + '"></label><label>Leaving date<input type="date" name="endDate" value="' + esc(h.endDate) + '"></label></div>' +
        '<div class="grid-2"><label>Reports to<select name="reportsTo">' + opt('', '—') + bosses.map(function (o) { return opt(o.id, o.name + ' (' + title(o) + ')', o.id === h.reportsTo); }).join('') + '</select></label><label>Phone<input name="phone" value="' + esc(h.phone) + '"></label></div>' +
        '<fieldset><legend>Emergency contact</legend><div class="grid-3"><label>Name<input name="eName" value="' + esc(h.emergency.name) + '"></label><label>Relation<input name="eRel" value="' + esc(h.emergency.relation) + '"></label><label>Phone<input name="ePhone" value="' + esc(h.emergency.phone) + '"></label></div></fieldset>' +
        '<label>Qualifications<input name="qualifications" value="' + esc(h.qualifications) + '" placeholder="e.g. MASLP, BASLP"></label>',
        function (fd) {
          ['employeeId', 'type', 'startDate', 'probationEnd', 'endDate', 'reportsTo', 'phone', 'qualifications'].forEach(function (k) { h[k] = String(fd.get(k) || '').trim(); });
          h.hoursPerWeek = fd.get('hoursPerWeek') === '' ? '' : Number(fd.get('hoursPerWeek'));
          h.emergency = { name: fd.get('eName').trim(), relation: fd.get('eRel').trim(), phone: fd.get('ePhone').trim() };
          saveHr(h, 'job and contact');
        });
    },
    'hr-reg': function (el) {
      const h = hrDraft(el.dataset.id), i = el.dataset.i == null ? -1 : Number(el.dataset.i);
      const r = i >= 0 ? h.registrations[i] : { body: '', number: '', expires: '' };
      openModal(i >= 0 ? 'Edit registration' : 'Add registration',
        '<div class="grid-3"><label>Body<input name="body" required list="reg-bodies" value="' + esc(r.body) + '" placeholder="e.g. RCI"></label><label>Number<input name="number" value="' + esc(r.number) + '"></label><label>Valid until<input type="date" name="expires" value="' + esc(r.expires) + '"></label></div>' +
        '<datalist id="reg-bodies">' + ['RCI', 'HCPC', 'AIOTA', 'State physiotherapy council', 'State medical council', 'NMC', 'ASHA', 'BACB'].map(function (v) { return '<option value="' + v + '">'; }).join('') + '</datalist>' +
        '<p class="small muted">HR is reminded 60 days before it runs out.</p>',
        function (fd) {
          const v = { body: fd.get('body').trim(), number: fd.get('number').trim(), expires: fd.get('expires') };
          if (i >= 0) h.registrations[i] = v; else h.registrations.push(v);
          saveHr(h, 'registration ' + v.body);
        }, i >= 0 ? function () { h.registrations.splice(i, 1); saveHr(h, 'removed a registration'); } : null);
    },
    'hr-docs': function (el) {
      const h = hrDraft(el.dataset.id);
      openModal('Documents – ' + userName(el.dataset.id), '<fieldset class="pick"><legend>Collected and filed</legend>' + L.HR_DOCS.map(function (k) {
        return '<label class="check"><input type="checkbox" name="doc" value="' + esc(k) + '"' + ((h.docs || {})[k] ? ' checked' : '') + '> ' + esc(k) + '</label>';
      }).join('') + '</fieldset><p class="small muted">TJS records that you have seen and filed them. Keep the documents themselves in your HR filing system.</p>',
        function (fd) { const on = fd.getAll('doc'); h.docs = {}; L.HR_DOCS.forEach(function (k) { h.docs[k] = on.indexOf(k) >= 0; }); saveHr(h, 'documents'); });
    },
    'hr-ent': function (el) {
      const h = hrDraft(el.dataset.id), e = Object.assign({}, L.DEFAULT_ENTITLEMENT, h.entitlement || {});
      openModal('Leave entitlement – ' + userName(el.dataset.id), '<div class="grid-3">' + ['annual', 'sick', 'study'].map(function (k) {
        return '<label>' + esc(L.LEAVE_BUCKETS[k]) + ' (days a year)<input type="number" min="0" max="365" name="' + k + '" value="' + esc(e[k]) + '"></label>';
      }).join('') + '</div><label>CPD hours expected a year<input type="number" min="0" max="500" name="cpdTarget" value="' + esc(h.cpdTarget || '') + '"></label>',
        function (fd) { h.entitlement = {}; ['annual', 'sick', 'study'].forEach(function (k) { h.entitlement[k] = Number(fd.get(k)) || 0; }); h.cpdTarget = Number(fd.get('cpdTarget')) || 0; saveHr(h, 'leave entitlement'); });
    },
    'hr-cpd': function (el) {
      const h = hrDraft(el.dataset.id);
      openModal('Add CPD – ' + userName(el.dataset.id), '<label>What<input name="title" required placeholder="e.g. PROMPT level 1 workshop"></label><div class="grid-2"><label>Date<input type="date" name="date" required value="' + L.todayISO() + '"></label><label>Hours<input type="number" min="0.5" step="0.5" name="hours" required value="3"></label></div>',
        function (fd) { h.cpd.push({ date: fd.get('date'), title: fd.get('title').trim(), hours: Number(fd.get('hours')) || 0 }); saveHr(h, 'CPD ' + fd.get('title').trim()); });
    },
    'hr-appraisal': function (el) {
      const h = hrDraft(el.dataset.id);
      openModal('Add appraisal – ' + userName(el.dataset.id), '<div class="grid-2"><label>Date<input type="date" name="date" required value="' + L.todayISO() + '"></label><label>Outcome<select name="rating">' +
        ['Exceeds expectations', 'Meets expectations', 'Some areas to develop', 'Below expectations'].map(function (v) { return opt(v, v); }).join('') + '</select></label></div>' +
        '<label>Summary and goals<textarea name="summary" rows="3"></textarea></label><label>Next appraisal<input type="date" name="nextDate" value="' + L.addYears(L.todayISO(), 1) + '"></label>',
        function (fd) { h.appraisals.push({ date: fd.get('date'), by: me().id, rating: fd.get('rating'), summary: fd.get('summary').trim(), nextDate: fd.get('nextDate') }); saveHr(h, 'appraisal'); });
    },
    'hr-notes': function (el) {
      const h = hrDraft(el.dataset.id);
      openModal('HR notes – ' + userName(el.dataset.id), '<label>Notes<textarea name="notes" rows="6">' + esc(h.notes) + '</textarea></label><p class="small muted">Only HR and the director see these. Keep them factual.</p>',
        function (fd) { h.notes = fd.get('notes').trim(); saveHr(h, 'notes'); });
    },
    'copy-payroll': function (el) {
      const rows = L.payrollRows(S.state, el.dataset.month).filter(function (r) { return staffInView().indexOf(r.user) >= 0; });
      copyText(L.payrollCsv(rows, S.state.departments));
      S.audit('Copied payroll hours', null, el.dataset.month);
    }
  });

  /* ---------- events ---------- */

  document.addEventListener('click', function (ev) {
    const link = ev.target.closest('a[href^="#/"]');
    if (link && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); go(link.getAttribute('href')); return; }
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const act = el.dataset.action;
    if (!directorMay(act)) { toast(DESK_WORK.indexOf(act) >= 0 ? 'The front desk does this. As director you oversee it.' : 'As director you oversee this; ' + (L.runsAdmin(me()) ? 'the department\u2019s own staff make the change.' : 'the Administrator or the department makes the change.')); return; }
    const id = el.dataset.id;
    switch (act) {
      case 'ag-mark': agMark(el.dataset.mark); break;
      case 'new-appt': apptForm(null, { date: el.dataset.date || L.todayISO(), time: el.dataset.time || '09:00', patientId: el.dataset.patient || '' }); break;
      case 'sched-view': S.state.settings.scheduleView = el.dataset.view; S.save(); render(); break;
      case 'edit-appt': apptForm(id); break;
      case 'new-patient': if (me().role === 'admin') patientForm(null, { intake: true }); else requestNewForm(); break;
      case 'edit-patient': patientForm(id); break;
      case 'new-goal': goalForm(null, el.dataset.patient || parseHash().params.patient); break;
      case 'edit-goal': goalForm(id); break;
      case 'new-material': materialForm(null); break;
      case 'edit-material': materialForm(id); break;
      case 'copy-picklist': {
        const d = el.dataset.date, mm = maps();
        const appts = visibleAppts(S.appointmentsOn(d)).filter(function (a) { return a.status !== 'cancelled'; });
        const list = L.materialsForDay(appts, mm.goals, mm.materials, mm.patients);
        copyText('Materials for ' + L.formatDate(d) + '\n' + list.map(function (x) {
          return '[ ] ' + x.material.name + (x.material.location ? ' (' + x.material.location + ')' : '') + ' – ' + x.sessions.map(function (s) { return nm(s.patient); }).join(', ');
        }).join('\n'));
        break;
      }
      case 'copy-backup': copyText(document.getElementById('backup-text').value); break;
      case 'copy-report': {
        const log = S.state.logs.find(function (l) { return l.id === document.getElementById('report-text').dataset.log; });
        S.audit('Copied family report', log && log.patientId);
        copyText(document.getElementById('report-text').value);
        break;
      }
      case 'copy-log-report': {
        const log = S.state.logs.find(function (l) { return l.id === el.dataset.log; });
        const m = maps();
        copyText(log.reportText || L.clientReport({ patient: m.patients[log.patientId], log: log, goalsById: m.goals, therapist: S.state.settings.therapistName }));
        break;
      }
      case 'regen-report': {
        const log = S.state.logs.find(function (l) { return l.id === el.dataset.log; });
        delete log.reportText; S.save(); render(); toast('Report regenerated');
        break;
      }
      case 'toggle-sent': {
        const log = S.state.logs.find(function (l) { return l.id === el.dataset.log; });
        log.reportText = document.getElementById('report-text').value;
        log.reportSent = !log.reportSent; S.save(); render();
        break;
      }
      case 'export': {
        backupPassword(function (pw) { return S.exportBackup(pw).then(function (text) {
          S.audit('Downloaded backup');
          const blob = new Blob([text], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'tjs-backup-' + L.todayISO() + '.json';
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        }); });
        break;
      }
      case 'reset-demo':
        ask('Replace all current data with demo data?', 'Replace').then(function (ok) { if (ok) { S.resetDemo(); go('#/schedule'); render(); toast('Demo data loaded'); } });
        break;
      case 'clear-all':
        ask('Delete ALL patient data from this device? People and settings are kept.', 'Delete everything').then(function (ok) { if (ok) { S.clearAll(); S.audit('Deleted all patient data'); go('#/schedule'); render(); toast('All patient data deleted'); } });
        break;
      default:
        if (ACTIONS[act]) ACTIONS[act](el, ev);
    }
  });

  document.addEventListener('change', function (ev) {
    const t = ev.target;
    if (t.dataset.action === 'pack') {
      S.setPacked(t.dataset.date, t.dataset.id, t.checked);
      document.querySelectorAll('[data-action=pack][data-id="' + t.dataset.id + '"]').forEach(function (c) { c.checked = t.checked; });
    }
    if (t.dataset.nav === 'reports-reminders' && t.value) { go('#/reports?tab=reminders&date=' + t.value); return; }
    if (t.dataset.nav && t.value) go('#/' + t.dataset.nav + '?date=' + t.value);
    if (t.closest('#patient-filters')) {
      const f = t.closest('#patient-filters');
      go('#/patients?age=' + encodeURIComponent(f.querySelector('[name=age]').value) + '&condition=' + encodeURIComponent(f.querySelector('[name=condition]').value) + '&first=' + encodeURIComponent(f.querySelector('[name=first]').value));
    }
    if (t.closest('#goal-filters')) {
      const f = t.closest('#goal-filters');
      const qs = ['patient', 'area', 'status'].map(function (k) { return k + '=' + encodeURIComponent(f.querySelector('[name=' + k + ']').value); }).join('&');
      go('#/goals?' + qs);
    }
    if (t.id === 'report-text') {
      const log = S.state.logs.find(function (l) { return l.id === t.dataset.log; });
      log.reportText = t.value; S.save();
    }
    if (t.id === 'import-file' && t.files[0]) {
      t.files[0].text().then(function (text) {
        let fmt = '';
        try { fmt = JSON.parse(text).format; } catch (e) { toast('That is not a TJS backup or key file.'); return; }
        const restore = function (pw) { return S.importBackup(text, pw).then(function (r) {
          if (r.keysAdded != null) {
            S.audit('Restored key file', null, r.keysAdded + ' keys');
            toast(r.keysAdded + ' keys restored' + (r.keysRefused ? '; ' + r.keysRefused + ' refused (erased patients)' : ''));
          } else {
            S.audit('Restored backup', null, r.restored + ' patients' + (r.shredded.length ? ', ' + r.shredded.length + ' unreadable' : ''));
            toast('Restored ' + r.restored + ' patients' + (r.shredded.length ? '. ' + r.shredded.length + ' could not be read (erased or key missing): ' + r.shredded.join(', ') : ''));
          }
          render();
        }); };
        if (fmt === 'tjs-backup') backupPassword(restore, true);
        else restore().catch(function (e) { toast('Could not restore: ' + e.message); });
      });
    }
  });

  // Auto-fill accuracy from trials/correct while logging.
  document.addEventListener('input', function (ev) {
    const t = ev.target;
    const fs = t.closest('.log-entry');
    if (!fs || (t.name !== 'trials' && t.name !== 'correct')) return;
    const acc = L.accuracy(fs.querySelector('[name=correct]').value, fs.querySelector('[name=trials]').value);
    if (acc != null) fs.querySelector('[name=accuracy]').value = acc;
  });

  document.addEventListener('submit', function (ev) {
    const form = ev.target;
    if (form.id === 'log-form') {
      ev.preventDefault();
      const a = S.appointment(form.dataset.appt);
      if (!canEditRec('appointments', a)) { toast('Read only: ' + ownerName('appointments', a) + ' keeps this session.'); return; }
      const existing = S.logForAppointment(a.id);
      const entries = Array.prototype.map.call(form.querySelectorAll('.log-entry'), function (fs) {
        const val = function (n) { return fs.querySelector('[name=' + n + ']').value; };
        const trials = val('trials') === '' ? null : Number(val('trials'));
        const correct = val('correct') === '' ? null : Number(val('correct'));
        let acc = val('accuracy') === '' ? null : Math.max(0, Math.min(100, Number(val('accuracy'))));
        if (acc == null) acc = L.accuracy(correct, trials);
        const prog = fs.querySelector('input[type=radio]:checked');
        return { goalId: fs.dataset.goal, trials: trials, correct: correct, accuracy: acc, cueing: val('cueing'), progress: prog ? prog.value : '', note: val('note').trim() };
      });
      const log = Object.assign(existing || { appointmentId: a.id, patientId: a.patientId }, {
        date: a.date, entries: entries,
        notes: form.querySelector('[name=notes]').value.trim(), homework: form.querySelector('[name=homework]').value.trim()
      });
      delete log.reportText; // regenerate from the updated log
      S.upsert('logs', log);
      a.status = 'attended';
      S.save();
      toast('Session saved');
      go('#/session/' + a.id + '?tab=report');
    }
    if (SUBMITS[form.id]) {
      ev.preventDefault();
      SUBMITS[form.id](form, ev.submitter ? ev.submitter.value : '');
      return;
    }
    if (form.id === 'display-form') {
      ev.preventDefault();
      const hn = form.querySelector('[name=hideNames]');
      if (hn) S.state.settings.hideNames = hn.checked;
      S.save(); toast('Saved'); render();
      return;
    }
    if (form.id === 'settings-form') {
      ev.preventDefault();
      const set = S.state.settings;
      set.hideNames = form.querySelector('[name=hideNames]').checked;
      set.autoLockMinutes = Number(form.querySelector('[name=autoLockMinutes]').value) || 10;
      const rs = form.querySelector('[name=recordSharing]');
      if (rs && set.recordSharing !== rs.value && (set.recordSharing || 'team') !== rs.value) { set.recordSharing = rs.value; S.audit('Changed who can open patient records', null, rs.value); }
      const ae = form.querySelector('[name=autoErase]');
      if (ae) set.autoErase = ae.checked;
      if (!form.querySelector('[name=retentionYears]').disabled) set.retentionYears = Number(form.querySelector('[name=retentionYears]').value) || 0;
      S.state.settings.therapistName = form.querySelector('[name=therapistName]').value.trim();
      const reg = form.querySelector('[name=region]');
      if (reg && !reg.disabled) { if (set.region !== reg.value) S.audit('Changed country', null, reg.value); set.region = reg.value; set.privacyContact = form.querySelector('[name=privacyContact]').value.trim(); }
      ['dayStart', 'lunchStart', 'lunchEnd', 'dayEnd'].forEach(function (k) {
        const v = form.querySelector('[name=' + k + ']').value;
        if (v) S.state.settings[k] = v;
      });
      S.save(); toast('Saved'); render();
    }
  });

  // Installable app: register the offline worker when served from a website (not from a file or an embedded preview).
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && window.self === window.top) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* optional */ }); });
  }

  /*
   * A tab left open keeps running the version it loaded. When a new release is published, say so (never reload by
   * itself: a form may be half filled in). Checked when the tab comes back into view, and every 15 minutes.
   */
  if (/^https?:$/.test(location.protocol)) {
    let lastCheck = 0, told = false;
    const checkRelease = function () {
      if (told || Date.now() - lastCheck < 60000) return;
      lastCheck = Date.now();
      fetch('js/logic.js', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (txt) {
        const m = /const APP_VERSION = '([^']+)'/.exec(txt || '');
        if (!m || m[1] === L.APP_VERSION || told) return;
        told = true;
        const bar = document.createElement('div');
        bar.className = 'update-bar';
        bar.setAttribute('role', 'status');
        bar.innerHTML = '<span>A new version of TJS is ready (' + esc(m[1]) + '). Save what you are doing, then reload.</span> <button type="button" class="btn btn-sm btn-primary">Reload</button>';
        bar.querySelector('button').addEventListener('click', function () { location.reload(); });
        document.body.appendChild(bar);
      }).catch(function () { /* offline: try again later */ });
    };
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkRelease(); });
    window.addEventListener('focus', checkRelease);
    setInterval(checkRelease, 15 * 60 * 1000);
  }

  window.addEventListener('hashchange', function () { if (location.hash.indexOf('#/') === 0 && location.hash !== route) go(location.hash); });

  /* Clinic server: colleagues' changes arrive while you work. Never redraw under an open form or a field being typed in. */
  S.setBusyCheck(function () {
    const a = document.activeElement;
    return modal.open || document.getElementById('confirm').open ||
      !!(a && view.contains(a) && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|date)$/.test(a.type))));
  });
  S.onSync(function (type, detail) {
    if (type === 'status') {
      const pill = document.getElementById('sync-pill');
      if (pill) pill.outerHTML = syncPill();
      else if (S.isServer() && !S.currentUser()) render();
    } else if (type === 'rejected') {
      toast('Not saved: ' + (detail[0] && detail[0].reason || 'refused by the server') + '. The latest records have been reloaded.');
    } else if (type === 'signedout') {
      if (modal.open) modal.close();
      render();
      toast('Signed out by the clinic server. Please sign in again.');
    } else render();
  });

  render();
  S.ready.then(function () { if (S.isServer()) { pendingNotice = !!S.currentUser(); render(); } });
})();
