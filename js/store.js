// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
/*
 * Data store. Two modes:
 * - On its own (a file, or any website): everything lives in this browser's localStorage; nothing is sent anywhere.
 *   With a passphrase set, the data is encrypted at rest (AES-GCM, key derived with PBKDF2).
 * - From a clinic server (server/server.js): the records live on the server's disk. This browser holds them in memory
 *   only while someone is signed in, sends each change to the server and picks up colleagues' changes as they happen.
 */
(function () {
  'use strict';
  const L = window.Logic;
  const Sync = window.Sync;
  const C = window.Consent;
  const REMOTE = !!(window.document && document.querySelector('meta[name="therapy-server"]'));
  // Two workspaces per device, kept apart: the demo (fake data, for showing people) and the clinic (real data, starts empty).
  const BASE_KEY = 'speech-therapy-planner-v1';
  const WS_KEY = 'tjs-workspace';
  const WORKSPACE = REMOTE ? '' : pickWorkspace();
  const KEY = WORKSPACE === 'demo' ? BASE_KEY + '-demo' : BASE_KEY;
  const ENC_KEY = KEY + '-encrypted';
  // Per-patient keys live apart from the data and are never written into a backup.
  const KEYRING_KEY = KEY + '-patient-keys';
  const AUDIT_MAX = 2000;
  const SESSION_KEY = 'speech-therapy-planner-session';
  const PREFS_KEY = KEY + '-device-prefs';
  const PW_ITERATIONS = 100000;
  const DEMO_PW = { pwSalt: 'dGhlcmFweS1wbGFubmVyLWRlbW8tc2FsdA==', pwHash: 'dDoovX6na8XDoauJ0apDiDsLUMsVSr79pyCCuUXcDK4=' }; // "demo1234"

  const GIVEN_BY = { Patient: 'self', Parent: 'parent', 'Legal guardian': 'legal-guardian', 'Carer with legal authority': 'legal-guardian' };
  const FLAG_PURPOSE = { therapy: 'treatment', students: 'students', shareReports: 'reports', teaching: 'teaching' };

  const EMPTY = {
    settings: {
      therapistName: '', dayStart: '08:00', dayEnd: '17:00', lunchStart: '12:30', lunchEnd: '13:30', scheduleView: 'timetable',
      currentUserId: '', hideNames: false, retentionYears: 8, autoLockMinutes: 10, nextCaseNo: 1, autoCover: false,
      autoErase: false, lastRetentionRun: '',
      messaging: {
        channel: 'both', defaultChannel: 'sms', clinicName: 'Bright Steps Clinic', portalLink: 'brightsteps.in/r', provider: '',
        smsSenderId: 'BRSTEP', smsTemplateId: '', waTemplateName: 'appointment_reminder', hoursBefore: 24,
        smsTemplate: '{clinic}: appointment on {day} at {time}. Details: {link}',
        waTemplate: 'Hello, this is a reminder from {clinic} about your appointment on {day} at {time}. View details: {link}'
      }
    },
    users: [], patients: [], goals: [], materials: [], appointments: [], logs: [],
    assessments: [], referrals: [], documents: [], audit: [], messages: [], leave: [], deletionReceipts: [], reminders: [], events: [], consents: [], attachments: [], letters: [],
    departments: [], episodes: [], devices: [], fittings: [], evaluations: [], services: [], registers: [], timeclock: [], intakes: [], diary: [],
    branches: [], hr: [], prefs: [], approvals: [],
    packed: {} // { 'YYYY-MM-DD': { materialId: true } }
  };

  let locked = false;
  let demoRefreshed = false; // set when an outdated saved demo was replaced
  let cryptoKey = null, cryptoSalt = null;
  let keyring = {}; // { patientId: base64 AES-256 key }
  let writing = Promise.resolve();
  let remoteMe = ''; // on a clinic server, who is signed in comes from the server
  let state = REMOTE ? blank() : load();

  function blank() { return JSON.parse(JSON.stringify(EMPTY)); }

  /* Which workspace this device last used. Data from before workspaces existed: demo data becomes the demo, anything else the clinic. */
  function pickWorkspace() {
    try {
      const ws = localStorage.getItem(WS_KEY);
      if (ws === 'demo' || ws === 'clinic') return ws;
      const raw = localStorage.getItem(BASE_KEY);
      if (localStorage.getItem(BASE_KEY + '-encrypted')) { localStorage.setItem(WS_KEY, 'clinic'); return 'clinic'; }
      if (!raw) return '';
      if (JSON.parse(raw).seeded) {
        [['', ''], ['-patient-keys', '-patient-keys']].forEach(function (k) {
          const v = localStorage.getItem(BASE_KEY + k[0]);
          if (v != null) { localStorage.setItem(BASE_KEY + '-demo' + k[1], v); localStorage.removeItem(BASE_KEY + k[0]); }
        });
        localStorage.setItem(WS_KEY, 'demo');
        return 'demo';
      }
      localStorage.setItem(WS_KEY, 'clinic');
      return 'clinic';
    } catch (e) { return 'demo'; }
  }

  function load() {
    try {
      if (localStorage.getItem(ENC_KEY)) { locked = true; return blank(); }
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        // A demo saved by an older version of TJS is rebuilt, so it shows everything the app can do now.
        if (WORKSPACE === 'demo' && saved.seeded && (saved.seedVersion || 0) < L.DEMO_VERSION) { demoRefreshed = true; return migrate(seed()); }
        return migrate(Object.assign(blank(), saved));
      }
    } catch (e) { /* storage blocked or corrupt */ }
    // The demo starts full; the clinic starts empty and asks for its first supervisor.
    return WORKSPACE === 'demo' ? migrate(seed()) : migrate(blank());
  }

  /* Fill in fields added after earlier releases. */
  function migrate(s) {
    s.settings = Object.assign({}, EMPTY.settings, s.settings);
    s.settings.messaging = Object.assign({}, EMPTY.settings.messaging, s.settings.messaging);
    ['users', 'assessments', 'referrals', 'documents', 'audit', 'messages', 'leave', 'deletionReceipts', 'reminders', 'events', 'consents', 'attachments', 'letters', 'timeclock', 'intakes', 'diary', 'branches', 'hr', 'prefs'].forEach(function (k) { if (!Array.isArray(s[k])) s[k] = []; });
    Sync.ensureIds(s);
    if (!REMOTE) Sync.migrateDepartments(s);
    s.appointments.forEach(function (a) {
      if (a.status === 'completed') a.status = 'attended';
      if (!a.reschedules) a.reschedules = [];
      if (!a.observers) a.observers = [];
    });
    if (!REMOTE) {
      s.users.forEach(function (u) { if (!u.pwHash) u.mustChange = true; });
      // Who is signed in belongs to this browser tab, not to the saved data.
      let session = '';
      try { session = sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) { /* storage blocked */ }
      s.settings.currentUserId = s.users.some(function (u) { return u.id === session; }) ? session : '';
    } else s.settings.currentUserId = remoteMe;
    const demoCases = { p_ava: 'Speech sound disorder', p_leo: 'DLD', p_maya: 'Stammering', p_noah: 'Autism' };
    const me = s.settings.currentUserId || (s.users[0] || {}).id || '';
    s.patients.forEach(function (p) {
      if (!p.ageGroup) p.ageGroup = L.ageGroup(p) || 'Child';
      if (p.condition == null) p.condition = s.seeded && demoCases[p.id] || '';
      // A requested patient gets a case code when the front desk registers them.
      if (!p.caseCode && p.status !== 'requested') p.caseCode = L.caseCode(new Date().getFullYear(), s.settings.nextCaseNo++, p.firstDeptId ? L.deptCodeOf(s.departments, p.firstDeptId) : 'SLT');
      if (!p.status) p.status = 'active';
      if (!p.assignedTo && p.status === 'active') p.assignedTo = me;
      if (!p.consent) p.consent = {};
      // Consent now lives in the ledger. Older yes/no answers become a 'legacy' entry, flagged for asking again.
      if (!REMOTE && !p.consent.ledger && !s.consents.some(function (e) { return e.patientId === p.id; })) ledgerFromFlags(s, p, 'legacy');
      if (s.consents.some(function (e) { return e.patientId === p.id; })) p.consent = Object.assign({}, p.consent, C.flags(s.consents, p.id));
      if (p.sessionsAllotted == null) p.sessionsAllotted = p.status === 'active' ? 12 : 0;
      if (!p.reminders) p.reminders = { channel: 'default', phone: '', optIn: false, optInAt: '', optInBy: '' };
    });
    return s;
  }

  function ledgerFromFlags(s, p, method, demo) {
    const c = p.consent || {};
    const decisions = Object.keys(FLAG_PURPOSE).filter(function (k) { return c[k]; }).map(function (k) { return { purpose: FLAG_PURPOSE[k], action: 'grant' }; });
    if (demo) {
      decisions.push({ purpose: 'records', action: 'grant' });
      if (!c.teaching) decisions.push({ purpose: 'teaching', action: 'refuse' });
      if (!c.students) decisions.push({ purpose: 'students', action: 'refuse' });
      if (!c.shareReports) decisions.push({ purpose: 'reports', action: 'refuse' });
      decisions.push({ purpose: 'reminders', action: p.reminders && p.reminders.optIn ? 'grant' : 'refuse' });
    }
    if (!decisions.length) return;
    const rel = GIVEN_BY[c.givenBy] || (p.guardian ? 'parent' : 'self');
    const e = C.makeEntry(s.consents, {
      patientId: p.id, decisions: decisions, at: (c.recordedOn || L.todayISO()) + 'T10:00:00.000Z',
      giver: { name: rel === 'self' ? p.name : (p.guardian || '').replace(/^.*?:\s*/, '') || 'Not recorded', relationship: rel },
      recordedBy: '', method: method, demo: !!demo, note: demo ? 'Demo data' : 'Converted from the earlier yes/no consent fields'
    });
    s.consents.push(e);
    p.consent = Object.assign({}, c, C.flags(s.consents, p.id));
  }

  /*
   * Append to the consent ledger and apply it: the patient's consent flags, reminder opt-in. Entries are never edited;
   * a change of mind is a new entry. Returns the sealed entry.
   */
  function recordConsent(f) {
    const p = state.patients.find(function (x) { return x.id === f.patientId; });
    const u = currentUser();
    const e = C.makeEntry(state.consents, Object.assign({ recordedBy: u ? u.id : '', demo: WORKSPACE === 'demo' || !!serverInfo.demo }, f));
    state.consents.push(e);
    p.consent = Object.assign({}, p.consent, C.flags(state.consents, p.id));
    const rem = e.decisions.find(function (d) { return d.purpose === 'reminders'; });
    if (rem) {
      p.reminders = Object.assign({ channel: 'default', phone: '' }, p.reminders, rem.action === 'grant'
        ? { optIn: true, optInAt: e.at, optInBy: C.RELATIONSHIPS[e.giver.relationship] || '' } : { optIn: false, optInAt: '', optInBy: '' });
    }
    audit(e.decisions.some(function (d) { return d.action === 'withdraw'; }) ? 'Consent withdrawn' : 'Consent recorded', p.id,
      e.decisions.map(function (d) { return d.purpose + ' ' + d.action; }).join(', ') + ' · ' + e.receiptId);
    save();
    return e;
  }

  /* ---------- persistence & encryption ---------- */

  const enc = new TextEncoder(), dec = new TextDecoder();
  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(str) { return Uint8Array.from(atob(str), function (c) { return c.charCodeAt(0); }); }

  function cryptoAvailable() { return !!(window.crypto && crypto.subtle && window.isSecureContext !== false); }

  function deriveKey(pass, salt) {
    return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: 310000, hash: 'SHA-256' }, base,
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }

  function writeEncrypted(json) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, cryptoKey, enc.encode(json)).then(function (ct) {
      localStorage.setItem(ENC_KEY, JSON.stringify({ v: 1, salt: b64(cryptoSalt), iv: b64(iv), ct: b64(new Uint8Array(ct)) }));
      localStorage.removeItem(KEY);
    });
  }

  function save() {
    if (locked) return;
    if (REMOTE) { scheduleFlush(); return; }
    const json = JSON.stringify(state);
    if (cryptoKey) {
      // Writes are chained so the newest state always lands last.
      writing = writing.then(function () { return writeEncrypted(json); }).catch(function (e) { console.warn('Could not save', e); });
      return;
    }
    try { localStorage.setItem(KEY, json); }
    catch (e) { console.warn('Could not save to localStorage', e); }
  }

  function readKeyringPlain() {
    try {
      const o = JSON.parse(localStorage.getItem(KEYRING_KEY) || '{}');
      return o.enc ? {} : (o.keys || {});
    } catch (e) { return {}; }
  }

  function persistKeyring() {
    if (REMOTE) {
      // On a clinic server the keys live in their own file on the server, apart from the records. Only supervisors hold them.
      const u = currentUser();
      if (!u || (u.role !== 'supervisor' && u.role !== 'manager')) return Promise.resolve();
      const body = { keys: Object.assign({}, keyring) };
      writing = writing.then(function () { return flush(); }).then(function () { return api('PUT', 'api/keys', body); }).catch(function (e) { console.warn('Could not save patient keys', e); });
      return writing;
    }
    const json = JSON.stringify(keyring), key = cryptoKey;
    writing = writing.then(function () {
      if (!key) { localStorage.setItem(KEYRING_KEY, JSON.stringify({ v: 1, keys: JSON.parse(json) })); return; }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(json)).then(function (ct) {
        localStorage.setItem(KEYRING_KEY, JSON.stringify({ v: 1, enc: true, iv: b64(iv), ct: b64(new Uint8Array(ct)) }));
      });
    }).catch(function (e) { console.warn('Could not save patient keys', e); });
    return writing;
  }

  function setPassphrase(pass) {
    cryptoSalt = crypto.getRandomValues(new Uint8Array(16));
    return deriveKey(pass, cryptoSalt).then(function (key) {
      cryptoKey = key;
      save();
      return persistKeyring();
    });
  }

  function removePassphrase() {
    return writing.then(function () {
      cryptoKey = null; cryptoSalt = null;
      localStorage.removeItem(ENC_KEY);
      save();
      return persistKeyring();
    });
  }

  function unlock(pass) {
    const payload = JSON.parse(localStorage.getItem(ENC_KEY));
    const salt = unb64(payload.salt);
    return deriveKey(pass, salt).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(payload.iv) }, key, unb64(payload.ct)).then(function (plain) {
        cryptoKey = key; cryptoSalt = salt;
        state = migrate(Object.assign(blank(), JSON.parse(dec.decode(plain))));
        locked = false;
        const o = JSON.parse(localStorage.getItem(KEYRING_KEY) || '{}');
        if (!o.enc) { keyring = o.keys || {}; return; }
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, key, unb64(o.ct)).then(function (k) { keyring = JSON.parse(dec.decode(k)); });
      }, function () { throw new Error('That passphrase is not correct.'); });
    });
  }

  function lock() {
    return writing.then(function () {
      if (!cryptoKey) return;
      cryptoKey = null;
      state = blank();
      keyring = {};
      locked = true;
    });
  }

  /* ---------- sign-in ---------- */

  function hashPassword(pass, saltB64) {
    const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
    return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: PW_ITERATIONS, hash: 'SHA-256' }, k, 256);
    }).then(function (bits) { return { pwSalt: b64(salt), pwHash: b64(new Uint8Array(bits)) }; });
  }

  function findUser(login) {
    const q = (login || '').trim().toLowerCase();
    return state.users.find(function (u) { return (u.email || '').toLowerCase() === q || u.name.toLowerCase() === q; });
  }

  function setSession(id) {
    state.settings.currentUserId = id;
    try { if (id) sessionStorage.setItem(SESSION_KEY, id); else sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* storage blocked */ }
  }

  function signIn(login, pass) {
    if (REMOTE) {
      return api('POST', 'api/login', { login: login, password: pass }).then(function () { return connect(); }).then(function () { return currentUser(); });
    }
    const u = findUser(login);
    const fail = function () { audit('Failed sign-in', null, login); throw new Error('Email or password not recognised.'); };
    if (!u) return Promise.resolve().then(fail);
    // Every account needs a password: a supervisor sets a temporary one, and the person chooses their own at first sign-in.
    if (!u.pwHash) { audit('Refused sign-in: no password set', null, u.name); return Promise.reject(new Error('This account has no password yet. Ask a supervisor to set a temporary one.')); }
    if (u.pending) { audit('Refused sign-in: waiting for approval', null, u.name); return Promise.reject(new Error('Your account is waiting for the director\u2019s approval.')); }
    if (L.accountClosed(state, u)) { audit('Refused sign-in: left the clinic', null, u.name); return Promise.reject(new Error('This account closed on your leaving date.')); }
    return hashPassword(pass, u.pwSalt).then(function (h) {
      if (h.pwHash !== u.pwHash) fail();
      setSession(u.id);
      audit('Signed in');
      return u;
    });
  }

  /* Clinic workspace, first run or after a clean start: the first supervisor chooses their own password. */
  function createFirstSupervisor(name, email, pass, clinicName) {
    if (state.users.length) return Promise.reject(new Error('This clinic already has accounts.'));
    return hashPassword(pass).then(function (h) {
      // The first account is the director, who also runs administration until the clinic adds an Administrator.
      const u = Object.assign({ id: L.uid('use'), name: name, email: email, role: 'supervisor', alsoAdmin: true, mustChange: false }, h);
      state.users.push(u);
      if (clinicName) state.settings.messaging.clinicName = clinicName;
      setSession(u.id);
      audit('Created the clinic\u2019s first supervisor account', null, name);
      return u;
    });
  }

  /*
   * Clean start (clinic workspace): everything goes, including every account. Deletion receipts are kept as proof.
   * The next screen asks for a new first supervisor.
   */
  function cleanStart() {
    const receipts = state.deletionReceipts, n = state.patients.length, by = (currentUser() || {}).name || 'System';
    const p = cryptoKey ? removePassphrase() : Promise.resolve();
    return p.then(function () { return blobClear(); }).then(function () {
      state = blank();
      keyring = {};
      state.deletionReceipts = receipts.concat(n ? [{ id: 'DR-' + L.todayISO().replace(/-/g, '') + '-CLEAN', recordId: '*', caseCode: 'All ' + n + ' patients and all accounts',
        erasedAt: new Date().toISOString(), erasedBy: by, reason: 'Clean start', destroyed: ['All patient records', 'All accounts'],
        keyDestroyed: 'All patient keys destroyed on this device. Old backups stay readable to anyone who still has an older key file and the backup password: destroy those too.' }] : []);
      setSession('');
      save();
      return persistKeyring();
    });
  }

  function signOut() {
    if (REMOTE) {
      const done = function () { disconnect(); emit('change'); };
      return flush().then(function () { return api('POST', 'api/logout', {}); }).then(done, done);
    }
    audit('Signed out'); setSession(''); save();
  }

  function setPassword(userId, pass, mustChange) {
    if (REMOTE) {
      // The server hashes it; hashes never reach the browser.
      return flush().then(function () { return api('POST', 'api/password', { userId: userId, password: pass, mustChange: !!mustChange }); }).then(function () {
        [state, shadow].forEach(function (s) { const u = s && s.users.find(function (x) { return x.id === userId; }); if (u) { u.mustChange = userId === state.settings.currentUserId ? false : !!mustChange; u.hasPassword = true; } });
      });
    }
    return hashPassword(pass).then(function (h) {
      const u = state.users.find(function (x) { return x.id === userId; });
      u.pwSalt = h.pwSalt; u.pwHash = h.pwHash; u.mustChange = !!mustChange;
      save();
    });
  }

  /* ---------- clinic server: sync ---------- */

  let shadow = null;          // the state as the server last confirmed it (for working out what changed)
  let version = 0, flushTimer = null, inflight = null, needRefresh = false, events = null, retryTimer = null;
  let status = REMOTE ? 'connecting' : 'local';
  let busyCheck = function () { return false; };
  let serverInfo = {};
  const listeners = [];

  function emit(type, detail) { listeners.forEach(function (fn) { try { fn(type, detail); } catch (e) { console.warn(e); } }); }
  function setStatus(s) { if (s !== status) { status = s; emit('status', s); } }

  function api(method, url, body) {
    return fetch(url, {
      method: method, credentials: 'same-origin', cache: 'no-store',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          const e = new Error(data.error || 'The clinic server refused this (' + res.status + ').');
          e.status = res.status;
          if (res.status === 401 && url !== 'api/login' && shadow) { disconnect(); emit('signedout'); }
          throw e;
        }
        return data;
      });
    }, function () {
      const e = new Error('Can’t reach the clinic server.');
      e.status = 0;
      throw e;
    });
  }

  function readPrefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch (e) { return {}; } }
  function writePrefs() {
    const o = {};
    Sync.LOCAL_SETTINGS.forEach(function (k) { if (k !== 'currentUserId') o[k] = state.settings[k]; });
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(o)); } catch (e) { /* storage blocked */ }
  }

  /* Take the server's copy. Changes made here that haven't reached the server yet are replayed on top of it. */
  function adopt(data) {
    const pending = shadow ? Sync.diff(shadow, state) : [];
    remoteMe = data.me;
    const fresh = migrate(Object.assign(blank(), data.state));
    Object.assign(fresh.settings, readPrefs(), { currentUserId: data.me });
    shadow = Sync.clone(fresh);
    Sync.apply(fresh, pending);
    state = fresh;
    version = data.version;
    keyring = data.keys || {};
    if (pending.length) scheduleFlush();
  }

  function connect() {
    return api('GET', 'api/state').then(function (data) {
      adopt(data);
      setStatus('synced');
      listen();
    });
  }

  function disconnect() {
    if (events) { events.close(); events = null; }
    clearTimeout(flushTimer); clearTimeout(retryTimer);
    shadow = null; version = 0; keyring = {}; remoteMe = '';
    state = blank();
    setStatus('signedout');
  }

  // The server announces each new version; fetch it unless it is our own change.
  function listen() {
    if (events || typeof EventSource === 'undefined') return;
    events = new EventSource('api/events');
    events.onmessage = function (ev) {
      let v = 0;
      try { v = JSON.parse(ev.data).version; } catch (e) { return; }
      if (status === 'offline') setStatus('synced');
      if (v > version) { needRefresh = true; if (!inflight) refresh(); }
    };
    events.onerror = function () { if (shadow) setStatus('offline'); };
  }

  function refresh() {
    needRefresh = false;
    if (!shadow) return Promise.resolve();
    // Don't swap records under someone's open form; try again shortly.
    if (busyCheck()) { clearTimeout(retryTimer); retryTimer = setTimeout(refresh, 2500); return Promise.resolve(); }
    return api('GET', 'api/state').then(function (data) {
      if (!shadow) return;
      adopt(data);
      setStatus('synced');
      emit('change');
    }, function (e) { if (e.status === 0) setStatus('offline'); });
  }

  function scheduleFlush() {
    writePrefs();
    if (!shadow) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 150);
  }

  /* Send what changed since the server last confirmed. */
  function flush() {
    clearTimeout(flushTimer);
    if (inflight) return inflight.then(flush);
    if (!shadow) return Promise.resolve();
    const snap = Sync.clone(state);
    const ops = Sync.diff(shadow, snap);
    if (!ops.length) return Promise.resolve();
    setStatus('saving');
    inflight = api('POST', 'api/changes', { ops: ops }).then(function (r) {
      if (!shadow) return;
      shadow = snap;
      if (r.version !== version + 1) needRefresh = true; // someone else saved in between
      version = r.version;
      if (r.rejected && r.rejected.length) { needRefresh = true; emit('rejected', r.rejected); }
      setStatus('synced');
    }, function (e) {
      if (e.status === 0) { setStatus('offline'); clearTimeout(retryTimer); retryTimer = setTimeout(flush, 5000); }
      else if (e.status !== 401) { needRefresh = true; emit('rejected', [{ reason: e.message }]); }
    }).then(function () {
      inflight = null;
      if (needRefresh) return refresh();
    });
    return inflight;
  }

  const ready = !REMOTE ? Promise.resolve() : api('GET', 'api/info').then(function (i) { serverInfo = i; }, function () { /* offline */ })
    .then(function () { return connect(); })
    .catch(function (e) { setStatus(e.status === 0 ? 'unreachable' : 'signedout'); });

  /* ---------- files: scanned reports, letters, photos, voice notes, videos ---------- */

  /*
   * The file itself lives apart from the records: in this browser's IndexedDB (encrypted with the patient's own key,
   * so erasing the patient makes it unreadable) or, on a clinic server, on the server's disk (encrypted there).
   * The records hold only a description of each file (state.attachments). Files nobody has filed yet carry
   * patientId null and use a separate key until they are filed.
   */
  const FILE_MAX = 25 * 1024 * 1024;
  const FILE_TYPES = /^(image\/(jpeg|png|webp|gif)|application\/pdf|audio\/(ogg|mpeg|mp4|aac|wav|x-wav|webm|x-m4a|opus)|video\/(mp4|webm|3gpp|quicktime))$/;
  const UNFILED = '_unfiled';
  const memFiles = {}; // when IndexedDB is unavailable (private windows, tests)

  function fileDb() {
    if (!window.indexedDB) return Promise.resolve(null);
    if (fileDb.p) return fileDb.p;
    fileDb.p = new Promise(function (resolve) {
      const req = indexedDB.open('tjs-files-' + (WORKSPACE || 'clinic'), 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('files'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
    });
    return fileDb.p;
  }
  // A request (or the in-memory stand-in) gives its result, which may be undefined for a missing file.
  function unwrap(o) { return o && typeof o === 'object' && 'result' in o ? o.result : o; }
  function idb(mode, fn) {
    return fileDb().then(function (db) {
      if (!db) return unwrap(fn(null));
      return new Promise(function (resolve, reject) {
        const tx = db.transaction('files', mode), st = tx.objectStore('files');
        const out = fn(st);
        tx.oncomplete = function () { resolve(unwrap(out)); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function blobPut(id, v) { return idb('readwrite', function (st) { if (!st) { memFiles[id] = v; return; } st.put(v, id); }); }
  function blobGet(id) { return idb('readonly', function (st) { return st ? st.get(id) : { result: memFiles[id] }; }); }
  function blobDel(id) { return idb('readwrite', function (st) { if (!st) { delete memFiles[id]; return; } st.delete(id); }); }
  function blobKeys() { return idb('readonly', function (st) { return st ? st.getAllKeys() : { result: Object.keys(memFiles) }; }); }
  function blobClear() { return idb('readwrite', function (st) { if (!st) { Object.keys(memFiles).forEach(function (k) { delete memFiles[k]; }); return; } st.clear(); }); }

  function fileKey(pid) {
    const id = pid || UNFILED;
    if (!keyring[id]) { keyring[id] = b64(crypto.getRandomValues(new Uint8Array(32))); persistKeyring(); }
    return aesKey(keyring[id]);
  }
  function sealBytes(pid, fid, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return fileKey(pid).then(function (k) { return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode(fid) }, k, bytes); })
      .then(function (ct) { return { iv: b64(iv), ct: new Uint8Array(ct) }; });
  }
  function openBytes(pid, fid, box) {
    const raw = keyring[pid || UNFILED];
    if (!raw) return Promise.reject(new Error('This file can no longer be opened: its patient was erased.'));
    return aesKey(raw).then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc.encode(fid) }, k, box.ct); });
  }
  function hex(buf) { return Array.from(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }

  /* Add a file. f: { patientId (or '' for unfiled), category, note, source: upload | camera | share | email | whatsapp } */
  function addFile(file, f) {
    if (file.size > FILE_MAX) return Promise.reject(new Error(file.name + ' is larger than 25 MB.'));
    const type = file.type || 'application/octet-stream';
    if (!FILE_TYPES.test(type)) return Promise.reject(new Error(file.name + ': only photos, PDFs, audio and video can be added.'));
    const u = currentUser(), id = L.uid('fil'), pid = f.patientId || null;
    return file.arrayBuffer().then(function (bytes) {
      return crypto.subtle.digest('SHA-256', bytes).then(function (digest) {
        const meta = { id: id, patientId: pid, name: String(file.name || 'file').slice(0, 160), type: type, size: file.size, sha256: hex(digest),
          category: f.category || 'Other', note: f.note || '', source: f.source || 'upload', addedBy: u ? u.id : '', addedAt: new Date().toISOString(), from: f.from || '' };
        const dup = state.attachments.find(function (a) { return a.sha256 === meta.sha256 && a.patientId === pid; });
        const store = REMOTE
          ? flush().then(function () { return fetch('api/files/' + id, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': type, 'X-TJS-Upload': '1' }, body: bytes }); })
            .then(function (res) { if (!res.ok) return res.json().catch(function () { return {}; }).then(function (d) { throw new Error(d.error || 'The server did not accept the file.'); }); })
          : sealBytes(pid, id, bytes).then(function (box) { return blobPut(id, box); });
        return store.then(function () {
          state.attachments.push(meta);
          audit('Added file', pid, meta.category + ' · ' + meta.type + (meta.source !== 'upload' ? ' · via ' + meta.source : ''));
          save();
          return Object.assign({ duplicate: !!dup }, meta);
        });
      });
    });
  }

  /* The file's contents as a Blob, for viewing or saving. */
  function openFile(id) {
    const meta = state.attachments.find(function (a) { return a.id === id; });
    if (!meta) return Promise.reject(new Error('File not found.'));
    audit('Opened file', meta.patientId, meta.category);
    if (REMOTE) {
      return fetch('api/files/' + id, { credentials: 'same-origin', cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('The server could not send this file.');
        return res.blob();
      });
    }
    return blobGet(id).then(function (box) {
      if (!box) throw new Error('This file is not on this device.');
      return openBytes(meta.patientId, id, box);
    }).then(function (bytes) { return new Blob([bytes], { type: meta.type }); });
  }

  /* File it under a patient (or move it to another one). Re-encrypted with that patient's key. */
  function fileTo(id, pid, category) {
    const meta = state.attachments.find(function (a) { return a.id === id; });
    if (!meta) return Promise.reject(new Error('File not found.'));
    const done = function () {
      meta.patientId = pid; if (category) meta.category = category;
      audit('Filed file', pid, meta.category);
      save();
      return meta;
    };
    if (REMOTE || meta.patientId === pid) return Promise.resolve(done());
    return blobGet(id).then(function (box) { return openBytes(meta.patientId, id, box); })
      .then(function (bytes) { return sealBytes(pid, id, bytes); })
      .then(function (box) { return blobPut(id, box); }).then(done);
  }

  function deleteFile(id) {
    const meta = state.attachments.find(function (a) { return a.id === id; });
    if (!meta) return Promise.resolve();
    state.attachments = state.attachments.filter(function (a) { return a.id !== id; });
    audit('Deleted file', meta.patientId, meta.category);
    save();
    return REMOTE ? Promise.resolve() : blobDel(id);
  }

  /* Remove stored files that no record points to any more (after an erasure, a restore or a clean start). */
  function sweepFiles() {
    if (REMOTE) return Promise.resolve(0);
    const keep = {};
    state.attachments.forEach(function (a) { keep[a.id] = true; });
    return blobKeys().then(function (ids) {
      const gone = (ids || []).filter(function (id) { return !keep[id]; });
      return Promise.all(gone.map(blobDel)).then(function () { return gone.length; });
    });
  }

  /* Files shared into TJS from another app (WhatsApp, Files, Gallery) wait in the offline worker's inbox. Move them in, encrypted. */
  function takeSharedFiles() {
    if (!window.indexedDB || REMOTE && !shadow) return Promise.resolve([]);
    return new Promise(function (resolve) {
      const req = indexedDB.open('tjs-incoming', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('items', { keyPath: 'id' }); };
      req.onerror = function () { resolve([]); };
      req.onsuccess = function () {
        const db = req.result, tx = db.transaction('items', 'readonly'), all = tx.objectStore('items').getAll();
        tx.oncomplete = function () { resolve({ db: db, items: all.result || [] }); };
      };
    }).then(function (r) {
      if (!r.items || !r.items.length) return [];
      return r.items.reduce(function (p, it) {
        return p.then(function (out) {
          const file = new File([it.blob], it.name, { type: it.type });
          return addFile(file, { patientId: '', source: 'share', note: it.text || '', category: 'Other' })
            .then(function (m) { out.push(m); return out; }, function (e) { out.push({ error: e.message, name: it.name }); return out; })
            .then(function (o) { r.db.transaction('items', 'readwrite').objectStore('items').delete(it.id); return o; });
        });
      }, Promise.resolve([]));
    });
  }

  /* ---------- inbox ---------- */

  function send(to, msg) {
    const from = currentUser();
    (Array.isArray(to) ? to : [to]).filter(Boolean).forEach(function (uid) {
      state.messages.push(Object.assign({ id: L.uid('msg'), to: uid, from: from ? from.id : '', at: new Date().toISOString(), read: false, kind: 'note', body: '', link: '' }, msg));
    });
    save();
  }

  /* ---------- departments ---------- */

  /* Run one of the pathway steps in logic.js (admitToDept, referToDept, respondToReferral, allotEpisode, closeEpisode) and deliver its messages. */
  function pathway(name) {
    const u = currentUser();
    const r = L[name].apply(null, [state].concat(Array.prototype.slice.call(arguments, 1), [u]));
    if (r.error) return r;
    (r.notes || []).forEach(function (n) {
      const to = (n.to || []).filter(function (id) { return id && id !== (u && u.id); });
      if (to.length) send(to, { kind: n.kind, patientId: n.patientId, link: n.link, subject: n.subject, body: n.body });
    });
    save();
    return r;
  }

  /* ---------- records ---------- */

  function byId(list) {
    const m = {};
    list.forEach(function (x) { m[x.id] = x; });
    return m;
  }

  function upsert(collection, item) {
    const list = state[collection];
    if (!item.id) item.id = L.uid(collection.slice(0, 3));
    const i = list.findIndex(function (x) { return x.id === item.id; });
    if (i >= 0) list[i] = item; else list.push(item);
    save();
    return item;
  }

  function remove(collection, id) {
    const gone = collection === 'patients' && state.patients.find(function (x) { return x.id === id; });
    state[collection] = state[collection].filter(function (x) { return x.id !== id; });
    if (collection === 'patients') {
      // Erasure covers every record linked to the person, including messages and consent records about them.
      ['messages', 'reminders', 'goals', 'appointments', 'logs', 'assessments', 'referrals', 'documents', 'consents', 'attachments', 'letters', 'episodes', 'devices', 'fittings', 'evaluations', 'intakes', 'diary'].forEach(function (k) {
        state[k] = state[k].filter(function (x) { return x.patientId !== id; });
      });
      // The access log keeps a pseudonymised trail (case code only), so what happened stays accountable after erasure.
      const code = gone && gone.caseCode || 'erased record';
      state.audit.forEach(function (e) {
        if (e.patientId !== id) return;
        e.patientId = null; e.target = code; e.erased = true;
        if (gone && gone.name && e.detail) e.detail = e.detail.split(gone.name).join(code);
      });
    }
    if (collection === 'goals') {
      state.appointments.forEach(function (a) { a.goalIds = (a.goalIds || []).filter(function (g) { return g !== id; }); });
    }
    if (collection === 'materials') {
      state.goals.forEach(function (g) { g.materialIds = (g.materialIds || []).filter(function (m) { return m !== id; }); });
      state.appointments.forEach(function (a) { a.extraMaterialIds = (a.extraMaterialIds || []).filter(function (m) { return m !== id; }); });
    }
    save();
  }

  function currentUser() {
    return state.users.find(function (u) { return u.id === state.settings.currentUserId; }) || null;
  }

  function audit(action, patientId, detail) {
    const u = currentUser();
    const p = patientId && state.patients.find(function (x) { return x.id === patientId; });
    state.audit.push({ id: L.uid('aud'), at: new Date().toISOString(), userId: u ? u.id : '', user: u ? u.name : '', action: action,
      patientId: patientId || null, target: p ? p.caseCode : '', detail: detail || '' });
    if (state.audit.length > AUDIT_MAX) state.audit.splice(0, state.audit.length - AUDIT_MAX);
    save();
  }

  /* Everything held about one person, for a subject access or portability request. */
  function patientRecord(pid) {
    const pick = function (k) { return state[k].filter(function (x) { return x.patientId === pid; }); };
    return {
      exportedAt: new Date().toISOString(),
      patient: state.patients.find(function (p) { return p.id === pid; }),
      assessments: pick('assessments'), referrals: pick('referrals'), goals: pick('goals'),
      appointments: pick('appointments'), sessionLogs: pick('logs'), documents: pick('documents'),
      evaluations: pick('evaluations'), devices: pick('devices'), preVisitHistory: pick('intakes'), symptomDiary: pick('diary'),
      accessLog: state.audit.filter(function (e) { return e.patientId === pid; })
    };
  }

  /* ---------- crypto-shredding: per-patient keys, backups, erasure ---------- */

  function aesKey(rawB64) { return crypto.subtle.importKey('raw', unb64(rawB64), 'AES-GCM', false, ['encrypt', 'decrypt']); }

  /*
   * Backup format v3: the whole file is encrypted with a backup password (AES-256-GCM, PBKDF2 key), so people,
   * messages and settings are not readable either. Inside, each patient's records are encrypted again with that
   * patient's own key (patient id bound as associated data). The patient keys are NOT included.
   */
  const BACKUP_ITERATIONS = 310000;
  function exportBackup(password) {
    if (!password || password.length < 10) return Promise.reject(new Error('Choose a backup password of at least 10 characters.'));
    return exportInner().then(function (inner) {
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      return passwordKey(password, salt).then(function (k) {
        return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode('tjs-backup') }, k, enc.encode(inner));
      }).then(function (ct) {
        return JSON.stringify({ format: 'tjs-backup', v: 3, createdAt: new Date().toISOString(),
          note: 'Encrypted backup. Opening it needs the backup password; each patient also needs their key from the key file or this device.',
          kdf: { name: 'PBKDF2-SHA256', iterations: BACKUP_ITERATIONS, salt: b64(salt) }, iv: b64(iv), ct: b64(new Uint8Array(ct)) });
      });
    });
  }
  function passwordKey(password, salt) {
    return crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: BACKUP_ITERATIONS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  /* The inside of a backup, for restoring and for the deletion test. */
  function openBackup(text, password) {
    const data = typeof text === 'string' ? JSON.parse(text) : text;
    if (data.format !== 'tjs-backup') return Promise.resolve(data);
    if (!password) return Promise.reject(Object.assign(new Error('This backup needs its backup password.'), { needsPassword: true }));
    return passwordKey(password, unb64(data.kdf.salt)).then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(data.iv), additionalData: enc.encode('tjs-backup') }, k, unb64(data.ct));
    }).then(function (pt) { return JSON.parse(dec.decode(pt)); }, function () { throw Object.assign(new Error('That backup password is not correct.'), { needsPassword: true }); });
  }
  function exportInner() {
    const split = L.splitForBackup(state);
    const ids = Object.keys(split.bundles);
    let added = false;
    ids.forEach(function (pid) { if (!keyring[pid]) { keyring[pid] = b64(crypto.getRandomValues(new Uint8Array(32))); added = true; } });
    return (added ? persistKeyring() : Promise.resolve()).then(function () {
      return Promise.all(ids.map(function (pid) {
        return aesKey(keyring[pid]).then(function (k) {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode(pid) }, k, enc.encode(JSON.stringify(split.bundles[pid])))
            .then(function (ct) { return { pid: pid, caseCode: split.bundles[pid].patient.caseCode, iv: b64(iv), ct: b64(new Uint8Array(ct)) }; });
        });
      }));
    }).then(function (patients) {
      const shared = Object.assign({}, split.shared, { settings: Object.assign({}, split.shared.settings, { currentUserId: '' }) });
      // Files go in as they are stored: already encrypted with their patient's key (not available on a clinic server, which backs them up itself).
      return (REMOTE ? Promise.resolve([]) : Promise.all(state.attachments.map(function (a) {
        return blobGet(a.id).then(function (box) { return box ? { id: a.id, iv: box.iv, ct: b64(new Uint8Array(box.ct)) } : null; });
      }))).then(function (files) {
        return JSON.stringify({ format: 'therapy-planner-backup', v: 2, createdAt: new Date().toISOString(),
          note: 'Each patient is encrypted with their own key. Keys are not in this file.', shared: shared, patients: patients, files: files.filter(Boolean), erased: erasedIds() });
      });
    });
  }

  function openBundle(b) {
    const raw = keyring[b.pid];
    if (!raw) return Promise.resolve(null); // key destroyed: crypto-shredded
    return aesKey(raw).then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(b.iv), additionalData: enc.encode(b.pid) }, k, unb64(b.ct));
    }).then(function (pt) { return JSON.parse(dec.decode(pt)); }, function () { return null; });
  }

  function importBackup(text, password) {
    const outer = JSON.parse(text);
    if (outer.format === 'therapy-planner-keys') return importKeyFile(outer);
    return openBackup(outer, password).then(restoreInner);
  }
  function restoreInner(data) {
    // Never bring back someone who was erased, whichever backup or key file is used.
    const erased = {};
    erasedIds().concat(data.erased || []).forEach(function (id) { erased[id] = true; });
    if (data.format !== 'therapy-planner-backup') {
      if (!data || !Array.isArray(data.patients) || !Array.isArray(data.goals)) throw new Error('Not a valid backup file');
      const receipts = state.deletionReceipts, session = state.settings.currentUserId;
      const skipped = data.patients.filter(function (p) { return erased[p.id]; }).map(function (p) { return p.caseCode; });
      state = migrate(Object.assign(blank(), data));
      Object.keys(erased).forEach(function (id) { if (state.patients.some(function (p) { return p.id === id; })) remove('patients', id); });
      state.deletionReceipts = mergeReceipts(receipts, state.deletionReceipts);
      state.settings.currentUserId = session;
      save();
      return { restored: state.patients.length, shredded: skipped, legacy: true };
    }
    const bundles = data.patients.filter(function (b) { return !erased[b.pid]; });
    return Promise.all(bundles.map(openBundle)).then(function (opened) {
      const receipts = state.deletionReceipts, session = state.settings.currentUserId;
      const ok = opened.filter(Boolean);
      state = migrate(Object.assign(blank(), L.mergeBundles(data.shared, ok)));
      state.deletionReceipts = mergeReceipts(receipts, state.deletionReceipts);
      state.settings.currentUserId = session;
      save();
      const known = {};
      state.attachments.forEach(function (a) { known[a.id] = true; });
      return Promise.all((data.files || []).filter(function (f) { return known[f.id]; }).map(function (f) { return blobPut(f.id, { iv: f.iv, ct: unb64(f.ct) }); }))
        .then(sweepFiles).then(function () { return opened; });
    }).then(function (opened) {
      return { restored: opened.filter(Boolean).length, shredded: data.patients.filter(function (b) { return erased[b.pid] || !opened[bundles.indexOf(b)]; }).map(function (b) { return b.caseCode; }) };
    });
  }

  function mergeReceipts(a, b) {
    const seen = {};
    return (a || []).concat(b || []).filter(function (r) { if (seen[r.id]) return false; seen[r.id] = true; return true; });
  }

  /* The key file is the disaster-recovery copy of the key ring. Keep it apart from backups. */
  function exportKeyFile() {
    const at = new Date().toISOString(), version = state.settings.keysetVersion || 0;
    state.settings.keyFileExports = (state.settings.keyFileExports || []).concat([{ at: at, version: version, pids: Object.keys(keyring) }]);
    save();
    return JSON.stringify({ format: 'therapy-planner-keys', v: 2, exportedAt: at, keysetVersion: version, erased: erasedIds(), keys: keyring });
  }
  function erasedIds() { return state.deletionReceipts.map(function (r) { return r.recordId; }).filter(function (x) { return x && x !== '*'; }); }
  function importKeyFile(data) {
    // A key file made before the latest erasure may still hold erased patients' keys.
    if ((data.keysetVersion || 0) < (state.settings.keysetVersion || 0)) {
      return Promise.reject(new Error('This key file is older than the latest erasure, so it may hold keys of erased patients. Use the newest key file.'));
    }
    const erased = {};
    erasedIds().concat(data.erased || []).forEach(function (id) { erased[id] = true; });
    let n = 0;
    Object.keys(data.keys || {}).forEach(function (pid) { if (!erased[pid] && !keyring[pid]) { keyring[pid] = data.keys[pid]; n++; } });
    return persistKeyring().then(function () { return { keysAdded: n, keysRefused: Object.keys(data.keys || {}).filter(function (pid) { return erased[pid]; }).length }; });
  }

  /* Erase a patient everywhere on this device and destroy their key, then issue a deletion receipt. */
  function erasePatient(pid, reason, by, isTest) {
    const p = state.patients.find(function (x) { return x.id === pid; });
    if (!p) return null;
    const counted = {};
    L.PATIENT_COLLECTIONS.forEach(function (k) { counted[k] = state[k].filter(function (x) { return x.patientId === pid; }).length; });
    const hadKey = !!keyring[pid];
    const inKeyFiles = (state.settings.keyFileExports || []).filter(function (x) { return (x.pids || []).indexOf(pid) >= 0; });
    remove('patients', pid);
    delete keyring[pid];
    persistKeyring();
    sweepFiles();
    const now = new Date();
    const u = currentUser();
    const receipt = {
      id: 'DR-' + now.toISOString().slice(0, 10).replace(/-/g, '') + '-' + b64(crypto.getRandomValues(new Uint8Array(3))).replace(/[^A-Za-z0-9]/g, 'x'),
      recordId: pid, caseCode: p.caseCode, erasedAt: now.toISOString(), erasedBy: by || (u ? u.name : 'System'), reason: reason,
      destroyed: ['Patient record', counted.goals + ' goals', counted.appointments + ' sessions', counted.logs + ' session logs',
        counted.assessments + ' assessments', counted.documents + ' documents', counted.messages + ' messages', counted.attachments + ' files'],
      keyDestroyed: !hadKey ? 'No backup had been made, so no key existed'
        : inKeyFiles.length ? 'Key destroyed on this device. ' + inKeyFiles.length + ' key file' + (inKeyFiles.length === 1 ? '' : 's') + ' made before this erasure (' +
          inKeyFiles.map(function (x) { return x.at.slice(0, 10); }).join(', ') + ') still hold the key: destroy them and make a new key file, or old backups stay readable'
        : 'Key destroyed. No key file held it, so earlier backups can no longer be read for this patient',
      keyFilesToDestroy: inKeyFiles.map(function (x) { return x.at; }),
      test: !!isTest
    };
    // Key files made before now may hold this key; a key file older than the latest erasure is refused on restore.
    state.settings.keysetVersion = (state.settings.keysetVersion || 0) + 1;
    state.deletionReceipts.push(receipt);
    audit(isTest ? 'Deletion test' : 'Erased record', null, p.caseCode + ' · receipt ' + receipt.id);
    return receipt;
  }

  /* Automatic retention rule: erase discharged records once the retention period has passed. */
  function runRetention(today) {
    const years = state.settings.retentionYears;
    const due = state.patients.filter(function (p) { return L.isPastRetention(p, years, today) && !p.legalHold; });
    const receipts = due.map(function (p) { return erasePatient(p.id, 'Retention period ended (' + years + ' years after discharge)', 'Automatic retention rule'); });
    state.settings.lastRetentionRun = today || L.todayISO();
    save();
    return receipts;
  }

  /* ---------- demo data ---------- */

  /*
   * The demo's other departments: a front desk, audiology with hearing aids and a cochlear implant, AVT, OT, PT,
   * behaviour therapy and three medical specialties, with referrals between departments at every stage.
   */
  function seedDepartments(s, t, pat, consentAll, msg) {
    s.departments = JSON.parse(JSON.stringify(L.DEFAULT_DEPARTMENTS)).concat([
      { id: 'dep_aud', name: 'Audiology', code: 'AUD', discipline: 'audiology', specialty: '', active: true },
      { id: 'dep_avt', name: 'Auditory-verbal therapy', code: 'AVT', discipline: 'avt', specialty: '', active: true },
      { id: 'dep_ot', name: 'Occupational therapy', code: 'OT', discipline: 'ot', specialty: '', active: true },
      { id: 'dep_pt', name: 'Physiotherapy', code: 'PT', discipline: 'pt', specialty: '', active: true },
      { id: 'dep_bt', name: 'Behaviour therapy', code: 'BT', discipline: 'bt', specialty: '', active: true },
      { id: 'dep_paed', name: 'Paediatrics', code: 'PAED', discipline: 'medical', specialty: 'paeds', active: true },
      { id: 'dep_neuro', name: 'Neurology', code: 'NEURO', discipline: 'medical', specialty: 'neuro', active: true },
      { id: 'dep_ent', name: 'ENT', code: 'ENT', discipline: 'medical', specialty: 'ent', active: true }
    ]);
    // Priya is the director now; speech therapy gets its own supervisor, who takes over her speech work.
    const dept = { u_sup: '', u_ther: 'dep_slt', u_diag: 'dep_dx', u_stu1: 'dep_slt', u_stu2: 'dep_slt' };
    s.users.forEach(function (u) { u.deptId = dept[u.id] != null ? dept[u.id] : ''; });
    const original = s.users.slice();
    s.users = [];
    const person = function (id, name, role, email, deptId, extra) {
      const old = original.find(function (u) { return u.id === id; });
      s.users.push(old ? Object.assign(old, { deptId: deptId }) : Object.assign({ id: id, name: name, role: role, email: email, deptId: deptId }, DEMO_PW, extra));
    };
    person('u_sup'); person('u_desk', 'Rina Desai', 'admin', 'rina@clinic.example', '');
    person('u_dxsup', 'Dr. Kavita Menon', 'supervisor', 'kavita@clinic.example', 'dep_dx'); person('u_diag', '', '', '', 'dep_dx'); person('u_dxstu', 'Riya Patel', 'student', 'riya@uni.example', 'dep_dx', { year: 'Year 4' });
    person('u_sltsup', 'Dr. Anita Desai', 'supervisor', 'anita@clinic.example', 'dep_slt'); person('u_ther', '', '', '', 'dep_slt'); person('u_stu1', '', '', '', 'dep_slt');
    person('u_audhead', 'Dr. Anjali Rao', 'supervisor', 'anjali@clinic.example', 'dep_aud'); person('u_aud', 'Kiran Das', 'therapist', 'kiran@clinic.example', 'dep_aud'); person('u_audstu', 'Nikhil Rao', 'student', 'nikhil@uni.example', 'dep_aud', { year: 'Year 3' });
    person('u_avtsup', 'Dr. Sunita Nair', 'supervisor', 'sunita@clinic.example', 'dep_avt'); person('u_avt', 'Lakshmi Iyer', 'therapist', 'lakshmi@clinic.example', 'dep_avt'); person('u_avtstu', 'Divya Menon', 'student', 'divya@uni.example', 'dep_avt', { year: 'Year 3' });
    person('u_otsup', 'Dr. Rohan Kapoor', 'supervisor', 'rohan@clinic.example', 'dep_ot'); person('u_ot', 'Neha Joshi', 'therapist', 'neha@clinic.example', 'dep_ot'); person('u_otstu', 'Sara Thomas', 'student', 'sara@uni.example', 'dep_ot', { year: 'Year 4' });
    person('u_ptsup', 'Dr. Manoj Reddy', 'supervisor', 'manoj@clinic.example', 'dep_pt'); person('u_pt', 'Arjun Pillai', 'therapist', 'arjun@clinic.example', 'dep_pt'); person('u_ptstu', 'Kabir Singh', 'student', 'kabir@uni.example', 'dep_pt', { year: 'Year 3' });
    person('u_btsup', 'Dr. Leela Fernandes', 'supervisor', 'leela@clinic.example', 'dep_bt'); person('u_bt', 'Farah Siddiqui', 'therapist', 'farah@clinic.example', 'dep_bt'); person('u_btstu', 'Ananya Bose', 'student', 'ananyab@uni.example', 'dep_bt', { year: 'Year 4' });
    person('u_paedhead', 'Dr. Suresh Iyer', 'supervisor', 'suresh.iyer@clinic.example', 'dep_paed'); person('u_paed', 'Dr. Vikram Shah', 'therapist', 'vikram@clinic.example', 'dep_paed');
    person('u_neurohead', 'Dr. Asha Varma', 'supervisor', 'asha@clinic.example', 'dep_neuro'); person('u_neuro', 'Dr. Meera Krishnan', 'therapist', 'meera@clinic.example', 'dep_neuro');
    person('u_enthead', 'Dr. Prakash Rao', 'supervisor', 'prakash@clinic.example', 'dep_ent'); person('u_ent', 'Dr. Rahul Bose', 'therapist', 'rahul@clinic.example', 'dep_ent');
    // Speech work that was Priya's goes to the speech therapy supervisor.
    s.patients.forEach(function (p) { if (p.supervisorId === 'u_sup') p.supervisorId = 'u_sltsup'; });
    s.documents.forEach(function (d) { if (d.reviewerId === 'u_sup') d.reviewerId = 'u_sltsup'; (d.history || []).forEach(function (h) { if (h.by === 'u_sup') h.by = 'u_sltsup'; }); });
    s.messages.forEach(function (m) { if (m.to === 'u_sup') m.to = m.kind === 'referral' && /Urgent/.test(m.subject) ? 'u_sltsup' : 'u_sltsup'; if (m.from === 'u_sup') m.from = 'u_sltsup'; });
    s.settings.therapistName = 'Dr. Anita Desai';
    const U = function (id) { return s.users.find(function (u) { return u.id === id; }); };

    // Patients who came to these departments (not to speech).
    const reg = { status: 'registered', assessedBy: '', assignedTo: '', referredAt: '', sessionsAllotted: 0 };
    pat('p_kavya', 'Kavya Rao', 3, 'Child', 'Hearing loss', 'Bilateral moderate sensorineural hearing loss; failed newborn screen', 'Mrs. Rao', 'rao.family@example.com', Object.assign({ registeredAt: L.addDays(t, -40) + 'T09:00:00.000Z' }, reg));
    pat('p_arjun', 'Arjun Menon', 5, 'Child', 'Hearing loss', 'Profound SNHL; right cochlear implant', 'Mr. Menon', 'menon.home@example.com', Object.assign({ registeredAt: L.addDays(t, -90) + 'T09:00:00.000Z' }, reg));
    pat('p_zara', 'Zara Ali', 7, 'Child', 'Autism', 'Autism; meltdowns at transitions; handwriting difficulty', 'Ms. Ali', 'ali.family@example.com', Object.assign({ registeredAt: L.addDays(t, -30) + 'T09:00:00.000Z' }, reg));
    pat('p_dev', 'Dev Sharma', 2, 'Child', 'Developmental delay', 'Global developmental delay; not yet walking', 'Mrs. Sharma', 'sharma.home@example.com', Object.assign({ registeredAt: L.addDays(t, -12) + 'T09:00:00.000Z' }, reg));
    pat('p_suresh', 'Suresh Kumar', 58, 'Adult', 'Stroke', 'Left MCA stroke 6 weeks ago; right hemiparesis', '', 's.kumar@example.com', Object.assign({ registeredAt: L.addDays(t, -20) + 'T09:00:00.000Z' }, reg));
    pat('p_ananya', 'Ananya Gupta', 6, 'Child', 'Glue ear', 'Recurrent otitis media with effusion; snoring', 'Mr. Gupta', 'gupta.family@example.com', Object.assign({ registeredAt: L.addDays(t, -3) + 'T09:00:00.000Z' }, reg));
    pat('p_ishaan', 'Ishaan Verma', 4, 'Child', 'Hearing loss', 'Failed school hearing screen', 'Mrs. Verma', 'verma.home@example.com', Object.assign({ registeredAt: L.todayISO() + 'T08:40:00.000Z' }, reg));

    const open = function (pid, deptId, source, who, by, reason, daysAgo) {
      const r = L.admitToDept(s, { patientId: pid, deptId: deptId, source: source, priority: 'Routine', reason: reason }, U(by));
      r.episode.openedAt = L.addDays(t, -daysAgo);
      if (who) { L.allotEpisode(s, r.episode.id, U(who), U(by)); r.episode.allottedAt = L.addDays(t, -daysAgo + 2); }
      return r.episode;
    };
    open('p_kavya', 'dep_aud', 'intake', 'u_aud', 'u_desk', 'Failed newborn hearing screen; confirm and fit', 40);
    open('p_kavya', 'dep_avt', 'referral', 'u_avt', 'u_audhead', 'Listening and spoken language after hearing aid fitting', 30);
    open('p_arjun', 'dep_aud', 'direct', 'u_aud', 'u_audhead', 'Cochlear implant follow-up and mapping', 90);
    open('p_arjun', 'dep_avt', 'referral', 'u_avtstu', 'u_avtsup', 'AVT after implant switch-on', 80);
    open('p_zara', 'dep_bt', 'intake', 'u_bt', 'u_desk', 'Meltdowns at transitions at school and home', 30);
    open('p_zara', 'dep_ot', 'referral', 'u_otstu', 'u_otsup', 'Handwriting and sensory regulation', 20);
    open('p_dev', 'dep_paed', 'intake', 'u_paed', 'u_desk', 'Developmental review; not walking at 2', 12);
    open('p_suresh', 'dep_neuro', 'intake', 'u_neuro', 'u_desk', 'Stroke follow-up', 20);
    open('p_ananya', 'dep_ent', 'intake', 'u_ent', 'u_desk', 'Snoring and glue ear', 3);
    open('p_ishaan', 'dep_aud', 'intake', '', 'u_desk', 'Failed school hearing screen', 0);
    // Noah (speech therapy, autism) is also followed by Paediatrics: speech therapy sees the paediatrician's report and plan, read only.
    L.legacyEpisodes(s.patients.find(function (p) { return p.id === 'p_noah'; }), s.episodes).forEach(function (e) { s.episodes.push(e); });
    open('p_noah', 'dep_paed', 'referral', 'u_paed', 'u_paedhead', 'Developmental paediatric review: autism, sleep and restricted diet', 45);

    // Referrals between departments, in every state.
    const refer = function (pid, to, from, reason, priority, daysAgo) {
      const r = L.referToDept(s, { patientId: pid, toDeptId: to, reason: reason, priority: priority }, U(from));
      r.referral.at = L.addDays(t, -daysAgo); r.episode.openedAt = r.referral.at;
      r.notes.forEach(function (n) { n.to.forEach(function (to2) { msg(to2, from, daysAgo, n.subject, n.body, n.link, 'referral', { patientId: pid }); }); });
      return r.referral;
    };
    refer('p_arjun', 'dep_slt', 'u_avt', 'Speech sound errors persist despite good listening; please assess articulation.', 'Routine', 2);
    refer('p_dev', 'dep_pt', 'u_paed', 'Not walking at 24 months; low tone. Gross motor assessment and programme.', 'Soon', 1);
    refer('p_ananya', 'dep_aud', 'u_ent', 'Hearing test and tympanometry before deciding on grommets.', 'Soon', 0);
    const accepted = refer('p_suresh', 'dep_pt', 'u_neuro', 'Right hemiparesis; mobility and falls risk.', 'Soon', 8);
    L.respondToReferral(s, accepted.id, true, '', U('u_ptsup'));
    const declined = refer('p_zara', 'dep_aud', 'u_bt', 'Covers ears in class; hearing check?', 'Routine', 15);
    L.respondToReferral(s, declined.id, false, 'Hearing screened normal at school last month. Sound sensitivity fits OT sensory work; referred there instead.', U('u_audhead'));
    // New patients asked for but not registered yet: an outside referrer (entered by the front desk) and the director.
    const ext = L.requestNewPatient(s, { name: 'Rohan Mehta', ageGroup: 'Child', contact: 'mehta.family@example.com', guardian: 'Mrs. Mehta', toDeptId: 'dep_aud', priority: 'Soon',
      reason: 'Failed hearing screen at school; speech unclear.', outsideName: 'Dr. Kapoor, City Children\u2019s Hospital' }, U('u_desk'));
    ext.notes.forEach(function (n) { n.to.forEach(function (to) { msg(to, 'u_desk', 0, n.subject, n.body, n.link, 'referral', { patientId: ext.patient.id }); }); });
    const dir = L.requestNewPatient(s, { name: 'Tara Singh', ageGroup: 'Child', contact: 'singh.home@example.com', guardian: 'Mr. Singh', toDeptId: 'dep_ot', priority: 'Routine',
      reason: 'Family asked the director for an OT assessment: handwriting and dressing.' }, U('u_sup'));
    dir.notes.forEach(function (n) { n.to.forEach(function (to) { msg(to, 'u_sup', 0, n.subject, n.body, n.link, 'referral', { patientId: dir.patient.id }); }); });

    // Evaluations.
    const ev = function (id, pid, deptId, tpl, by, daysAgo, data, status) {
      s.evaluations.push({ id: id, patientId: pid, deptId: deptId, template: tpl, date: L.addDays(t, -daysAgo), assessorId: by, status: status || 'completed', data: data, createdAt: L.addDays(t, -daysAgo) + 'T10:00:00.000Z' });
    };
    const ag = function (r, l, rb, lb) {
      const F = [250, 500, 1000, 2000, 3000, 4000, 6000, 8000], B = [500, 1000, 2000, 4000];
      const side = function (air, bone) { const o = { air: {}, bone: {}, nr: {} }; F.forEach(function (f, i) { if (air[i] === 'NR') o.nr[f] = true; else if (air[i] != null) o.air[f] = air[i]; }); B.forEach(function (f, i) { if (bone && bone[i] != null) o.bone[f] = bone[i]; }); return o; };
      return { R: side(r, rb), L: side(l, lb) };
    };
    ev('ev_kavya_pta', 'p_kavya', 'dep_aud', 'aud-pta', 'u_aud', 38, { reliability: 'Fair', method: 'Visual reinforcement (VRA)', transducer: 'Insert earphones', masking: false,
      audiogram: ag([40, 45, 50, 55, 60, 60, 65, 65], [35, 40, 50, 55, 55, 60, 65, 70], [45, 50, 55, 60], [40, 50, 55, 60]),
      srt: { R: 50, L: 45 }, wrs: { R: 84, L: 88 }, wrsLevel: { R: 85, L: 80 }, mcl: { R: 80, L: 75 }, ucl: { R: 105, L: 100 },
      lossType: { R: 'Sensorineural', L: 'Sensorineural' }, impression: 'Bilateral moderate sensorineural hearing loss, sloping. Candidate for bilateral hearing aids.', plan: 'Earmould impressions today; fit in two weeks; refer to AVT.' });
    ev('ev_kavya_tymp', 'p_kavya', 'dep_aud', 'aud-tymp', 'u_aud', 38, { probe: '1000 Hz', type: { R: 'A', L: 'A' }, ecv: { R: 0.6, L: 0.65 }, pressure: { R: -10, L: 0 }, compliance: { R: 0.5, L: 0.55 }, reflexes: { R: 'Absent', L: 'Absent' }, notes: 'Normal middle ear function.' });
    ev('ev_arjun_pta', 'p_arjun', 'dep_aud', 'aud-pta', 'u_aud', 10, { reliability: 'Good', method: 'Play audiometry', transducer: 'Sound field', masking: false,
      audiogram: ag([25, 25, 25, 30, 30, 30, 35, 40], [95, 100, 'NR', 'NR', 'NR', 'NR', 'NR', 'NR']), lossType: { R: 'Not tested', L: 'Sensorineural' },
      impression: 'Right: aided with cochlear implant, 25–40 dB in sound field. Left: profound, no response from 1 kHz.', plan: 'Discuss second implant at team meeting.' });
    ev('ev_zara_fba', 'p_zara', 'dep_bt', 'bt-eval', 'u_bt', 25, { targets: [['Meltdown', 'Drops to floor, screams > 30 s', '3', '5–15 min', 'High'], ['Elopement', 'Leaves classroom without permission', '1', '', 'Medium']],
      abc: 'Most episodes at transitions from preferred activities (tablet, drawing) to non-preferred tasks; calms with visual timer and a choice.', settings: 'Classroom, home, clinic', function: 'Escape / avoidance',
      replacement: 'Ask for "two more minutes" with a card; use a first–then board.', strategies: 'Visual schedule; 2-minute warnings with timer; offer choices; reinforce calm transitions.', measure: 'Daily frequency chart from school and home' });
    ev('ev_dev_paeds', 'p_dev', 'dep_paed', 'med-paeds', 'u_paed', 10, { milestones: [['Gross motor', '12', 'Yes'], ['Fine motor', '16', 'Yes'], ['Language', '14', 'Yes'], ['Social', '18', ''], ['Self-care', '15', '']],
      screen: 'ASQ-3: below cut-off in gross motor and communication', impression: 'Global developmental delay with hypotonia. Bloods and hearing test ordered; refer to physiotherapy.' }, 'draft');
    ev('ev_noah_consult', 'p_noah', 'dep_paed', 'med-consult', 'u_paed', 42, { complaint: 'Autism diagnosed at 4. Poor sleep (wakes 2–3 times a night) and eats only six foods.',
      history: 'Sleep onset after 23:00 most nights; screen use until bedtime. Diet: rice, curd, biscuits, banana, plain dosa, milk.', past: 'Term birth. First words at 2 years. No seizures.',
      meds: 'None', allergies: 'None known', family: 'Cousin with autism', weight: 21.5, height: 120, hc: 52, exam: 'Well child. Growth on the 25th centile. No dysmorphic features. Neurological examination normal.',
      impression: 'Autism spectrum disorder with behavioural insomnia of childhood and selective eating.',
      investigations: [['Iron studies and ferritin', 'Restricted diet; restless sleep', 'Ferritin 14 ng/mL (low)'], ['Vitamin D', 'Restricted diet', '18 ng/mL (insufficient)'], ['', '', '']],
      plan: 'Iron and vitamin D supplements for 3 months. Sleep routine: no screens after 19:30, bedtime 21:00, visual bedtime schedule. Refer to OT for feeding if no change in 3 months. Speech therapy to continue social communication goals.',
      review: L.addDays(t, 21) });
    ev('ev_noah_dev', 'p_noah', 'dep_paed', 'med-paeds', 'u_paed', 42, { milestones: [['Gross motor', '84', ''], ['Fine motor', '72', 'Yes'], ['Language', '54', 'Yes'], ['Social', '42', 'Yes'], ['Self-care', '66', '']],
      screen: 'Vineland-3: adaptive behaviour composite 72', impression: 'Social and language skills well below age; motor skills near age level.' });
    ev('ev_suresh_neuro', 'p_suresh', 'dep_neuro', 'med-neuro', 'u_neuro', 18, { cranial: 'Right lower facial weakness', motor: 'Right arm 3/5, leg 4/5; tone increased; brisk reflexes on the right', sensory: 'Intact',
      coordination: 'Unable to walk unaided', seizures: 'None', eeg: 'MRI: left MCA territory infarct', impression: 'Left MCA stroke with right hemiparesis and expressive aphasia. Secondary prevention; PT and speech therapy.' });

    // Devices and fittings.
    const dev = function (id, pid, type, side, maker, model, serial, fittedDaysAgo, warrantyDays, programs) {
      s.devices.push({ id: id, patientId: pid, deptId: 'dep_aud', type: type, side: side, maker: maker, model: model, serial: serial, firmware: type === 'ci' ? '2.1' : '5.1',
        fittedAt: L.addDays(t, -fittedDaysAgo), warrantyTo: L.addDays(t, warrantyDays), programs: programs, status: 'active', notes: '' });
    };
    const fit = function (id, did, pid, daysAgo, kind, notes, data, source) {
      s.fittings.push({ id: id, deviceId: did, patientId: pid, at: L.addDays(t, -daysAgo), kind: kind, by: 'u_aud', notes: notes, data: data || {}, source: source || 'manual' });
    };
    dev('dev_kavya_r', 'p_kavya', 'hearing-aid', 'Right', 'Phonak', 'Sky Lumity L90-PR', 'PH-4471203', 24, 1071, ['AutoSense Sky OS', 'Roger']);
    dev('dev_kavya_l', 'p_kavya', 'hearing-aid', 'Left', 'Phonak', 'Sky Lumity L90-PR', 'PH-4471204', 24, 1071, ['AutoSense Sky OS', 'Roger']);
    fit('fit_k1', 'dev_kavya_r', 'p_kavya', 24, 'fit', 'First fit to DSL v5 child targets; verified with RECD.', { rem: true });
    fit('fit_k2', 'dev_kavya_l', 'p_kavya', 24, 'fit', 'First fit to DSL v5 child targets; verified with RECD.', { rem: true });
    fit('fit_k3', 'dev_kavya_r', 'p_kavya', 6, 'fine-tune', 'Phonak Target – data logging 9 h/day; +2 dB at 2–4 kHz.', {}, 'bridge');
    dev('dev_arjun_ci', 'p_arjun', 'ci', 'Right', 'Cochlear', 'Nucleus 8 (CP1110), CI622 implant', 'CI-1180342', 300, 40, ['Everyday', 'Noise', 'Music']);
    dev('dev_arjun_roger', 'p_arjun', 'remote-mic', 'Both', 'Phonak', 'Roger Touchscreen Mic', 'RG-77812', 200, 500, []);
    const el = function (shift) { return Array.from({ length: 22 }, function (x, i) { return { n: i + 1, t: 95 + i * 2 + shift, c: 165 + i * 2 + shift, z: Math.round((5.5 + (i % 6) * 0.4) * 10) / 10, on: i !== 21 }; }); };
    fit('fit_a1', 'dev_arjun_ci', 'p_arjun', 300, 'activation', 'Switch-on. Comfortable at all electrodes; E22 deactivated (extracochlear).', { electrodes: el(-8) });
    fit('fit_a2', 'dev_arjun_ci', 'p_arjun', 200, 'mapping', 'Levels stable; added Noise program.', { electrodes: el(-3) });
    fit('fit_a3', 'dev_arjun_ci', 'p_arjun', 190, 'mapping', 'Custom Sound Pro – C levels +5 CL; good sound quality.', { electrodes: el(0) }, 'bridge');

    // Department sessions today and this week.
    const appt = function (id, pid, date, time, who, deptId, duration, room, reason) {
      s.appointments.push({ id: id, patientId: pid, date: date, time: time, duration: duration || 45, room: room || '', goalIds: [], extraMaterialIds: [], status: 'scheduled', notes: '', reschedules: [], observers: [], clinicianId: who, deptId: deptId, reason: reason || undefined });
    };
    appt('a_kavya_avt', 'p_kavya', t, '10:00', 'u_avt', 'dep_avt', 60, 'AVT room');
    appt('a_arjun_map', 'p_arjun', t, '11:30', 'u_aud', 'dep_aud', 60, 'Booth 1', 'Implant mapping');
    appt('a_zara_bt', 'p_zara', t, '15:00', 'u_bt', 'dep_bt', 45, 'Room 4');
    appt('a_zara_ot', 'p_zara', L.addDays(t, 1), '10:00', 'u_otstu', 'dep_ot', 45, 'OT gym');
    appt('a_arjun_avt', 'p_arjun', t, '14:00', 'u_avtstu', 'dep_avt', 60, 'AVT room');
    appt('a_dev_paed', 'p_dev', t, '12:00', 'u_paed', 'dep_paed', 20, 'Clinic 1', 'Review');
    appt('a_ananya_ent', 'p_ananya', t, '16:00', 'u_ent', 'dep_ent', 20, 'Clinic 3', 'Hearing test results; grommets?');
    appt('a_noah_paed', 'p_noah', L.addDays(t, 21), '11:00', 'u_paed', 'dep_paed', 20, 'Clinic 1');
    appt('a_suresh_neuro', 'p_suresh', L.addDays(t, 2), '09:30', 'u_neuro', 'dep_neuro', 20, 'Clinic 2');

    // Goals in their own disciplines.
    const goal = function (id, pid, area, title, measurable) {
      s.goals.push({ id: id, patientId: pid, area: area, title: title, specific: title, measurable: measurable, achievable: 'Building on current skills', relevant: 'Agreed with the family',
        timeBound: L.addDays(t, 84), targetAccuracy: 80, status: 'active', materialIds: [], createdAt: L.addDays(t, -20) });
    };
    goal('g_kavya1', 'p_kavya', 'Auditory skills', 'Identify the Ling six sounds through listening alone', '6 of 6 sounds at 1 m in 3 sessions');
    goal('g_zara1', 'p_zara', 'Replacement skill', 'Use a "two more minutes" card at transitions', '80% of transitions without a meltdown for 2 weeks');
    goal('g_zara2', 'p_zara', 'Handwriting', 'Form lower-case letters on the line', '20 of 26 letters legible');
    goal('g_noah_sleep', 'p_noah', 'Monitoring', 'Asleep by 21:30 on most nights', '5 of 7 nights on the family\u2019s sleep diary for 4 weeks');
    goal('g_noah_iron', 'p_noah', 'Medication', 'Take iron and vitamin D supplements daily', 'Ferritin above 30 ng/mL at the 3-month blood test');
    s.goals.filter(function (g) { return g.patientId === 'p_noah' && g.area !== 'Pragmatics'; }).forEach(function (g) { g.deptId = 'dep_paed'; });
    s.appointments.find(function (x) { return x.id === 'a_kavya_avt'; }).goalIds = ['g_kavya1'];
    s.appointments.find(function (x) { return x.id === 'a_zara_bt'; }).goalIds = ['g_zara1'];
    s.appointments.find(function (x) { return x.id === 'a_zara_ot'; }).goalIds = ['g_zara2'];

    // Each department keeps its own materials (the speech ones above are Speech therapy's).
    const kit = function (deptId, items) { items.forEach(function (x, i) { s.materials.push({ id: 'm_' + deptId.slice(4) + '_' + i, name: x[0], category: x[1], location: x[2], deptId: deptId }); }); };
    kit('dep_dx', [['CELF-5 test kit', 'Test equipment', 'Assessment cupboard'], ['DEAP articulation & phonology kit', 'Test equipment', 'Assessment cupboard'], ['WAB-R', 'Test equipment', 'Assessment cupboard'], ['Oral motor examination kit', 'Tools', 'Room 5 drawer']]);
    kit('dep_aud', [['Otoscope and specula', 'Tools', 'Booth 1'], ['Probe tips (assorted)', 'Batteries & spares', 'Booth 1 drawer'], ['Hearing aid batteries 312 and 13', 'Batteries & spares', 'Front cabinet'], ['Stethoclip and dry-aid kit', 'Tools', 'Fitting room'], ['Earmould impression kit', 'Tools', 'Fitting room']]);
    kit('dep_avt', [['Learning to Listen sound toys', 'Toys', 'AVT room shelf 1'], ['Ling six-sound picture cards', 'Cards', 'AVT room shelf 1'], ['Acoustic hoop', 'Tools', 'AVT room']]);
    kit('dep_ot', [['Theraputty (graded)', 'Tools', 'OT gym shelf A'], ['Pencil grips and slant board', 'Tools', 'OT gym shelf B'], ['Sensory brushes and weighted lap pad', 'Sensory kit', 'Sensory room'], ['Handwriting without Tears workbooks', 'Worksheets', 'OT office']]);
    kit('dep_pt', [['Therapy ball 65 cm', 'Tools', 'PT gym'], ['Balance beam and wobble board', 'Tools', 'PT gym'], ['Ankle weights 0.5–2 kg', 'Tools', 'PT gym rack'], ['Paediatric walker', 'Splints & aids', 'PT store']]);
    kit('dep_bt', [['Visual timer', 'Tools', 'Room 4'], ['First–then boards', 'Cards', 'Room 4 shelf'], ['Token economy boards', 'Reinforcers', 'Room 4 shelf']]);
    kit('dep_paed', [['Growth charts (WHO 0–5, IAP 5–18)', 'Tools', 'Clinic 1'], ['Infantometer and scales', 'Tools', 'Clinic 1']]);
    kit('dep_neuro', [['Tendon hammer and tuning fork 128 Hz', 'Tools', 'Clinic 2'], ['Monofilament set', 'Tools', 'Clinic 2']]);
    kit('dep_ent', [['Otoscope and tuning fork 512 Hz', 'Tools', 'Clinic 3'], ['Nasendoscope', 'Tools', 'Clinic 3 cabinet']]);

    // Leave inside departments: a clinician asks their supervisor; a supervisor asks the director.
    s.leave.push({ id: 'lv_kiran', userId: 'u_aud', from: L.addDays(t, 3), to: L.addDays(t, 4), reason: 'Training course', note: 'Cochlear mapping workshop', status: 'requested', createdAt: new Date().toISOString(), apptIds: [] });
    s.leave.push({ id: 'lv_anjali', userId: 'u_audhead', from: L.addDays(t, 10), to: L.addDays(t, 12), reason: 'Conference', note: 'National audiology conference', status: 'requested', createdAt: new Date().toISOString(), apptIds: [] });
    s.leave.push({ id: 'lv_neha', userId: 'u_ot', from: L.addDays(t, 1), to: L.addDays(t, 1), reason: 'Sick leave', note: '', status: 'requested', createdAt: new Date().toISOString(), apptIds: [] });
    msg('u_audhead', 'u_aud', 0, 'Leave request – Kiran Das', 'Training course. No sessions need cover yet.', '#/leave', 'leave');
    msg('u_sup', 'u_audhead', 0, 'Leave request – Dr. Anjali Rao', 'Conference, three days.', '#/leave', 'leave');
    msg('u_otsup', 'u_ot', 0, 'Leave request – Neha Joshi', 'Sick leave tomorrow.', '#/leave', 'leave');

    // Students' work waiting for their supervisor.
    const work = function (id, pid, author, reviewer, fields, deptId) {
      s.documents.push({ id: id, type: 'session-report', patientId: pid, authorId: author, reviewerId: reviewer, deptId: deptId, appointmentId: null, status: 'submitted', fields: fields,
        createdAt: L.addDays(t, -1), submittedAt: new Date(Date.now() - 864e5).toISOString(), history: [] });
      msg(reviewer, author, 1, 'Session report submitted – ' + s.patients.find(function (p) { return p.id === pid; }).caseCode, 'Ready for your review.', '#/doc/' + id, 'submitted', { patientId: pid });
    };
    work('d_zara_ot', 'p_zara', 'u_otstu', 'u_otsup', { subjective: 'Zara came in calm with her visual schedule.', objective: 'Formed 14 of 26 lower-case letters on the line; used the slant board for 10 minutes.', assessment: 'Better letter sizing with the slant board.', plan: 'Add a pencil grip trial next session.' }, 'dep_ot');
    work('d_arjun_avt', 'p_arjun', 'u_avtstu', 'u_avtsup', { device: 'Ling six: detected 6/6, identified 5/6 (missed /s/) at 1 m. Processor worn all day at school.', performance: 'Audition: identifies 3 animal sounds from a closed set of 4. Language: follows 2-step directions in quiet.',
      parent: 'Mother led the second activity with prompts; good wait time.', plan: 'Listening games with the /s/ and /sh/ contrast; send home the sound-object list.' }, 'dep_avt');

    // One student per department: Tom's speech cases and coursework go to Aisha.
    const json = JSON.stringify({ patients: s.patients, referrals: s.referrals, appointments: s.appointments, documents: s.documents, messages: s.messages, leave: s.leave, episodes: s.episodes })
      .replace(/"u_stu2"/g, '"u_stu1"').replace(/Tom Becker/g, 'Aisha Khan');
    Object.assign(s, JSON.parse(json));
    s.users = s.users.filter(function (u) { return u.id !== 'u_stu2'; });
    s.leave.forEach(function (l) { if (l.id === 'lv_tom') { l.status = 'approved'; l.answeredBy = 'u_sltsup'; } });
    s.leave.forEach(function (l) { if (l.id === 'lv_tom') l.note = 'Approved by Dr. Anita Desai'; });

    // Fees per department (rupees), and eight months of past sessions so the reports have something to show.
    const fee = function (deptId, list) { list.forEach(function (x, i) { s.services.push({ id: 'svc_' + deptId.slice(4) + '_' + i, deptId: deptId, name: x[0], minutes: x[1], price: x[2], active: true }); }); };
    fee('dep_dx', [['Speech & language assessment', 60, 2500], ['Re-assessment', 45, 1800]]);
    fee('dep_slt', [['Therapy session', 45, 1200], ['Short therapy session', 30, 900]]);
    fee('dep_aud', [['Hearing test (PTA)', 30, 800], ['Tympanometry', 15, 400], ['OAE screen', 15, 500], ['ABR', 90, 3500], ['Hearing aid fitting', 60, 2500], ['Implant mapping', 60, 3000]]);
    fee('dep_avt', [['AVT session', 60, 1500]]);
    fee('dep_ot', [['OT session', 45, 1200], ['Sensory assessment', 60, 2000]]);
    fee('dep_pt', [['Physio session', 45, 1000], ['Physio assessment', 60, 1500]]);
    fee('dep_bt', [['Behaviour session', 60, 1400], ['Functional behaviour assessment', 90, 3000]]);
    fee('dep_paed', [['Consultation', 20, 800]]);
    fee('dep_neuro', [['Consultation', 20, 1200]]);
    fee('dep_ent', [['Consultation', 20, 1000]]);
    let seedN = 7;
    const rnd = function () { seedN = (seedN * 9301 + 49297) % 233280; return seedN / 233280; };
    const history = [
      ['dep_slt', ['p_ava', 'p_isla', 'p_leo', 'p_maya', 'p_rob', 'p_noah'], 'u_ther', 22], ['dep_dx', ['p_grace', 'p_ethan', 'p_rob'], 'u_diag', 6],
      ['dep_aud', ['p_kavya', 'p_arjun'], 'u_aud', 10], ['dep_avt', ['p_kavya', 'p_arjun'], 'u_avt', 12], ['dep_ot', ['p_zara'], 'u_ot', 6], ['dep_bt', ['p_zara'], 'u_bt', 7],
      ['dep_pt', ['p_suresh'], 'u_pt', 3], ['dep_paed', ['p_dev'], 'u_paed', 3], ['dep_neuro', ['p_suresh'], 'u_neuro', 3], ['dep_ent', ['p_ananya'], 'u_ent', 2]
    ];
    let hn = 0;
    // When each patient started with a department: sessions before that went to patients already discharged.
    const startOf = function (pid, deptId) {
      const ep = s.episodes.find(function (e) { return e.patientId === pid && e.deptId === deptId; });
      const p = s.patients.find(function (x) { return x.id === pid; }) || {};
      return String((ep && ep.openedAt) || p.referredAt || p.registeredAt || t).slice(0, 10);
    };
    // A course of care is about 16 sessions: older sessions belong to a rotating set of patients already discharged.
    const PAST = ['Kabir Malhotra', 'Meera Pillai', 'Rajesh Nair', 'Anika Shetty', 'Vihaan Gupta', 'Aarav Joshi', 'Lakshmi Rao', 'Ishita Das', 'Gopal Menon', 'Riya Kapoor',
      'Siddharth Jain', 'Pooja Reddy', 'Nandini Iyer', 'Rahul Bhat', 'Sneha Kulkarni', 'Arnav Saxena', 'Diya Chatterjee', 'Kunal Verma', 'Tanvi Hegde', 'Yash Agarwal',
      'Aditi Sen', 'Manav Kohli', 'Shreya Pandey', 'Omkar Patil', 'Nisha Thomas', 'Rohit Dutta', 'Kiara Fernandes', 'Varun Shenoy', 'Ira Mukherjee', 'Dhruv Bansal'];
    const ADULT = { dep_aud: true, dep_pt: true, dep_neuro: true };
    const COND = { dep_slt: 'Speech sound disorder', dep_dx: 'Language delay', dep_aud: 'Hearing loss', dep_avt: 'Hearing loss', dep_ot: 'Developmental coordination disorder', dep_bt: 'Autism',
      dep_pt: 'Knee replacement', dep_paed: 'Developmental delay', dep_neuro: 'Epilepsy', dep_ent: 'Glue ear' };
    const past = {}, pastUsed = {};
    let pastN = 0;
    const pastPatient = function (deptId, who) {
      let id = past[deptId];
      if (!id || pastUsed[id] >= 16) {
        id = 'p_past_' + (pastN + 1);
        const name = PAST[pastN % PAST.length], adult = !!ADULT[deptId];
        pastN++;
        pat(id, name, adult ? 45 + (pastN % 20) : 4 + (pastN % 8), adult ? 'Adult' : 'Child', COND[deptId], COND[deptId] + '; course of care completed', '', 'past' + pastN + '@example.com',
          { status: ['dep_slt', 'dep_dx'].indexOf(deptId) >= 0 ? 'discharged' : 'registered', assignedTo: deptId === 'dep_slt' ? who : '', assessedBy: deptId === 'dep_dx' ? who : '',
            registeredAt: L.addDays(t, -250) + 'T09:00:00.000Z', referredAt: L.addDays(t, -250), dischargedAt: L.addDays(t, -1), sessionsAllotted: 16 });
        s.episodes.push({ id: 'ep_' + id, patientId: id, deptId: deptId, status: 'discharged', assignedTo: who, source: 'direct', openedAt: L.addDays(t, -250), closedAt: L.addDays(t, -1) });
        past[deptId] = id; pastUsed[id] = 0;
      }
      pastUsed[id]++;
      return id;
    };
    for (let back = 7; back >= 0; back--) {
      const monthStart = L.periodRange('month', L.addDays(t.slice(0, 8) + '01', -back * 30 + 3)).start;
      history.forEach(function (h) {
        const svcs = s.services.filter(function (x) { return x.deptId === h[0]; });
        const n = Math.max(1, Math.round(h[3] * (0.7 + rnd() * 0.6) * (back === 0 ? Number(t.slice(8, 10)) / 31 : 1)));
        for (let i = 0; i < n; i++) {
          const date = L.addDays(monthStart, Math.floor(rnd() * 27));
          if (date >= t) continue;
          const sv = svcs[Math.floor(rnd() * svcs.length)];
          const r = rnd();
          const status = r < 0.88 ? 'attended' : r < 0.95 ? 'missed' : 'cancelled';
          const payR = rnd();
          let pid = h[1][Math.floor(rnd() * h[1].length)];
          if (date < startOf(pid, h[0])) pid = pastPatient(h[0], h[2]);
          s.appointments.push({ id: 'h_' + (hn++), patientId: pid, date: date, time: ['09:00', '10:00', '11:30', '14:00', '15:30'][Math.floor(rnd() * 5)], duration: sv.minutes || 45,
            room: '', goalIds: [], extraMaterialIds: [], status: status, notes: '', reschedules: [], observers: [], clinicianId: h[0] === 'dep_slt' ? undefined : h[2], deptId: h[0] === 'dep_slt' ? undefined : h[0],
            payment: status === 'attended' ? { serviceId: sv.id, service: sv.name, amount: sv.price, status: payR < 0.8 ? 'paid' : payR < 0.92 ? 'insurance' : 'due', method: payR < 0.8 ? ['Cash', 'UPI', 'Card'][Math.floor(rnd() * 3)] : payR < 0.92 ? 'Insurance' : '', at: date + 'T12:00:00.000Z', by: 'u_desk', deptId: h[0] } : undefined });
        }
      });
    }

    // Past patients were discharged after their last session.
    s.patients.forEach(function (p) {
      if (p.id.indexOf('p_past_') !== 0) return;
      const ds = s.appointments.filter(function (a) { return a.patientId === p.id; }).map(function (a) { return a.date; }).sort();
      if (!ds.length) return;
      p.registeredAt = L.addDays(ds[0], -7) + 'T09:00:00.000Z'; p.referredAt = L.addDays(ds[0], -7);
      p.dischargedAt = L.addDays(ds[ds.length - 1], 1);
      s.episodes.forEach(function (e) { if (e.patientId === p.id) { e.openedAt = p.referredAt; e.closedAt = p.dischargedAt; } });
    });

    // Patients still in speech therapy have enough sessions allotted for what they have had and what is booked.
    s.patients.forEach(function (p) {
      if (p.status !== 'active') return;
      const n = s.appointments.filter(function (a) { return a.patientId === p.id && !a.deptId && a.status !== 'cancelled'; }).length;
      if (n + 4 > (p.sessionsAllotted || 0)) p.sessionsAllotted = Math.ceil((n + 4) / 4) * 4;
    });

    // Registers: past ones approved, one weekly waiting for its supervisor, and the departments' monthly registers to the director.
    const regs = function (scope, who, deptId, period, start, status, remarks, reviewer) {
      const range = L.periodRange(period, start);
      const data = L.registerCounts(s, scope === 'dept' ? { deptId: deptId, start: range.start, end: range.end } : { userId: who, start: range.start, end: range.end });
      const at = L.addDays(range.end, 1) + 'T17:30:00.000Z';
      const hist = [{ at: at, by: scope === 'dept' ? L.headsOf(s, deptId)[0] : who, action: 'submitted' }];
      if (status === 'approved') hist.push({ at: L.addDays(range.end, 2) + 'T10:00:00.000Z', by: reviewer, action: scope === 'dept' ? 'acknowledged' : 'approved' });
      if (status === 'returned') hist.push({ at: L.addDays(range.end, 2) + 'T10:00:00.000Z', by: reviewer, action: 'sent back', note: 'Please add why so many sessions were cancelled.' });
      s.registers.push({ id: 'reg_' + s.registers.length, scope: scope, userId: scope === 'dept' ? '' : who, deptId: deptId, period: period, start: range.start, end: range.end, status: status,
        remarks: remarks, counts: data.counts, patients: scope === 'dept' ? [] : data.patients, submittedAt: at, history: hist });
    };
    const lastMonth = L.periodRange('month', L.addDays(t.slice(0, 8) + '01', -1)).start;
    const lastWeek = L.periodRange('week', L.addDays(t, -7)).start;
    [['u_aud', 'dep_aud', 'u_audhead'], ['u_avt', 'dep_avt', 'u_avtsup'], ['u_ot', 'dep_ot', 'u_otsup'], ['u_ther', 'dep_slt', 'u_sltsup'], ['u_bt', 'dep_bt', 'u_btsup']].forEach(function (x) {
      regs('person', x[0], x[1], 'month', lastMonth, 'approved', 'All sessions held; no concerns.', x[2]);
      regs('person', x[0], x[1], 'week', lastWeek, x[0] === 'u_aud' ? 'submitted' : 'approved', x[0] === 'u_aud' ? 'One fitting moved to next week (parts delayed).' : '', x[2]);
    });
    history.forEach(function (h, i) {
      for (let back = 7; back >= 1; back--) {
        const start = L.periodRange('month', L.addDays(t.slice(0, 8) + '01', -back * 30 + 3)).start;
        const status = back > 1 ? 'approved' : i === 1 ? 'returned' : i % 3 === 0 ? 'submitted' : 'approved';
        regs('dept', '', h[0], 'month', start, status, back === 1 ? 'Steady month. Waiting list under control.' : '', 'u_sup');
      }
    });

    msg('u_audhead', 'u_desk', 0, 'New patient from the front desk – ' + s.patients.find(function (p) { return p.id === 'p_ishaan'; }).caseCode, 'Audiology · Routine · Failed school hearing screen', '#/dept?dept=dep_aud&tab=allot', 'referral', { patientId: 'p_ishaan' });
  }

  /*
   * Demo for the home page and the holistic record: special education, the hearing aid journey, online requests with
   * pre-visit answers, symptom diaries and a month of time in / time out.
   */
  function seedNewFeatures(s, t) {
    const U = function (id) { return s.users.find(function (u) { return u.id === id; }); };
    s.departments.push({ id: 'dep_sped', name: 'Special education', code: 'SPED', discipline: 'sped', specialty: '', active: true });
    s.users.push(Object.assign({ id: 'u_spedsup', name: 'Dr. Farida Khan', role: 'supervisor', email: 'farida@clinic.example', deptId: 'dep_sped' }, DEMO_PW));
    s.users.push(Object.assign({ id: 'u_sped', name: 'Joseph Mathew', role: 'therapist', email: 'joseph@clinic.example', deptId: 'dep_sped' }, DEMO_PW));
    s.users.push(Object.assign({ id: 'u_spedstu', name: 'Meghna Pillai', role: 'student', email: 'meghna@uni.example', deptId: 'dep_sped', year: 'Year 2' }, DEMO_PW));
    [['Graded readers (levels 1–6)', 'Books', 'Special ed room, shelf 1'], ['Letter formation tracing cards', 'Cards', 'Special ed room, drawer 2'], ['Maths manipulatives kit', 'Toys', 'Special ed room, cupboard']].forEach(function (x, i) {
      s.materials.push({ id: 'm_sped_' + i, name: x[0], category: x[1], location: x[2], deptId: 'dep_sped' });
    });
    [['Educational assessment', 90, 2500], ['Special education session', 45, 800], ['School visit and IEP meeting', 120, 3000]].forEach(function (x, i) {
      s.services.push({ id: 'svc_sped_' + i, deptId: 'dep_sped', name: x[0], minutes: x[1], price: x[2], active: true });
    });
    const r = L.admitToDept(s, { patientId: 'p_zara', deptId: 'dep_sped', source: 'referral', priority: 'Routine', reason: 'Handwriting and reading below class level; needs an IEP with the school' }, U('u_otsup'));
    if (r && r.episode) { r.episode.openedAt = L.addDays(t, -14); L.allotEpisode(s, r.episode.id, U('u_sped'), U('u_spedsup')); }
    const ev = function (id, pid, deptId, tpl, by, daysAgo, data, status) {
      s.evaluations.push({ id: id, patientId: pid, deptId: deptId, template: tpl, date: L.addDays(t, -daysAgo), assessorId: by, status: status || 'completed', data: data, createdAt: L.addDays(t, -daysAgo) + 'T10:00:00.000Z' });
    };
    ev('ev_zara_sped', 'p_zara', 'dep_sped', 'sped-eval', 'u_sped', 10, { school: 'Class 2, St. Mary’s', board: 'CBSE, English medium', concern: 'Slow, effortful handwriting; reading two classes below; loses track of instructions.',
      levels: [['Reading', 'UKG', 'Decodes CVC words slowly'], ['Writing', 'UKG', 'Letter reversals; tires after 3 lines'], ['Spelling', 'LKG', ''], ['Maths', 'Class 1', 'Good with objects'], ['Comprehension', 'Class 1', 'Better when read to'], ['Attention & organisation', '', 'Needs visual steps']],
      strengths: 'Visual learner; strong memory for routines; loves drawing.', impression: 'Specific difficulties in reading and writing alongside autism.', recommendations: 'IEP with the school: reader for tests, extra time, visual schedule, fewer copying tasks.' });

    // Kavya: the whole hearing aid journey, from first visit to the two-week follow-up.
    ev('ev_kavya_hist', 'p_kavya', 'dep_aud', 'aud-history', 'u_aud', 40, { referredBy: 'Newborn screening', referrer: 'District hospital screening programme', firstVisit: L.addDays(t, -40),
      complaint: 'Did not pass the newborn hearing screen twice. Mother feels she does not turn to her name.', ear: 'Both', onset: 'Since birth', duration: '3 years', tinnitus: 'No', vertigo: 'No', discharge: 'No', noise: 'No',
      previous: 'None', birth: 'Born at 34 weeks; NICU 9 days; jaundice treated with phototherapy.', development: 'Babbles; about 5 words.', medical: 'None', family: 'Paternal uncle wears hearing aids',
      tests: ['Pure-tone audiometry', 'Tympanometry & reflexes', 'OAE', 'ABR', 'Behavioural tests (child)'], plan: 'Full test battery; hearing aids if loss confirmed.' });
    ev('ev_kavya_rec', 'p_kavya', 'dep_aud', 'ha-recommend', 'u_aud', 38, { ears: 'Both', style: 'BTE', why: 'Bilateral moderate SNHL on VRA and ABR.', told: 'Explained the results and the need for hearing aids all day. Parents agreed to a trial.' });
    ev('ev_kavya_trial', 'p_kavya', 'dep_aud', 'ha-trial', 'u_aud', 30, { aids: [['Phonak Sky Lumity L90', 'BTE', 'Both', L.addDays(t, -37), L.addDays(t, -30)]], programs: 'AutoSense Sky OS',
      aided: 'Responds to Ling sounds at 1 m in sound field.', feedback: 'Mother: turns to her name now; wears 6 hours a day.', decision: 'Go ahead', reason: 'Clear benefit; family keen.' });
    ev('ev_kavya_order', 'p_kavya', 'dep_aud', 'ha-order', 'u_aud', 30, { model: 'Phonak Sky Lumity L90-PR', ears: 'Both', colour: 'Ruby red', receiver: 'Paediatric earhook', impressions: L.addDays(t, -30), impressionsBy: 'Kiran Das',
      orderedOn: L.addDays(t, -30), supplier: 'Sonova India', expected: L.addDays(t, -25), quote: '₹1,80,000 (state scheme covers ₹1,20,000)', payment: 'Insurance / scheme' });
    ev('ev_kavya_fit', 'p_kavya', 'dep_aud', 'ha-fit', 'u_aud', 24, { serial: { R: 'PH-4471203', L: 'PH-4471204' }, software: 'Phonak Target 10', target: 'DSL v5 child', programs: 'AutoSense Sky OS; Roger', notes: 'Tamper-proof battery doors; volume control off.' });
    ev('ev_kavya_rem', 'p_kavya', 'dep_aud', 'ha-rem', 'u_aud', 24, { kind: ['RECD (children)', 'REAR', 'Feedback test'], equipment: 'Interacoustics Affinity',
      match: [['250 Hz', '+2', '+1', '+3', '+2'], ['500 Hz', '0', '-1', '+1', '0'], ['1 kHz', '-2', '-2', '-1', '-2'], ['2 kHz', '-3', '-4', '-2', '-3'], ['4 kHz', '-5', '-6', '-4', '-5'], ['6 kHz', '-8', '-9', '-7', '-8']],
      within: 'Mostly', changes: '+2 dB at 2–4 kHz both sides.' });
    ev('ev_kavya_hand', 'p_kavya', 'dep_aud', 'ha-handover', 'u_aud', 24, { handedOn: L.addDays(t, -24), handedAt: '11:30', collectedBy: 'Parent', collector: 'Mrs. Lata Rao', relation: 'Mother', idSeen: 'Known to the clinic', signature: '',
      serial: { R: 'PH-4471203', L: 'PH-4471204' }, serialsMatch: true, items: ['Carry case', 'Batteries', 'Cleaning kit', 'Earmoulds', 'Warranty card', 'User guide'],
      warrantyFrom: L.addDays(t, -24), warrantyTo: L.addDays(t, 1071), payment: 'Insurance / scheme', counselling: ['Putting in and taking out', 'Cleaning and wax guards', 'Battery or charging', 'Wearing schedule', 'Whistling (feedback): what to do', 'When to come back'],
      nextVisit: L.addDays(t, -10), notes: 'Mother practised insertion twice; confident.' });
    ev('ev_kavya_fu', 'p_kavya', 'dep_aud', 'ha-followup', 'u_aud', 6, { when: '2 weeks', wear: 9.2, concerns: 'Whistles when she lies on her side.', adjust: 'Feedback manager re-run; +2 dB at 2–4 kHz.', aided: 'Ling sounds at 2 m', next: L.addDays(t, 70) });

    // Online requests, from whichever channel they came, with what the family answered before the first visit.
    const req = function (id, source, hoursAgo, x) {
      s.intakes.push(Object.assign({ id: id, source: source, status: 'new', receivedAt: new Date(Date.now() - hoursAgo * 3600000).toISOString(), voice: [], flags: [], by: 'u_desk', consentAt: new Date(Date.now() - hoursAgo * 3600000).toISOString() }, x));
    };
    req('req_meera', 'whatsapp', 5, { patientName: 'Meera Joshi', age: '46 years', contactName: 'Meera Joshi', relation: 'The patient', phone: '+91 98450 11223', language: 'Hindi, English', deptWanted: 'dep_ent', times: 'Weekday mornings',
      answers: { concern: 'Spinning giddiness for 3 weeks, mostly when I turn in bed. Some ringing in my right ear.', areas: ['Giddiness or balance', 'Hearing'], since: 'Weeks', sinceDetail: 'About 3 weeks ago', course: 'Same',
        triggers: 'Turning over in bed, looking up', seenBefore: 'GP gave tablets for vertigo; a little better', medicines: 'Betahistine', familyHistory: 'No', feel: 'The room spins', spellLength: 'Seconds', bringsOn: ['Turning in bed', 'Moving the head'], withHearing: 'Not sure',
        nausea: 'Yes', falls: 'No', ear: 'Right', onset: 'Slowly', ringing: 'Sometimes' } });
    req('req_aarav', 'instagram', 26, { patientName: 'Aarav Nair', age: '3 years', contactName: 'Divya Nair', relation: 'Parent', phone: '+91 99001 44556', language: 'Malayalam, English', deptWanted: '', times: 'Saturdays',
      answers: { concern: 'He is 3 and says only a few words. He understands a lot but gets frustrated.', areas: ['Speech or language', 'Behaviour'], since: 'Since birth', course: 'Same', seenBefore: 'Paediatrician said wait till 3', familyHistory: 'His father talked late',
        birthTerm: 'On time', nicu: 'No', newbornScreen: 'Passed', milestones: 'Sat at 6 months, walked at 13 months, first word at 20 months', says: 'About 10 words and pointing', behaviours: 'Tantrums when not understood' } });
    req('req_ravi', 'linkedin', 50, { status: 'contacted', contactedAt: new Date(Date.now() - 30 * 3600000).toISOString(), patientName: 'Ravi Shankar', age: '72 years', contactName: 'Anil Shankar', relation: 'Other', phone: '+91 98860 77889', language: 'Tamil', deptWanted: 'dep_slt',
      answers: { concern: 'My father had a stroke two months ago. His speech is slurred and he struggles to find words.', areas: ['Speech or language', 'Feeding or swallowing'], since: 'Months', course: 'Better', seenBefore: 'Neurologist at the government hospital', eating: 'Coughs when drinking water' } });
    req('req_sudden', 'website', 2, { patientName: 'Kiran Bhat', age: '38 years', contactName: 'Kiran Bhat', relation: 'The patient', phone: '+91 90080 33445', language: 'Kannada, English', deptWanted: 'dep_aud',
      answers: { concern: 'Suddenly lost hearing in my left ear yesterday morning, with a blocked feeling.', areas: ['Hearing'], since: 'Days', course: 'Same', ear: 'Left', onset: 'Suddenly' }, flags: ['Sudden hearing loss'] });
    req('req_closed', 'facebook', 200, { status: 'closed', closedAt: new Date(Date.now() - 150 * 3600000).toISOString(), patientName: 'Test enquiry', age: '', contactName: 'Unknown', answers: { concern: 'Asked about fees only.' } });
    req('req_ishaan', 'instagram', 30, { status: 'registered', patientId: 'p_ishaan', registeredAt: L.todayISO() + 'T08:40:00.000Z', patientName: 'Ishaan Verma', age: '4 years', contactName: 'Pooja Verma', relation: 'Parent', phone: '+91 98111 22334', language: 'Hindi', deptWanted: 'dep_aud',
      answers: { concern: 'Failed the hearing screen at school. Teacher says he does not listen; he turns the TV up loud.', areas: ['Hearing', 'Speech or language'], since: 'Months', sinceDetail: 'Since the monsoon, about 4 months', course: 'Comes and goes',
        triggers: 'Worse when he has a cold', seenBefore: 'School nurse screening only', treatment: 'Antibiotics for ear infections twice this year', medicines: 'None', allergies: 'None', familyHistory: 'No', languages: 'Hindi, English',
        birthTerm: 'On time', nicu: 'No', newbornScreen: 'Not sure', milestones: 'Walked at 12 months, first words at 14 months', schoolNow: 'UKG; teacher says he daydreams',
        ear: 'Both', onset: 'Slowly', ringing: 'No', discharge: 'Yes', noise: 'No', says: 'Full sentences; some sounds unclear', stammer: 'No' } });

    // Ishaan came through Instagram; he is allotted to the audiologist, who reads his answers before today's first visit.
    const epI = s.episodes.find(function (e) { return e.patientId === 'p_ishaan' && e.deptId === 'dep_aud'; });
    if (epI && epI.status === 'waiting') L.allotEpisode(s, epI.id, U('u_aud'), U('u_audhead'));
    s.appointments.push({ id: 'a_ishaan_aud', patientId: 'p_ishaan', date: t, time: '14:00', duration: 60, room: 'Audiology booth', goalIds: [], extraMaterialIds: [], status: 'scheduled', notes: '', reschedules: [], observers: [], clinicianId: 'u_aud', deptId: 'dep_aud', reason: 'First visit: hearing test' });

    // Symptom diaries: what the family noticed between visits.
    const dia = function (id, pid, kind, daysAgo, time, what, severity, lasted, doing, via, by, extra) {
      s.diary.push({ id: id, patientId: pid, kind: kind, date: L.addDays(t, -daysAgo), time: time, what: what, severity: severity, lasted: lasted, doing: doing, via: via, enteredBy: by, at: L.addDays(t, -daysAgo) + 'T12:00:00.000Z', extra: extra || {}, flags: L.redFlags(what) });
    };
    dia('dia_k1', 'p_kavya', 'hearing-aid', 12, '20:00', 'Wore both aids all day at home; took them out for her nap.', null, '', '', 'phone', 'u_aud', { hours: '9', problem: '' });
    dia('dia_k2', 'p_kavya', 'hearing-aid', 5, '19:30', 'Right aid whistles when she lies down on her side.', 3, '', 'Lying on the sofa', 'message', 'u_aud', { hours: '8', problem: 'Whistling' });
    dia('dia_k3', 'p_kavya', 'words', 2, '18:00', 'Said “amma” and “paani” clearly, and turned when her brother called her.', null, '', 'Playing', 'visit', 'u_avt', { words: 'amma, paani' });
    dia('dia_s1', 'p_suresh', 'giddiness', 9, '07:15', 'Felt giddy getting out of bed; the room spun for about a minute.', 6, '1 minute', 'Getting up', 'phone', 'u_neuro', { feel: 'Spinning', withHearing: 'No' });
    dia('dia_s2', 'p_suresh', 'pain', 6, '16:00', 'Right shoulder aching after exercises.', 4, 'Most of the evening', 'Home exercises', 'phone', 'u_pt', { where: 'Right shoulder' });
    dia('dia_s3', 'p_suresh', 'giddiness', 1, '06:50', 'Giddy again when I got up, had to sit back down. Better after 2 minutes.', 7, '2 minutes', 'Getting up', 'phone', 'u_neuro', { feel: 'Light-headed', withHearing: 'No' });
    s.patients.forEach(function (p) {
      if (p.id === 'p_suresh') p.alerts = 'Right-sided weakness: risk of falls';
      if (p.id === 'p_kavya') p.alerts = 'Wears hearing aids: check they are in and switched on';
    });

    // Time in and out for the last four weeks, so Home, the name panel and Attendance have something to show.
    const staff = ['u_desk', 'u_aud', 'u_audhead', 'u_ther', 'u_sltsup', 'u_avt', 'u_ot', 'u_pt', 'u_bt', 'u_paed', 'u_sped', 'u_spedsup', 'u_diag', 'u_neuro'];
    let n = 7;
    const rnd = function () { n = (n * 9301 + 49297) % 233280; return n / 233280; };
    const hm = function (m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
    for (let back = 27; back >= 0; back--) {
      const d = L.addDays(t, -back), dow = new Date(d + 'T12:00:00Z').getUTCDay();
      if (dow === 0) continue;
      staff.forEach(function (uid) {
        if (!U(uid) || (rnd() < 0.06 && back > 0)) return;
        if (back === 0 && ['u_paed', 'u_neuro', 'u_sltsup'].indexOf(uid) >= 0) return;
        const inM = 8 * 60 + 20 + Math.floor(rnd() * 50), outM = 17 * 60 + Math.floor(rnd() * 60);
        const rec = { id: 'clk_' + uid + '_' + d, userId: uid, deptId: (U(uid) || {}).deptId || '', date: d, in: hm(inM), out: back === 0 ? '' : hm(outM), breaks: [{ from: '13:00', to: '13:' + (30 + Math.floor(rnd() * 15)) }], edits: [] };
        if (back === 0) rec.breaks = [];
        if (back === 1 && uid === 'u_ther') rec.out = '';
        if (back === 3 && uid === 'u_aud') { rec.edits.push({ at: L.addDays(t, -2) + 'T09:10:00.000Z', by: uid, field: 'out', from: '', to: '18:10', reason: 'Forgot to time out after the late ABR' }); rec.out = '18:10'; }
        s.timeclock.push(rec);
      });
    }
  }


  /*
   * Demo for branches and HR: the clinic has two branches (Anna Nagar and Velachery). Audiology, ENT and neurology run
   * only at Velachery, AVT and behaviour therapy only at Anna Nagar, so Kavya has AVT at one and audiology at the other.
   * Pooja is HR; every member of staff has a staff file, with a registration about to expire, one already expired,
   * a new joiner with documents to collect and an appraisal overdue.
   */
  function seedBranchesHr(s, t) {
    const U = function (id) { return s.users.find(function (u) { return u.id === id; }); };
    s.branches = [
      { id: 'br_an', name: 'Anna Nagar', code: 'AN', address: '12, 2nd Avenue, Anna Nagar, Chennai 600040', phone: '+91 44 2626 1100', active: true },
      { id: 'br_vl', name: 'Velachery', code: 'VL', address: '45, Velachery Main Road, Chennai 600042', phone: '+91 44 2243 5500', active: true }
    ];
    const runs = { dep_dx: ['br_an'], dep_slt: ['br_an', 'br_vl'], dep_aud: ['br_vl'], dep_avt: ['br_an'], dep_ot: ['br_an', 'br_vl'], dep_pt: ['br_an', 'br_vl'],
      dep_bt: ['br_an'], dep_paed: ['br_an'], dep_neuro: ['br_vl'], dep_ent: ['br_vl'], dep_sped: ['br_an'] };
    s.departments.forEach(function (d) { d.branchIds = runs[d.id] || []; });
    s.users.push(Object.assign({ id: 'u_desk2', name: 'Imran Sheikh', role: 'admin', email: 'imran@clinic.example', deptId: '' }, DEMO_PW));
    s.users.push(Object.assign({ id: 'u_hr', name: 'Pooja Menon', role: 'hr', email: 'pooja@clinic.example', deptId: '', title: 'HR manager' }, DEMO_PW));
    s.users.push(Object.assign({ id: 'u_mgr', name: 'Geeta Varma', role: 'manager', email: 'geeta@clinic.example', deptId: '' }, DEMO_PW));
    s.users.forEach(function (u) {
      if (u.id === 'u_sup' || u.id === 'u_hr' || u.id === 'u_mgr') return;
      if (u.id === 'u_desk2') { u.branchId = 'br_vl'; return; }
      if (u.id === 'u_desk') { u.branchId = 'br_an'; return; }
      const d = s.departments.find(function (x) { return x.id === u.deptId; });
      u.branchId = d && d.branchIds.length === 1 ? d.branchIds[0] : 'br_an';
    });
    // Arjun (physio) is based at Velachery and does two days at Anna Nagar; Neha (OT) works at both.
    U('u_pt').branchId = 'br_vl'; U('u_pt').branchIds = ['br_an'];
    U('u_ot').branchIds = ['br_vl'];
    U('u_ent').branchIds = ['br_an'];
    const home = { p_arjun: 'br_vl', p_suresh: 'br_vl', p_ananya: 'br_vl', p_ishaan: 'br_vl' };
    s.patients.forEach(function (p) { p.homeBranchId = home[p.id] || 'br_an'; });
    s.episodes.forEach(function (e) {
      const p = s.patients.find(function (x) { return x.id === e.patientId; }) || {};
      e.branchId = L.defaultBranchFor(s, e.deptId, [p.homeBranchId]);
    });
    s.referrals.forEach(function (r) {
      if (!r.toDeptId) return;
      const ep = s.episodes.find(function (e) { return e.referralId === r.id; });
      const from = s.episodes.find(function (e) { return e.patientId === r.patientId && e.deptId === r.fromDeptId; });
      r.toBranchId = (ep && ep.branchId) || ''; r.fromBranchId = (from && from.branchId) || (U(r.fromId) || {}).branchId || '';
    });
    // A referral across branches, waiting for the AVT head: Ishaan is seen in Velachery, AVT runs only at Anna Nagar.
    const r = L.referToDept(s, { patientId: 'p_ishaan', toDeptId: 'dep_avt', priority: 'Soon', reason: 'Fluctuating conductive loss with unclear speech sounds; listening programme while ENT treats the glue ear' }, U('u_aud'));
    if (r && r.notes) r.notes.forEach(function (n) { n.to.forEach(function (to) { s.messages.push({ id: L.uid('msg'), to: to, from: 'u_aud', at: new Date().toISOString(), subject: n.subject, body: n.body, link: n.link, kind: n.kind, patientId: n.patientId, read: false }); }); });
    s.appointments.forEach(function (a) { if (!a.branchId) a.branchId = L.apptBranch(s, a); });

    // Staff files.
    const ago = function (days) { return L.addDays(t, -days); };
    const REG = { 'slp-dx': 'RCI', slp: 'RCI', audiology: 'RCI', avt: 'RCI', sped: 'RCI', bt: 'RCI', ot: 'AIOTA', pt: 'Tamil Nadu Physiotherapy Council', medical: 'Tamil Nadu Medical Council' };
    const QUAL = { 'slp-dx': 'MASLP', slp: 'MASLP', audiology: 'MSc Audiology', avt: 'BASLP, LSLS Cert. AVT', sped: 'B.Ed (Special Education)', bt: 'MSc Psychology, BCBA', ot: 'MOT', pt: 'MPT (Neuro)', medical: 'MBBS, MD' };
    let n = 0;
    s.users.forEach(function (u) {
      n++;
      const d = s.departments.find(function (x) { return x.id === u.deptId; });
      const docs = {};
      L.HR_DOCS.forEach(function (k) { docs[k] = true; });
      const rec = { id: 'hr_' + u.id, userId: u.id, employeeId: 'BS-' + String(100 + n), type: u.role === 'student' ? 'intern' : 'full', startDate: ago(400 + n * 37), probationEnd: '',
        endDate: '', hoursPerWeek: u.role === 'student' ? 20 : 45, reportsTo: '', phone: '+91 98' + String(40000000 + n * 1234567).slice(0, 8), emergency: { name: '', phone: '', relation: '' },
        qualifications: d ? QUAL[d.discipline] || '' : '', registrations: [], docs: docs, entitlement: {}, cpd: [], appraisals: [], cpdTarget: 0, notes: '' };
      if (d && u.role !== 'student' && REG[d.discipline]) rec.registrations.push({ body: REG[d.discipline], number: (REG[d.discipline] === 'RCI' ? 'A' : 'R') + String(31000 + n * 97), expires: L.addDays(t, 200 + n * 23) });
      if (u.role !== 'student') {
        rec.appraisals.push({ date: ago(140 + n * 5), by: u.role === 'supervisor' && u.deptId ? 'u_sup' : (s.users.find(function (x) { return x.role === 'supervisor' && x.deptId === u.deptId && x.id !== u.id; }) || { id: 'u_sup' }).id, rating: 'Meets expectations', summary: 'Good year; steady caseload and clear notes.', nextDate: L.addDays(t, 220 - n * 5) });
        rec.cpd.push({ date: ago(60 + n), title: n % 2 ? 'Clinical supervision workshop' : 'Online course: evidence-based practice', hours: 6 + (n % 4) });
        if (n % 5) rec.cpd.push({ date: ago(150 + n), title: 'National conference (' + (d ? d.name : 'clinic') + ')', hours: 14 });
        rec.cpdTarget = 20;
      }
      const sup = s.users.find(function (x) { return x.role === 'supervisor' && x.deptId === u.deptId && x.id !== u.id; });
      rec.reportsTo = u.role === 'supervisor' ? (u.deptId ? 'u_sup' : '') : sup ? sup.id : 'u_sup';
      s.hr.push(rec);
    });
    const H = function (uid) { return s.hr.find(function (h) { return h.userId === uid; }); };
    // Kiran's RCI registration runs out in six weeks; Farah's ran out ten days ago.
    H('u_aud').registrations[0].expires = L.addDays(t, 40);
    H('u_bt').registrations[0].expires = ago(10);
    // Imran joined the Velachery front desk last month: two documents still to bring, probation ends soon.
    Object.assign(H('u_desk2'), { startDate: ago(70), probationEnd: L.addDays(t, 20), docs: Object.assign({}, H('u_desk2').docs, { 'Police verification': false, 'Degree certificates': false }) });
    // Sam's appraisal is overdue; Arjun works part-time.
    H('u_ther').appraisals = [{ date: ago(400), by: 'u_sltsup', rating: 'Exceeds expectations', summary: 'Strong with families; mentor for students.', nextDate: ago(35) }];
    Object.assign(H('u_pt'), { type: 'part', hoursPerWeek: 24, entitlement: { annual: 9, sick: 6, study: 3 } });
    Object.assign(H('u_ent'), { type: 'visiting', hoursPerWeek: 8, notes: 'Consultant fee per clinic, invoiced monthly. Tuesdays at Velachery, alternate Fridays at Anna Nagar.' });
    H('u_ther').notes = 'Asked about moving to four days a week from April. Discuss at the appraisal.';
    H('u_hr').qualifications = 'MBA (HR)';
    H('u_ther').emergency = { name: 'Grace Okafor', phone: '+91 98450 22110', relation: 'Spouse' };
    // Leave already taken this year, so the balances have something to show.
    const yr = t.slice(0, 4);
    const past = function (id, uid, from, days, reason, status) {
      if (from.slice(0, 4) !== yr) return;
      s.leave.push({ id: id, userId: uid, from: from, to: L.addDays(from, days - 1), reason: reason, note: '', status: status || 'approved', createdAt: new Date().toISOString(), apptIds: [] });
    };
    past('lv_sam_a', 'u_ther', ago(70), 5, 'Annual leave');
    past('lv_neha_s', 'u_ot', ago(25), 2, 'Sick leave');
    past('lv_lak_t', 'u_avt', ago(45), 2, 'Conference / training');
    past('lv_rina_a', 'u_desk', ago(100), 6, 'Annual leave');
    past('lv_arjun_a', 'u_pt', ago(30), 4, 'Annual leave');
    // Imran timed in this month at Velachery.
    for (let back = 20; back >= 0; back--) {
      const d = L.addDays(t, -back);
      if (new Date(d + 'T12:00:00Z').getUTCDay() === 0) continue;
      s.timeclock.push({ id: 'clk_u_desk2_' + d, userId: 'u_desk2', deptId: '', date: d, in: '08:4' + (back % 6), out: back === 0 ? '' : '17:3' + (back % 5), breaks: back === 0 ? [] : [{ from: '13:00', to: '13:30' }], edits: [] });
    }
  }

  /* The Administrator's requests waiting for the director: a new account, a new department, and an erasure. */
  function seedApprovals(s, t) {
    // Priya oversees; Geeta runs administration.
    s.users.forEach(function (u) { if (L.isOrgLead(u)) u.alsoAdmin = false; });
    const at = function (days) { return new Date(Date.parse(L.addDays(t, -days) + 'T10:30:00Z')).toISOString(); };
    s.users.push(Object.assign({ id: 'u_newot', name: 'Meera Krishnan', role: 'therapist', email: 'meera@clinic.example', deptId: 'dep_ot', branchId: 'br_vl', pending: true }, DEMO_PW));
    s.departments.push({ id: 'dep_psy', name: 'Clinical psychology', code: 'PSY', discipline: 'medical', specialty: 'psychology', active: false, pending: true, branchIds: ['br_an'] });
    const gone = s.patients.find(function (p) { return p.status === 'discharged'; });
    s.approvals = [
      { id: 'apv_demo1', kind: 'staff', refId: 'u_newot', summary: 'Meera Krishnan · Occupational therapist · Velachery', reason: 'Replaces Neha on Velachery days from next month.', requestedBy: 'u_otsup', requestedAt: at(1), status: 'pending' },
      { id: 'apv_demo2', kind: 'department', refId: 'dep_psy', summary: 'Clinical psychology (PSY) · Anna Nagar', reason: 'A visiting psychologist two mornings a week; families have asked for it.', requestedBy: 'u_mgr', requestedAt: at(2), status: 'pending' },
      { id: 'apv_demo3', kind: 'staff', refId: 'u_hr', summary: 'Pooja Menon · HR', reason: 'HR manager joining.', requestedBy: 'u_mgr', requestedAt: at(90), status: 'approved', decidedBy: 'u_sup', decidedAt: at(89), note: '' }
    ];
    if (gone) s.approvals.push({ id: 'apv_demo4', kind: 'erasure', refId: gone.id, summary: gone.caseCode + ' (' + L.initials(gone.name) + ')', reason: 'The family asked for the record to be erased (written request on file).', requestedBy: 'u_mgr', requestedAt: at(0), status: 'pending' });
  }

  function seed() {
    const t = L.todayISO();
    const s = blank();
    s.seeded = true;
    s.seedVersion = L.DEMO_VERSION;
    s.settings = Object.assign({}, EMPTY.settings, { therapistName: 'Dr. Priya Nair', currentUserId: '' });
    // Connected to the TJS Pay demo: the same clinic and patients, in rupees, PayPal simulated.
    s.settings.tjsPay = { url: L.PAY_DEMO_URL, key: '' };

    const person = function (id, name, role, email, extra) { s.users.push(Object.assign({ id: id, name: name, role: role, email: email }, DEMO_PW, extra)); };
    person('u_sup', 'Dr. Priya Nair', 'supervisor', 'priya@clinic.example');
    person('u_ther', 'Sam Okafor', 'therapist', 'sam@clinic.example');
    person('u_diag', 'Dr. Elena Rossi', 'diagnostician', 'elena@clinic.example');
    person('u_stu1', 'Aisha Khan', 'student', 'aisha@uni.example', { year: 'Year 3' });
    person('u_stu2', 'Tom Becker', 'student', 'tom@uni.example', { year: 'Year 4' });

    const mat = function (id, name, category, location) { s.materials.push({ id: id, name: name, category: category, location: location }); };
    mat('m_artic', 'Articulation cards – /s/ & /r/', 'Cards', 'Shelf A, bin 2');
    mat('m_mirror', 'Hand mirror', 'Tools', 'Desk drawer');
    mat('m_tokens', 'Token board & stickers', 'Reinforcers', 'Desk');
    mat('m_bubbles', 'Bubbles', 'Reinforcers', 'Toy cupboard');
    mat('m_books', 'Picture books (Brown Bear, Very Hungry Caterpillar)', 'Books', 'Bookshelf');
    mat('m_aac', 'Core-word AAC board', 'AAC', 'Cupboard B');
    mat('m_wh', 'WH-question picture cards', 'Cards', 'Shelf A, bin 4');
    mat('m_metronome', 'Metronome / pacing board', 'Tools', 'Desk drawer');
    mat('m_feelings', 'Emotions & social scenario cards', 'Cards', 'Shelf B');
    mat('m_playdoh', 'Play-Doh & animal figurines', 'Toys', 'Toy cupboard');
    mat('m_naming', 'Naming picture cards (everyday objects)', 'Cards', 'Shelf C');
    mat('m_commbook', 'Communication book & whiteboard', 'AAC', 'Cupboard B');
    mat('m_blow', 'Straws, whistles & cotton-ball blowing kit', 'Tools', 'Desk drawer');
    mat('m_nasal', 'Nasal airflow mirror', 'Tools', 'Desk drawer');

    const consentAll = { therapy: true, students: true, shareReports: true, teaching: false, recordedOn: L.addDays(t, -70), givenBy: 'Parent' };
    const pat = function (id, name, years, ageGroup, condition, diagnosis, guardian, contact, extra) {
      s.patients.push(Object.assign({
        id: id, name: name, dob: L.addDays(t, -365 * years), ageGroup: ageGroup, condition: condition, diagnosis: diagnosis,
        guardian: guardian, contact: contact, notes: '', caseCode: L.caseCode(new Date().getFullYear(), s.settings.nextCaseNo++),
        status: 'active', assessedBy: 'u_diag', referredAt: L.addDays(t, -63), consent: Object.assign({}, consentAll), sessionsAllotted: 12
      }, extra));
    };
    pat('p_ava', 'Ava Thompson', 6, 'Child', 'Speech sound disorder', 'Errors on /s/ and /r/', 'Ms. Thompson', 'thompson.family@example.com', { assignedTo: 'u_stu1', supervisorId: 'u_sup' });
    pat('p_isla', 'Isla Brown', 5, 'Child', 'CLP', 'Repaired cleft palate; glottal substitutions, weak oral pressure', 'Mrs. Brown', 'brown.family@example.com', { assignedTo: 'u_stu1', supervisorId: 'u_sup' });
    pat('p_leo', 'Leo Martinez', 4, 'Child', 'DLD', 'Expressive language below age level', 'Mr. Martinez', '(555) 201-3344', { assignedTo: 'u_stu2', supervisorId: 'u_sup' });
    pat('p_maya', 'Maya Chen', 9, 'Child', 'Stammering', 'Childhood-onset fluency disorder', 'Mrs. Chen', 'chen.home@example.com', { assignedTo: 'u_stu2', supervisorId: 'u_sup' });
    pat('p_rob', 'Robert Hughes', 67, 'Adult', 'Stroke – aphasia', 'Left MCA stroke 4 months ago; anomia, good comprehension', '', 'r.hughes@example.com',
      { assignedTo: 'u_ther', consent: Object.assign({}, consentAll, { students: false, givenBy: 'Patient' }) });
    pat('p_noah', 'Noah Williams', 7, 'Child', 'Autism', 'Social communication', 'Ms. Williams', '(555) 887-1200', { assignedTo: 'u_ther' });
    const prefs = {
      p_ava: ['whatsapp', '+91 98450 12345', true], p_isla: ['sms', '+91 99860 22334', true], p_leo: ['default', '+91 90080 45566', true],
      p_maya: ['whatsapp', '+91 97400 78899', true], p_rob: ['sms', '+91 94480 11223', true], p_noah: ['default', '+91 98860 33445', false]
    };
    s.patients.forEach(function (p) {
      const x = prefs[p.id];
      p.reminders = x ? { channel: x[0], phone: x[1], optIn: x[2], optInAt: x[2] ? new Date(Date.now() - 70 * 864e5).toISOString() : '', optInBy: x[2] ? (p.guardian ? 'Parent' : 'Patient') : '' }
        : { channel: 'default', phone: '', optIn: false, optInAt: '', optInBy: '' };
    });
    // Referred by diagnostics, waiting to be allotted.
    pat('p_grace', 'Grace Lee', 72, 'Adult', 'Dysphagia', 'Oropharyngeal dysphagia after stroke; coughing on thin fluids', 'Daughter: Ms. Lee', 'lee.family@example.com',
      { status: 'referred', sessionsAllotted: 0, referredAt: L.addDays(t, -2), consent: Object.assign({}, consentAll, { givenBy: 'Patient', recordedOn: L.addDays(t, -3) }) });
    pat('p_ethan', 'Ethan Patel', 5, 'Child', 'DLD', 'Receptive and expressive language delay', 'Mrs. Patel', 'patel.home@example.com',
      { status: 'referred', sessionsAllotted: 0, referredAt: L.addDays(t, -1), consent: Object.assign({}, consentAll, { students: false, recordedOn: L.addDays(t, -2) }) });
    // On the diagnostics waiting list.
    pat('p_oliver', 'Oliver Smith', 6, 'Child', 'Stammering', 'Query stammering – parent concern', 'Mr. Smith', 'smith.family@example.com',
      { status: 'waiting', sessionsAllotted: 0, assessedBy: null, referredAt: null, consent: { therapy: true, students: true, shareReports: false, teaching: false, recordedOn: t, givenBy: 'Parent' } });

    const assess = function (id, pid, days, fields, status) {
      s.assessments.push(Object.assign({ id: id, patientId: pid, assessorId: 'u_diag', date: L.addDays(t, -days), status: status || 'completed' }, fields));
    };
    assess('as_ava', 'p_ava', 66, { source: 'School nurse', reason: 'unclear speech', history: 'Typical development otherwise; hearing normal.', tests: 'DEAP articulation & phonology; oro-motor exam', findings: '/s/ produced as dental fricative in all positions; vocalic /r/ distorted. Stimulable for /s/ with visual cue.', diagnosis: 'Speech sound disorder (articulation)', severity: 'Mild', recommendations: 'Weekly articulation therapy; home practice.', frequency: 'Weekly, 30 min' });
    assess('as_isla', 'p_isla', 66, { source: 'Cleft team', reason: 'post-palate repair speech', history: 'Cleft palate repaired at 11 months. Grommets at 2 years.', tests: 'CAPS-A; nasometry; perceptual assessment', findings: 'Glottal stops for /p b t d/; mild hypernasality; nasal emission on pressure consonants.', diagnosis: 'Cleft palate speech (compensatory articulation)', severity: 'Moderate', recommendations: 'Articulation therapy for oral placement; review velopharyngeal function in 6 months.', frequency: 'Weekly, 45 min' });
    assess('as_leo', 'p_leo', 65, { source: 'Health visitor', reason: 'late talking', tests: 'CELF Preschool-2; language sample', findings: 'Expressive language standard score 72; uses ~40 single words.', diagnosis: 'Developmental language disorder', severity: 'Moderate', recommendations: 'Language stimulation; parent training.', frequency: 'Weekly, 30 min' });
    assess('as_maya', 'p_maya', 65, { source: 'Parent', reason: 'stammering at school', tests: 'SSI-4; OASES-S', findings: '7% syllables stuttered; moderate impact on communication attitudes.', diagnosis: 'Developmental stammering', severity: 'Mild–moderate', recommendations: 'Fluency shaping and attitude work.', frequency: 'Weekly, 30 min' });
    assess('as_rob', 'p_rob', 64, { source: 'Stroke unit', reason: 'aphasia after stroke', tests: 'WAB-R; Boston Naming Test', findings: 'Anomic aphasia; BNT 28/60; comprehension functional.', diagnosis: 'Anomic aphasia', severity: 'Moderate', recommendations: 'Naming therapy (semantic feature analysis); communication partner training.', frequency: 'Weekly, 45 min' });
    assess('as_noah', 'p_noah', 64, { source: 'Paediatrician', reason: 'social communication', tests: 'CCC-2; observation', findings: 'Difficulty with topic maintenance and inferring emotions.', diagnosis: 'Social communication difficulties (autism)', severity: 'Moderate', recommendations: 'Social communication group or individual therapy.', frequency: 'Weekly, 30 min' });
    assess('as_grace', 'p_grace', 3, { source: 'Acute stroke ward', reason: 'coughing on drinks', history: 'Right hemisphere stroke 3 weeks ago.', tests: 'Bedside swallow assessment; 90 ml water test', findings: 'Delayed swallow trigger; coughing on thin fluids; safe on mildly thick fluids.', diagnosis: 'Oropharyngeal dysphagia', severity: 'Moderate', recommendations: 'Swallow therapy; IDDSI level 2 fluids; review for instrumental assessment.', frequency: 'Twice weekly, 30 min' });
    assess('as_ethan', 'p_ethan', 2, { source: 'Nursery', reason: 'not following instructions', tests: 'CELF Preschool-2; play observation', findings: 'Receptive SS 74, expressive SS 70.', diagnosis: 'Developmental language disorder', severity: 'Moderate', recommendations: 'Language therapy; nursery strategies.', frequency: 'Weekly, 30 min' });
    s.assessments.push({ id: 'as_oliver', patientId: 'p_oliver', assessorId: 'u_diag', date: t, status: 'draft', source: 'Parent', reason: 'repetitions and blocks for 6 months', history: '', tests: '', findings: '', diagnosis: '', severity: '', recommendations: '', frequency: '' });

    const ref = function (pid, days, priority, status, extra) {
      s.referrals.push(Object.assign({ id: 'r_' + pid, patientId: pid, assessmentId: 'as_' + pid.slice(2), fromId: 'u_diag', at: L.addDays(t, -days), priority: priority, notes: '', status: status }, extra));
    };
    ref('p_ava', 63, 'Routine', 'allotted', { allottedTo: 'u_stu1', allottedBy: 'u_sup' });
    ref('p_isla', 63, 'Soon', 'allotted', { allottedTo: 'u_stu1', allottedBy: 'u_sup' });
    ref('p_leo', 63, 'Routine', 'allotted', { allottedTo: 'u_stu2', allottedBy: 'u_sup' });
    ref('p_maya', 63, 'Routine', 'allotted', { allottedTo: 'u_stu2', allottedBy: 'u_sup' });
    ref('p_rob', 63, 'Soon', 'allotted', { allottedTo: 'u_ther', allottedBy: 'u_sup' });
    ref('p_noah', 63, 'Routine', 'allotted', { allottedTo: 'u_ther', allottedBy: 'u_sup' });
    ref('p_grace', 2, 'Urgent', 'pending', { notes: 'Aspiration risk – please see this week.' });
    ref('p_ethan', 1, 'Routine', 'pending', { notes: 'Parents prefer a qualified therapist (no student consent).' });

    const goal = function (id, patientId, area, title, specific, measurable, achievable, relevant, weeks, target, materialIds) {
      s.goals.push({
        id: id, patientId: patientId, area: area, title: title,
        specific: specific, measurable: measurable, achievable: achievable, relevant: relevant,
        timeBound: L.addDays(t, weeks * 7), targetAccuracy: target, status: 'active', materialIds: materialIds,
        createdAt: L.addDays(t, -60)
      });
    };
    goal('g_ava1', 'p_ava', 'Articulation', '/s/ in initial position of words',
      'Ava will produce /s/ in the initial position of words', 'with 80% accuracy across 3 consecutive sessions',
      'Currently ~50% with visual cues; stimulable', 'Improves intelligibility in class', 12, 80, ['m_artic', 'm_mirror', 'm_tokens']);
    goal('g_ava2', 'p_ava', 'Articulation', 'Vocalic /r/ at word level',
      'Ava will produce vocalic /r/ in single words', 'with 70% accuracy given minimal cues',
      'Emerging in isolation', 'Needed for reading aloud and peer conversation', 16, 70, ['m_artic', 'm_mirror']);
    goal('g_leo1', 'p_leo', 'Expressive language', '2–3 word phrases',
      'Leo will combine 2–3 words to request or comment', '10 times per session with no more than 1 model',
      'Uses 40+ single words', 'Reduces frustration at home and preschool', 12, 80, ['m_aac', 'm_bubbles', 'm_playdoh']);
    goal('g_leo2', 'p_leo', 'Receptive language', 'Answer “what/where” questions',
      'Leo will answer what/where questions about pictures', 'with 80% accuracy',
      'Answers “what” with 50% accuracy', 'Supports story comprehension', 12, 80, ['m_wh', 'm_books']);
    goal('g_maya1', 'p_maya', 'Fluency', 'Easy onset in structured sentences',
      'Maya will use easy onset in structured sentences', 'with 85% fluent utterances',
      'Uses easy onset at word level', 'Builds confidence for class presentations', 10, 85, ['m_metronome', 'm_books']);
    goal('g_noah1', 'p_noah', 'Pragmatics', 'Identify emotions in scenarios',
      'Noah will identify the feelings of characters in social scenarios', 'with 80% accuracy',
      'Labels basic emotions in photos', 'Supports peer relationships at recess', 12, 80, ['m_feelings', 'm_tokens']);
    goal('g_noah2', 'p_noah', 'Pragmatics', 'Conversational turn-taking',
      'Noah will maintain a topic for 3 conversational turns', 'in 4 of 5 opportunities',
      'Currently maintains 1–2 turns', 'Needed for lunchtime conversations', 12, 80, ['m_feelings']);
    goal('g_isla1', 'p_isla', 'Articulation', 'Oral /p/ /b/ with good pressure',
      'Isla will produce /p/ and /b/ with oral airflow (no glottal substitution) in words', 'with 80% accuracy',
      'Correct in isolation with nasal mirror feedback', 'Makes her speech easier to understand at school', 12, 80, ['m_blow', 'm_nasal', 'm_artic']);
    goal('g_isla2', 'p_isla', 'Articulation', '/t/ /d/ at front of mouth',
      'Isla will produce /t/ and /d/ at the alveolar ridge in syllables and words', 'with 70% accuracy with visual cues',
      'Emerging in syllables', 'Reduces backing pattern', 16, 70, ['m_mirror', 'm_nasal']);
    goal('g_rob1', 'p_rob', 'Expressive language', 'Name everyday objects',
      'Robert will name pictured everyday objects', 'with 80% accuracy using self-cueing strategies',
      'Names 45% with phonemic cues', 'Lets him take part in family conversation and shopping', 12, 80, ['m_naming', 'm_commbook']);
    goal('g_rob2', 'p_rob', 'Expressive language', 'Functional phrases for daily needs',
      'Robert will use 10 functional phrases (e.g. “I need…”, “Can you…”)', 'in 4 of 5 role-play opportunities',
      'Uses 3–4 automatic phrases', 'Supports independence at home', 10, 80, ['m_commbook']);

    const appt = function (id, patientId, date, time, goalIds, room, duration) {
      s.appointments.push({ id: id, patientId: patientId, date: date, time: time, duration: duration || 30, room: room || 'Room 1', goalIds: goalIds, extraMaterialIds: [], status: 'scheduled', notes: '', reschedules: [], observers: [] });
    };
    appt('a_1', 'p_ava', t, '08:30', ['g_ava1', 'g_ava2']);
    appt('a_2', 'p_isla', t, '09:15', ['g_isla1', 'g_isla2'], 'Room 1', 45);
    appt('a_3', 'p_leo', t, '10:30', ['g_leo1', 'g_leo2'], 'Room 2');
    appt('a_4', 'p_maya', t, '11:30', ['g_maya1']);
    appt('a_5', 'p_rob', t, '13:30', ['g_rob1', 'g_rob2'], 'Room 3', 45);
    appt('a_6', 'p_noah', t, '14:45', ['g_noah1', 'g_noah2'], 'Room 2');
    appt('a_7', 'p_ava', L.addDays(t, 1), '09:00', ['g_ava1']);
    appt('a_8', 'p_leo', L.addDays(t, 1), '13:30', ['g_leo1']);

    // Past sessions so the progress charts have history.
    const history = {
      g_ava1: [40, 45, 50, 55, 60, 62, 68], g_ava2: [20, 25, 25, 30, 35, 40, 42],
      g_leo1: [30, 35, 40, 50, 50, 55, 60], g_leo2: [50, 45, 55, 60, 60, 65, 70],
      g_maya1: [60, 65, 70, 68, 75, 78, 82],
      g_noah1: [50, 55, 60, 60, 65, 70, 75], g_noah2: [20, 30, 30, 40, 40, 45, 50],
      g_isla1: [30, 35, 45, 50, 55, 60, 65], g_isla2: [15, 20, 20, 30, 35, 35, 45],
      g_rob1: [45, 48, 52, 55, 60, 58, 64], g_rob2: [30, 40, 40, 50, 55, 60, 70]
    };
    const byPatient = {};
    s.goals.forEach(function (g) { (byPatient[g.patientId] = byPatient[g.patientId] || []).push(g.id); });
    Object.keys(byPatient).forEach(function (pid) {
      for (let i = 0; i < 7; i++) {
        const date = L.addDays(t, -7 * (7 - i));
        const entries = byPatient[pid].map(function (gid) {
          const acc = history[gid][i];
          const trials = 20;
          const correct = Math.round(acc / 100 * trials);
          const prev = i ? history[gid][i - 1] : acc;
          return {
            goalId: gid, trials: trials, correct: correct, accuracy: L.accuracy(correct, trials),
            cueing: i < 3 ? 'Moderate' : 'Minimal',
            progress: acc > prev ? 'improving' : acc < prev ? 'regressing' : 'steady', note: ''
          };
        });
        const today = s.appointments.find(function (a) { return a.patientId === pid && a.date === t; });
        const aid = 'a_' + pid + '_' + i;
        s.appointments.push({ id: aid, patientId: pid, date: date, time: today.time, duration: today.duration, room: today.room,
          goalIds: byPatient[pid].slice(), extraMaterialIds: [], status: 'attended', notes: '', reschedules: [], observers: [] });
        s.logs.push({ id: 'l_' + pid + i, appointmentId: aid, patientId: pid, date: date, entries: entries, notes: 'Good engagement.', homework: '' });
      }
    });
    s.patients.find(function (x) { return x.id === 'p_rob'; }).sessionsAllotted = 10;
    // A missed session, and a session the family asked to move.
    s.appointments.push({ id: 'a_leo_dna', patientId: 'p_leo', date: L.addDays(t, -11), time: '10:30', duration: 30, room: 'Room 2', goalIds: ['g_leo1'],
      extraMaterialIds: [], status: 'missed', notes: 'Did not attend; no call.', reschedules: [], observers: [] });
    const moved = s.appointments.find(function (a) { return a.id === 'a_p_maya_6'; });
    moved.reschedules.push({ at: new Date(Date.now() - 9 * 864e5).toISOString(), userId: 'u_stu2', by: 'Patient / family', reason: 'School trip',
      fromDate: L.addDays(moved.date, -1), fromTime: '11:30', toDate: moved.date, toTime: moved.time });

    // Student coursework at different stages.
    const doc = function (id, type, pid, author, status, days, extra) {
      const at = new Date(Date.now() - days * 864e5).toISOString();
      s.documents.push(Object.assign({
        id: id, type: type, patientId: pid, authorId: author, reviewerId: 'u_sup', appointmentId: null, status: status,
        fields: {}, createdAt: at, submittedAt: status === 'draft' ? null : at, history: []
      }, extra));
    };
    const pre = function (pid, extra) {
      const p = s.patients.find(function (x) { return x.id === pid; });
      return L.prefillDoc('pre-assessment', { patient: p, assessment: s.assessments.find(function (a) { return a.patientId === pid; }), goals: s.goals.filter(function (g) { return g.patientId === pid; }) });
    };
    doc('d_ava_pre', 'pre-assessment', 'p_ava', 'u_stu1', 'approved', 55, { fields: pre('p_ava'), history: [{ at: new Date(Date.now() - 50 * 864e5).toISOString(), by: 'u_sup', action: 'approved', note: 'Clear baseline. Good.' }] });
    doc('d_isla_pre', 'pre-assessment', 'p_isla', 'u_stu1', 'returned', 6, { fields: pre('p_isla'), history: [{ at: new Date(Date.now() - 4 * 864e5).toISOString(), by: 'u_sup', action: 'returned', note: 'Please add a word-level baseline for /t/ /d/ and say which cueing you used.' }] });
    doc('d_leo_pre', 'pre-assessment', 'p_leo', 'u_stu2', 'approved', 55, { fields: pre('p_leo') });
    doc('d_maya_pre', 'pre-assessment', 'p_maya', 'u_stu2', 'approved', 55, { fields: pre('p_maya') });
    const ava = s.appointments.find(function (a) { return a.id === 'a_1'; });
    doc('d_ava_lp', 'lesson-plan', 'p_ava', 'u_stu1', 'submitted', 1, { appointmentId: 'a_1', fields: Object.assign(L.prefillDoc('lesson-plan', {
      goals: s.goals.filter(function (g) { return ava.goalIds.indexOf(g.id) >= 0; }),
      materials: s.materials.filter(function (m) { return ['m_artic', 'm_mirror', 'm_tokens'].indexOf(m.id) >= 0; })
    }), { procedure: '1. Warm-up: /s/ in isolation with mirror (5 min)\n2. Picture card naming, initial /s/ (15 min)\n3. Fishing game with /s/ words (10 min)', cueing: 'Visual (mirror) → verbal model → phonetic placement. Token per 5 correct.' }) });
    doc('d_leo_lp', 'lesson-plan', 'p_leo', 'u_stu2', 'draft', 0, { appointmentId: 'a_3', fields: L.prefillDoc('lesson-plan', { goals: s.goals.filter(function (g) { return g.patientId === 'p_leo'; }) }) });
    doc('d_maya_sr', 'session-report', 'p_maya', 'u_stu2', 'submitted', 2, { fields: { subjective: 'Maya arrived chatty and settled quickly.', objective: '• Easy onset in structured sentences: 16/20 (80%), minimal cues', assessment: 'Improving; generalising to picture description.', plan: 'Move to short monologues next week.' } });

    const code = function (pid) { const p = s.patients.find(function (x) { return x.id === pid; }); return p.caseCode + ' (' + L.initials(p.name) + ')'; };
    const msg = function (to, from, days, subject, body, link, kind, extra) {
      s.messages.push(Object.assign({ id: 'msg_' + s.messages.length, to: to, from: from, at: new Date(Date.now() - days * 864e5).toISOString(),
        subject: subject, body: body, link: link, kind: kind, read: false }, extra));
    };
    msg('u_stu1', 'u_sup', 4, 'Pre-assessment returned – ' + code('p_isla'), 'Please add a word-level baseline for /t/ /d/ and say which cueing you used.', '#/doc/d_isla_pre', 'review', { patientId: 'p_isla' });
    msg('u_sup', 'u_stu1', 1, 'Lesson plan submitted – ' + code('p_ava'), 'Ready for your review.', '#/doc/d_ava_lp', 'submitted', { patientId: 'p_ava' });
    msg('u_sup', 'u_stu2', 2, 'Session report submitted – ' + code('p_maya'), 'Ready for your review.', '#/doc/d_maya_sr', 'submitted', { patientId: 'p_maya' });
    msg('u_sup', 'u_diag', 2, 'New referral (Urgent) – ' + code('p_grace'), 'Aspiration risk – please see this week.', '#/cases?tab=allot', 'referral', { patientId: 'p_grace' });
    msg('u_sup', 'u_stu2', 9, 'Session rescheduled by Patient / family – ' + code('p_maya'), 'Reason: School trip. Moved by one day.', '#/session/a_p_maya_6', 'reschedule', { patientId: 'p_maya' });

    // Tom is away tomorrow: his session needs cover.
    s.leave.push({ id: 'lv_tom', userId: 'u_stu2', from: L.addDays(t, 1), to: L.addDays(t, 1), reason: 'University exam', note: '', status: 'requested', createdAt: new Date().toISOString(), apptIds: ['a_8'] });
    s.appointments.find(function (a) { return a.id === 'a_8'; }).coverNeeded = true;
    msg('u_sup', 'u_stu2', 0, 'Leave request – Tom Becker, ' + L.formatDate(L.addDays(t, 1), { weekday: 'short', day: 'numeric', month: 'short' }), 'University exam. 1 session needs cover.', '#/leave', 'leave');

    // Tom has invited Sam to observe today's session.
    s.appointments.find(function (a) { return a.id === 'a_3'; }).observers.push({ userId: 'u_ther', role: 'Observe', status: 'invited', by: 'u_stu2' });
    msg('u_ther', 'u_stu2', 0, 'Invitation to observe – ' + code('p_leo') + ', today 10:30', 'Would you observe my session? I would value feedback on modelling.', '#/session/a_3', 'invite', { apptId: 'a_3', patientId: 'p_leo' });

    seedDepartments(s, t, pat, consentAll, msg);
    seedNewFeatures(s, t);
    // Case code letters: the department each patient first came to.
    Sync.migrateDepartments(s);
    s.patients.forEach(function (p) {
      p.firstDeptId = L.firstDeptOf(s, p);
      if (p.status === 'requested') p.caseCode = '';
      else if (p.caseCode && p.firstDeptId) p.caseCode = p.caseCode.replace(/^[A-Z0-9]+-/, L.deptCodeOf(s.departments, p.firstDeptId) + '-');
    });

    seedBranchesHr(s, t);
    seedApprovals(s, t);
    s.patients.forEach(function (p) { ledgerFromFlags(s, p, 'paper', true); });
    s.audit.push({ at: new Date().toISOString(), userId: '', user: 'System', action: 'Loaded demo data', patientId: null, target: '', detail: '' });
    return s;
  }

  /* ---------- demo: fake patients ---------- */

  const FAKE = {
    child: ['Aarav', 'Ananya', 'Kavin', 'Diya', 'Ishaan', 'Meera', 'Arjun', 'Saanvi', 'Vihaan', 'Nila', 'Rohan', 'Tara', 'Advik', 'Lakshana', 'Kabir', 'Aditi', 'Nikhil', 'Keerthana'],
    adult: ['Ramesh', 'Lakshmi', 'Suresh', 'Kamala', 'Venkatesh', 'Fatima', 'Joseph', 'Parvathi', 'Rajesh', 'Shanthi', 'Mohan', 'Gita', 'Abdul', 'Usha'],
    surname: ['Iyer', 'Nair', 'Reddy', 'Sharma', 'Menon', 'Pillai', 'Rao', 'Gowda', 'Patel', 'Das', 'Khan', 'Fernandes', 'Krishnan', 'Joshi', 'Banerjee', 'Kurian', 'Hegde', 'Subramanian'],
    parent: ['Mrs.', 'Mr.'],
    childCases: [['DLD', 'Expressive and receptive language delay'], ['Speech sound disorder', 'Fronting of /k g/, cluster reduction'], ['Autism', 'Limited joint attention; few spontaneous words'],
      ['Stammering', 'Repetitions and blocks for 8 months'], ['CLP', 'Repaired cleft palate; hypernasality'], ['Hearing loss', 'Bilateral hearing aids since age 2'], ['Childhood apraxia of speech', 'Inconsistent errors, groping']],
    adultCases: [['Stroke – aphasia', 'Left MCA stroke; word-finding difficulty'], ['Stroke – dysarthria', 'Slurred speech after brainstem stroke'], ['Dysphagia', 'Coughing on thin fluids'],
      ["Parkinson's", 'Reduced loudness; monotone'], ['Head & neck cancer', 'After partial glossectomy'], ['Voice', 'Hoarseness; vocal nodules'], ['Dementia', 'Word-finding and conversation difficulties']],
    sources: ['Paediatrician', 'School teacher', 'ENT', 'Neurology ward', 'Parent', 'Anganwadi worker', 'Physician']
  };

  /*
   * Demo only: add fake patients at every stage, spread across everyone so each role has something new to see:
   * waiting for assessment (diagnosticians), referred and waiting to be allotted (supervisors), in therapy with each
   * therapist and student (with goals, sessions and logs), and discharged.
   */
  function generateFake(n) {
    if (WORKSPACE !== 'demo' && !serverInfo.demo) throw new Error('Fake patients can only be added to the demo.');
    const t = L.todayISO(), made = [];
    const pick = function (a) { return a[Math.floor(Math.random() * a.length)]; };
    const staff = function (role) { return state.users.filter(function (u) { return u.role === role; }); };
    const sups = staff('supervisor'), ther = staff('therapist'), stus = staff('student'), diags = staff('diagnostician');
    const clinicians = ther.concat(stus);
    const diag = function () { return (pick(diags.length ? diags : sups) || {}).id || ''; };
    const stages = ['waiting', 'referred', 'active', 'active', 'active', 'discharged'];
    let clinicianTurn = 0;
    for (let i = 0; i < (n || 6); i++) {
      const child = Math.random() < 0.6, cases = pick(child ? FAKE.childCases : FAKE.adultCases);
      const first = pick(child ? FAKE.child : FAKE.adult), last = pick(FAKE.surname);
      const years = child ? 3 + Math.floor(Math.random() * 10) : 25 + Math.floor(Math.random() * 55);
      const status = stages[i % stages.length];
      const who = status === 'active' || status === 'discharged' ? clinicians[clinicianTurn++ % Math.max(clinicians.length, 1)] : null;
      const toStudent = who && who.role === 'student';
      const p = {
        id: L.uid('pat'), name: first + ' ' + last, dob: L.addDays(t, -365 * years - Math.floor(Math.random() * 300)), ageGroup: child ? 'Child' : 'Adult',
        condition: cases[0], diagnosis: cases[1], guardian: child ? pick(FAKE.parent) + ' ' + last : '', contact: 'fake.' + last.toLowerCase() + '@example.com',
        notes: 'Fake demo patient', caseCode: L.caseCode(new Date().getFullYear(), state.settings.nextCaseNo++), status: status,
        assignedTo: who ? who.id : '', supervisorId: toStudent && sups[0] ? sups[0].id : '', assessedBy: status === 'waiting' ? null : diag(),
        referredAt: status === 'waiting' ? null : L.addDays(t, status === 'referred' ? -1 : -40), sessionsAllotted: who ? 10 : 0,
        dischargedAt: status === 'discharged' ? L.addDays(t, -5) : '', registeredAt: new Date().toISOString(), allottedAt: who ? t : '', fake: true,
        reminders: { channel: 'default', phone: '+91 9' + String(Math.floor(1e8 + Math.random() * 9e8)), optIn: false, optInAt: '', optInBy: '' },
        consent: {}
      };
      state.patients.push(p);
      // Consent as a parent or the patient would give it; students only if this case went to a student.
      const decisions = [{ purpose: 'treatment', action: 'grant' }, { purpose: 'records', action: 'grant' },
        { purpose: 'students', action: toStudent || Math.random() < 0.5 ? 'grant' : 'refuse' }, { purpose: 'reports', action: 'grant' },
        { purpose: 'reminders', action: Math.random() < 0.7 ? 'grant' : 'refuse' }, { purpose: 'teaching', action: Math.random() < 0.4 ? 'grant' : 'refuse' }];
      if (status !== 'waiting' || Math.random() < 0.5) {
        recordConsent({ patientId: p.id, decisions: decisions, giver: { name: child ? p.guardian : p.name, relationship: child ? 'parent' : 'self' },
          method: 'signature', language: pick(['en', 'ta', 'hi', 'ml', 'kn']), note: 'Fake demo consent' });
      }
      const assessor = p.assessedBy || diag();
      state.assessments.push({ id: L.uid('ass'), patientId: p.id, assessorId: assessor, date: status === 'waiting' ? t : L.addDays(t, -42), status: status === 'waiting' ? 'draft' : 'completed',
        source: pick(FAKE.sources), reason: cases[1].toLowerCase(), history: '', tests: status === 'waiting' ? '' : 'Standardised assessment; observation',
        findings: status === 'waiting' ? '' : cases[1] + '.', diagnosis: status === 'waiting' ? '' : cases[0], severity: status === 'waiting' ? '' : pick(['Mild', 'Moderate', 'Severe']),
        recommendations: status === 'waiting' ? '' : 'Weekly therapy', frequency: status === 'waiting' ? '' : 'Weekly, 30 min' });
      if (status !== 'waiting') {
        state.referrals.push({ id: L.uid('ref'), patientId: p.id, fromId: assessor, at: p.referredAt, priority: pick(['Routine', 'Routine', 'Soon', 'Urgent']), notes: 'Fake demo referral',
          status: who ? 'allotted' : 'pending', allottedTo: who ? who.id : undefined, allottedBy: who && sups[0] ? sups[0].id : undefined, allottedAt: who ? t : undefined });
      }
      if (who && status === 'active') {
        const gid = L.uid('goa');
        state.goals.push({ id: gid, patientId: p.id, area: child ? 'Expressive language' : 'Expressive language', title: 'Name everyday objects', specific: first + ' will name everyday objects',
          measurable: 'with 80% accuracy', achievable: 'Currently about 40%', relevant: 'Needed at home', timeBound: L.addDays(t, 84), targetAccuracy: 80, status: 'active',
          materialIds: state.materials.slice(0, 2).map(function (m) { return m.id; }), createdAt: L.addDays(t, -14) });
        [-7, 0, 7].forEach(function (d, k) {
          const a = { id: L.uid('app'), patientId: p.id, date: L.addDays(t, d), time: ['09:00', '11:30', '14:00', '15:30'][(i + k) % 4], duration: 30, goalIds: [gid], room: 'Room ' + (1 + i % 3),
            status: d < 0 ? 'attended' : 'scheduled', reschedules: [], observers: [], extraMaterialIds: [] };
          state.appointments.push(a);
          if (d < 0) state.logs.push({ id: L.uid('log'), appointmentId: a.id, patientId: p.id, date: a.date, entries: [{ goalId: gid, trials: 10, correct: 5, accuracy: 50, cueing: 'Moderate', progress: 'emerging' }], notes: 'Fake demo session', homework: '' });
        });
        send([who.id], { kind: 'allotted', patientId: p.id, link: '#/cases/' + p.id, subject: 'New case – ' + p.caseCode + ' (' + L.initials(p.name) + ')', body: 'Fake demo patient allotted to you.' });
      }
      made.push(p);
    }
    audit('Generated fake demo patients', null, made.length + ' patients');
    save();
    return made;
  }

  if (!locked && !REMOTE) keyring = readKeyringPlain();

  window.Store = {
    get state() { return state; },
    isLocked: function () { return locked; },
    isServer: function () { return REMOTE; },
    call: function (method, url, body) { return flush().then(function () { return api(method, url, body); }); },
    ready: ready,
    syncStatus: function () { return status; },
    serverInfo: function () { return serverInfo; },
    onSync: function (fn) { listeners.push(fn); },
    setBusyCheck: function (fn) { busyCheck = fn; },
    reconnect: function () { setStatus('connecting'); return connect().catch(function (e) { setStatus(e.status === 0 ? 'unreachable' : 'signedout'); }); },
    sync: function () { return flush(); },
    hasPassphrase: function () { if (REMOTE) return false; try { return !!cryptoKey || !!localStorage.getItem(ENC_KEY); } catch (e) { return false; } },
    cryptoAvailable: cryptoAvailable,
    setPassphrase: setPassphrase,
    removePassphrase: removePassphrase,
    unlock: unlock,
    lock: lock,
    save: save,
    byId: byId,
    upsert: upsert,
    pathway: pathway,
    mirrorSpeech: function (p) { L.mirrorSpeech(state, p); },
    dept: function (id) { return L.deptOf(state.departments, id); },
    departments: function (all) { return state.departments.filter(function (d) { return all || d.active !== false; }); },
    branches: function (all) { return (state.branches || []).filter(function (b) { return all || b.active !== false; }); },
    branch: function (id) { return L.branchOf(state, id); },
    hrOf: function (uid) { return L.hrRecordOf(state, uid); },
    prefs: function (uid) { return L.prefsOf(state, uid); },
    evaluationsFor: function (pid) { return state.evaluations.filter(function (e) { return e.patientId === pid; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }); },
    evaluation: function (id) { return state.evaluations.find(function (e) { return e.id === id; }); },
    episodesFor: function (pid) { return state.episodes.filter(function (e) { return e.patientId === pid; }); },
    remove: remove,
    audit: audit,
    currentUser: currentUser,
    signIn: signIn,
    signOut: signOut,
    setPassword: setPassword,
    send: send,
    inbox: function (uid) { return state.messages.filter(function (m) { return m.to === uid; }).sort(function (a, b) { return b.at.localeCompare(a.at); }); },
    unread: function (uid) { return state.messages.filter(function (m) { return m.to === uid && !m.read; }).length; },
    appointmentsFor: function (pid) { return state.appointments.filter(function (a) { return a.patientId === pid; }); },
    patientRecord: patientRecord,
    user: function (id) { return state.users.find(function (u) { return u.id === id; }); },
    patient: function (id) { return state.patients.find(function (p) { return p.id === id; }); },
    goal: function (id) { return state.goals.find(function (g) { return g.id === id; }); },
    doc: function (id) { return state.documents.find(function (d) { return d.id === id; }); },
    assessment: function (id) { return state.assessments.find(function (a) { return a.id === id; }); },
    latestAssessment: function (pid) {
      return state.assessments.filter(function (a) { return a.patientId === pid; }).sort(function (a, b) { return b.date.localeCompare(a.date); })[0];
    },
    referralFor: function (pid) { return state.referrals.filter(function (r) { return r.patientId === pid && !r.toDeptId; }).slice(-1)[0]; },
    appointment: function (id) { return state.appointments.find(function (a) { return a.id === id; }); },
    logForAppointment: function (apptId) { return state.logs.find(function (l) { return l.appointmentId === apptId; }); },
    logsForPatient: function (pid) { return state.logs.filter(function (l) { return l.patientId === pid; }); },
    goalsForPatient: function (pid) { return state.goals.filter(function (g) { return g.patientId === pid; }); },
    docsForPatient: function (pid) { return state.documents.filter(function (d) { return d.patientId === pid; }); },
    appointmentsOn: function (date) {
      return state.appointments.filter(function (a) { return a.date === date; })
        .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
    },
    /* The next case code, lettered for the department the patient first comes to. */
    nextCaseCode: function (deptId) { return L.caseCode(new Date().getFullYear(), state.settings.nextCaseNo++, L.deptCodeOf(state.departments, deptId)); },
    setPacked: function (date, mid, val) {
      state.packed[date] = state.packed[date] || {};
      if (val) state.packed[date][mid] = true; else delete state.packed[date][mid];
      save();
    },
    exportJSON: function () { return JSON.stringify(state, null, 2); },
    exportBackup: exportBackup,
    importBackup: function (text, password) { return Promise.resolve().then(function () { return importBackup(text, password); }); },
    openBackup: openBackup,
    workspace: function () { return REMOTE ? (serverInfo.demo ? 'demo' : 'clinic') : WORKSPACE; },
    demoRefreshed: function () { const r = demoRefreshed; demoRefreshed = false; return r; },
    isDemo: function () { return REMOTE ? !!serverInfo.demo : WORKSPACE === 'demo'; },
    chooseWorkspace: function (ws) {
      try { localStorage.setItem(WS_KEY, ws); sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* storage blocked */ }
      location.reload();
    },
    createFirstSupervisor: createFirstSupervisor,
    recordConsent: recordConsent,
    addFile: addFile,
    openFile: openFile,
    fileTo: fileTo,
    deleteFile: deleteFile,
    takeSharedFiles: takeSharedFiles,
    fileStoredHere: function (id) { return blobGet(id).then(function (b) { return !!b; }); },
    FILE_MAX: FILE_MAX,
    fileTypeOk: function (t) { return FILE_TYPES.test(t || ''); },
    cleanStart: cleanStart,
    generateFake: generateFake,
    exportKeyFile: exportKeyFile,
    openBundle: openBundle,
    erasePatient: erasePatient,
    runRetention: runRetention,
    hasKey: function (pid) { return !!keyring[pid]; },
    keyCount: function () { return Object.keys(keyring).length; },
    // Local: the last write to this device. Clinic server: send what changed now (an approval must arrive before the erasure it allows).
    flush: function () { return REMOTE ? flush() : writing; },
    storageReport: function () {
      const rows = [];
      if (REMOTE) {
        rows.push({ what: 'Patient and clinic data', where: 'The clinic server (' + location.host + '), in its data folder', key: 'clinic-data.json', bytes: new Blob([JSON.stringify(state)]).size, encrypted: !!serverInfo.encryptedAtRest });
        rows.push({ what: 'Per-patient keys', where: 'The clinic server, in a separate file', key: 'patient-keys.json', bytes: 0, encrypted: !!serverInfo.encryptedAtRest });
        rows.push({ what: 'On this device', where: 'Only in memory while you are signed in, plus display preferences', key: PREFS_KEY, bytes: 0, encrypted: false });
        return rows;
      }
      const size = function (v) { return v ? new Blob([v]).size : 0; };
      const get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
      const data = get(KEY), encData = get(ENC_KEY), ring = get(KEYRING_KEY);
      rows.push({ what: 'Patient and clinic data', where: 'This browser\'s local storage', key: encData ? ENC_KEY : KEY, bytes: size(encData || data), encrypted: !!encData });
      let ringEnc = false;
      try { ringEnc = !!(ring && JSON.parse(ring).enc); } catch (e) { /* ignore */ }
      rows.push({ what: 'Per-patient keys (' + Object.keys(keyring).length + ')', where: 'This browser\'s local storage, kept apart from the data', key: KEYRING_KEY, bytes: size(ring), encrypted: ringEnc });
      let sess = null;
      try { sess = sessionStorage.getItem(SESSION_KEY); } catch (e) { /* ignore */ }
      rows.push({ what: 'Who is signed in', where: 'This browser tab only (cleared when the tab closes)', key: SESSION_KEY, bytes: size(sess), encrypted: false });
      return rows;
    },
    rawStorage: function () {
      const out = [];
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.indexOf(KEY) === 0) out.push(localStorage.getItem(k)); } } catch (e) { /* blocked */ }
      return out.join('\n');
    },
    importJSON: function (text) { return restoreInner(JSON.parse(text)); },
    clearAll: function () {
      blobClear();
      const users = state.users, me = state.settings.currentUserId, receipts = state.deletionReceipts, n = state.patients.length;
      state = blank();
      state.users = users; state.settings.currentUserId = me;
      keyring = {};
      persistKeyring();
      state.deletionReceipts = receipts.concat([{ id: 'DR-' + L.todayISO().replace(/-/g, '') + '-ALL', recordId: '*', caseCode: 'All ' + n + ' patients',
        erasedAt: new Date().toISOString(), erasedBy: (users.find(function (u) { return u.id === me; }) || {}).name || 'System', reason: 'All patient data deleted',
        destroyed: ['All patient records'], keyDestroyed: 'All patient keys destroyed – every backup is unreadable for patient data' }]);
      save();
    },
    demoPassword: 'demo1234',
    resetDemo: function () {
      blobClear();
      const cur = state.settings.currentUserId;
      keyring = {};
      persistKeyring();
      const meBefore = state.users.find(function (u) { return u.id === cur; });
      state = seed();
      // On a clinic server, keep the signed-in account so they stay signed in.
      if (REMOTE && meBefore && !state.users.some(function (u) { return u.id === cur; })) state.users.unshift(meBefore);
      if (state.users.some(function (u) { return u.id === cur; })) state.settings.currentUserId = cur;
      save();
    }
  };
})();
