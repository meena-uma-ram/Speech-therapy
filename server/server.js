#!/usr/bin/env node
/*
 * TJS clinic server: keeps one shared copy of the clinic's records on this computer's disk and
 * serves the app to everyone's browser. Each person signs in; the server sends them only what their role may see,
 * checks every change against the same rules, and pushes updates to everyone who is signed in.
 *
 * No dependencies beyond Node.js 18+.  Usage: see docs/SERVER-SETUP.md, or `node server/server.js --help`.
 *
 * Copyright (C) 2026 Meenakshi Ramesh. Licensed under the GNU AGPL v3 or later (see LICENSE), with additional terms under section 7 (author credit): see NOTICE.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const Sync = require('../js/sync.js');
const Mailer = require('./mailer.js');
const L = require('../js/logic.js');

const ROOT = path.join(__dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const PW_ITERATIONS = 100000; // same as the browser (js/store.js)
const SESSION_IDLE_MS = 60 * 60 * 1000;
const SESSION_MAX_MS = 14 * 60 * 60 * 1000;
const MAX_BODY = 25 * 1024 * 1024;
const MAX_FILE = 25 * 1024 * 1024;
const FILE_TYPES = /^(image\/(jpeg|png|webp|gif)|application\/pdf|audio\/(ogg|mpeg|mp4|aac|wav|x-wav|webm|x-m4a|opus)|video\/(mp4|webm|3gpp|quicktime))$/;
const FILE_ID = /^fil_[a-z0-9]{6,40}$/;
const MAX_PASSWORD = 1024; // longer is not a password, just work for the hash function
const LOGIN_FAILS = 5, LOGIN_HOLD_MS = 5 * 60 * 1000;      // per account
const IP_FAILS = 30, IP_WINDOW_MS = 15 * 60 * 1000;        // per address, across accounts

/* ---------- options ---------- */

function parseArgs(argv) {
  const o = {
    port: Number(process.env.PORT) || 8080, host: process.env.HOST || '0.0.0.0',
    data: process.env.THERAPY_DATA_DIR || path.join(ROOT, 'clinic-data'),
    tlsCert: process.env.TLS_CERT || '', tlsKey: process.env.TLS_KEY || '',
    source: process.env.THERAPY_SOURCE_URL || (PKG.repository && PKG.repository.url) || '',
    demo: false, initAdmin: null, help: false
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '--port') o.port = Number(next());
    else if (a === '--host') o.host = next();
    else if (a === '--data') o.data = path.resolve(next());
    else if (a === '--tls-cert') o.tlsCert = next();
    else if (a === '--tls-key') o.tlsKey = next();
    else if (a === '--source') o.source = next();
    else if (a === '--demo') o.demo = true;
    else if (a === '--init-admin') o.initAdmin = { name: next(), email: next() };
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error('Unknown option ' + a);
  }
  return o;
}

const HELP = `TJS clinic server

  node server/server.js [options]

  --init-admin "Name" email   Create the first supervisor account and print a temporary password, then exit
  --demo                      Start with the demo clinic if there is no data yet (password demo1234)
  --port 8080                 Port to listen on (env PORT)
  --host 0.0.0.0              Address to listen on, e.g. this computer's Tailscale address (env HOST)
  --data ./clinic-data        Folder for the clinic's data (env THERAPY_DATA_DIR)
  --tls-cert file --tls-key file   Serve over HTTPS (env TLS_CERT, TLS_KEY)
  --source URL                Where users can get the source code (AGPL section 13)

  Set THERAPY_DATA_PASSPHRASE to encrypt the data files on disk (AES-256-GCM). If it is lost, the data is lost.
`;

/* ---------- storage on disk ---------- */

function makeVault(dir, passphrase) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keyCache = {};
  function keyFor(salt) {
    const id = salt.toString('base64');
    if (!keyCache[id]) keyCache[id] = crypto.scryptSync(passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return keyCache[id];
  }
  let salt = null;
  function read(name) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) return null;
    const box = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!box.enc) {
      if (passphrase) console.warn('Note: ' + name + ' is not encrypted yet; it will be encrypted on the next save.');
      return box.data;
    }
    if (!passphrase) throw new Error(name + ' is encrypted. Set THERAPY_DATA_PASSPHRASE to open it.');
    salt = Buffer.from(box.salt, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(salt), Buffer.from(box.iv, 'base64'));
    d.setAAD(Buffer.from(name));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    try { return JSON.parse(Buffer.concat([d.update(Buffer.from(box.ct, 'base64')), d.final()]).toString('utf8')); }
    catch (e) { throw new Error('Could not decrypt ' + name + ': wrong THERAPY_DATA_PASSPHRASE?'); }
  }
  // Write to a temporary file and rename, so a crash or power cut never leaves half a file.
  function write(name, data) {
    let box;
    if (passphrase) {
      salt = salt || crypto.randomBytes(16);
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', keyFor(salt), iv);
      c.setAAD(Buffer.from(name));
      const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
      box = { format: 'therapy-planner-server', v: 1, enc: true, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
    } else box = { format: 'therapy-planner-server', v: 1, enc: false, data: data };
    const file = path.join(dir, name), tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(box), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  // Files (scanned reports, photos, recordings): one file each in files/, encrypted with a key of their own salt.
  const filesDir = path.join(dir, 'files');
  fs.mkdirSync(filesDir, { recursive: true, mode: 0o700 });
  // Ids come from records people send, so only the app's own id shape ever becomes a file name (no ../ or other folders).
  const fileName = (id) => {
    if (typeof id !== 'string' || !FILE_ID.test(id)) throw Object.assign(new Error('Bad file id'), { status: 400 });
    return path.join(filesDir, id + '.bin');
  };
  function writeFile(id, buf) {
    let out;
    if (passphrase) {
      const fsalt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', keyFor(fsalt), iv);
      c.setAAD(Buffer.from(id));
      const ct = Buffer.concat([c.update(buf), c.final()]);
      out = Buffer.concat([Buffer.from('TJSF1'), fsalt, iv, c.getAuthTag(), ct]);
    } else out = Buffer.concat([Buffer.from('TJSF0'), buf]);
    fs.writeFileSync(fileName(id) + '.tmp', out, { mode: 0o600 });
    fs.renameSync(fileName(id) + '.tmp', fileName(id));
  }
  function readFile(id) {
    const b = fs.readFileSync(fileName(id));
    if (b.subarray(0, 5).toString() === 'TJSF0') return b.subarray(5);
    if (!passphrase) throw new Error('This file is encrypted. Set THERAPY_DATA_PASSPHRASE.');
    const fsalt = b.subarray(5, 21), iv = b.subarray(21, 33), tag = b.subarray(33, 49);
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(fsalt), iv);
    d.setAAD(Buffer.from(id)); d.setAuthTag(tag);
    return Buffer.concat([d.update(b.subarray(49)), d.final()]);
  }
  function hasFile(id) { return typeof id === 'string' && FILE_ID.test(id) && fs.existsSync(fileName(id)); }
  function listFiles() { return fs.readdirSync(filesDir).filter((f) => FILE_ID.test(f.slice(0, -4)) && f.endsWith('.bin')).map((f) => ({ id: f.slice(0, -4), mtime: fs.statSync(path.join(filesDir, f)).mtimeMs })); }
  function deleteFile(id) { try { fs.unlinkSync(fileName(id)); } catch (e) { /* already gone, or not a file id */ } }
  return { read: read, write: write, dir: dir, writeFile: writeFile, readFile: readFile, hasFile: hasFile, listFiles: listFiles, deleteFile: deleteFile };
}

/* ---------- passwords and sessions ---------- */

function hashPassword(pass, saltB64) {
  const salt = saltB64 ? Buffer.from(saltB64, 'base64') : crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(String(pass), salt, PW_ITERATIONS, 32, 'sha256');
  return { pwSalt: salt.toString('base64'), pwHash: hash.toString('base64') };
}
function checkPassword(u, pass) {
  const h = Buffer.from(hashPassword(pass, u.pwSalt).pwHash, 'base64'), want = Buffer.from(u.pwHash, 'base64');
  return h.length === want.length && crypto.timingSafeEqual(h, want);
}
// Unknown accounts cost the same hashing time as known ones, so response time does not tell which emails have accounts.
const DUMMY_USER = Object.assign({ id: '' }, hashPassword(crypto.randomBytes(16).toString('hex')));
function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(12), (b) => chars[b % chars.length]).join('').replace(/(.{4})(?!$)/g, '$1-');
}

/* ---------- shape of incoming records ---------- */

/*
 * The app writes record ids and links into HTML attributes, and other people's records reach every browser through the server,
 * so the server refuses records whose ids or links could carry markup. Only values that change are checked: a record already on
 * disk with an older, odd value can still be edited or deleted. Returns why a change is refused, or ''.
 */
const TOKEN = /^[\w-]{1,100}$/;
// Fields that hold another record's id (not names: erasedBy, givenBy hold people's names; messageId is the mail server's).
const ID_FIELD = /^(id|(?!message|record)\w+Id|by|addedBy|createdBy|allottedBy|recordedBy|assessedBy|coverBy|assignedTo|allottedTo)$/;
const ID_LIST = /^(\w*Ids|attendees)$/;
function unsafeChange(op, s) {
  if (!op || typeof op !== 'object' || typeof op.c !== 'string') return 'Malformed change';
  if (op.k !== undefined && (typeof op.k !== 'string' || !op.k || op.k.length > 100)) return 'Malformed change';
  if (op.id === undefined) return '';
  if (typeof op.id !== 'string') return 'Malformed change';
  const list = Array.isArray(s[op.c]) ? s[op.c] : [];
  const old = list.find((x) => x && x.id === op.id);
  if (!old && !TOKEN.test(op.id)) return 'Record ids may contain only letters, digits, _ and -';
  if (op.del) return '';
  const v = op.v;
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.id !== op.id) return 'Malformed change';
  const changed = (k) => !old || JSON.stringify(old[k]) !== JSON.stringify(v[k]);
  const okId = (x) => x == null || x === '' || (typeof x === 'string' && TOKEN.test(x));
  for (const k of Object.keys(v)) {
    if (!changed(k)) continue;
    const x = v[k];
    if (ID_FIELD.test(k) && !okId(x)) return 'Malformed reference in ' + k;
    if (op.c === 'messages' && (k === 'to' || k === 'from') && !okId(x)) return 'Malformed reference in ' + k;
    if (ID_LIST.test(k) && x != null && !(Array.isArray(x) && x.every(okId))) return 'Malformed reference in ' + k;
    if (k === 'observers' && x != null && !(Array.isArray(x) && x.every((o) => o && typeof o === 'object' && okId(o.userId)))) return 'Malformed reference in observers';
    // The same rule as the app's form: an https:// link of a known meeting app.
    if (k === 'meetingUrl' && x && !(typeof x === 'string' && L.meetingLink(x))) return 'Meeting links must be https:// links of a meeting app';
    if (op.c === 'messages' && k === 'link' && x && !(typeof x === 'string' && /^#\/[^"'<>\s`]*$/.test(x))) return 'Message links must point inside the app';
    if (op.c === 'attachments' && k === 'type' && !(typeof x === 'string' && FILE_TYPES.test(x))) return 'Only photos, PDFs, audio and video can be added.';
  }
  return '';
}

/* ---------- the server ---------- */

function createServer(opts) {
  const vault = makeVault(opts.data, process.env.THERAPY_DATA_PASSPHRASE || '');
  let db = vault.read('clinic-data.json');
  let keys = vault.read('patient-keys.json') || {};
  if (!db) {
    db = { version: 1, state: opts.demo ? require('./demo.js')() : emptyState() };
    vault.write('clinic-data.json', db);
  }
  Sync.ensureIds(db.state);
  ['attachments', 'consents', 'events', 'letters'].forEach((k) => { if (!Array.isArray(db.state[k])) db.state[k] = []; });
  const sessions = new Map(); // token -> { userId, created, seen }
  const failures = new Map(); // 'u:' + login -> { n, until, last }; 'ip:' + address -> { n, since }
  const streams = new Set();
  const uploading = new Set(); // file ids being received right now
  const sending = new Set();   // letter ids being emailed right now
  const secure = !!(opts.tlsCert && opts.tlsKey);
  const logFile = path.join(vault.dir, 'access.log');

  // Accountability: who did what and when. Never patient names or clinical content.
  function log(req, user, action, detail) {
    const line = JSON.stringify({ at: new Date().toISOString(), ip: req ? req.socket.remoteAddress : '', user: user ? user.id : '', role: user ? user.role : '', action: action, detail: detail || '' });
    fs.appendFile(logFile, line + '\n', { mode: 0o600 }, () => {});
  }

  function persist() { vault.write('clinic-data.json', db); }

  /* Erasure (one patient, "delete all" or a clean start sent as a batch): the access log keeps what was done, but each erased
   * patient's name, and their guardian's, is replaced by the case code. Returns how many entries changed. */
  function scrubAudit(patients) {
    let n = 0;
    patients.forEach((p) => {
      const code = String(p.caseCode || 'erased patient');
      const names = [p.name, p.guardian, p.guardianName].filter((x) => typeof x === 'string' && x.trim().length >= 2).map((x) => x.trim());
      if (!names.length) return;
      const re = new RegExp(names.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
      (db.state.audit || []).forEach((e) => {
        ['detail', 'target', 'action'].forEach((k) => {
          if (typeof e[k] === 'string' && (re.lastIndex = 0, re.test(e[k]))) { e[k] = e[k].replace(re, code); n++; }
        });
      });
    });
    return n;
  }
  function persistKeys() { vault.write('patient-keys.json', keys); }

  /* ---------- email: the clinic's own account, kept in its own encrypted file, never sent to browsers ---------- */

  let mail = vault.read('mail-settings.json') || {};
  const outbox = []; // demo: messages are captured here instead of being sent
  function persistMail() { vault.write('mail-settings.json', mail); }
  function mailReady() { return !!(mail.host && mail.from && (mail.user ? mail.password : true)); }
  function publicMail() {
    const o = Object.assign({}, mail, { hasPassword: !!mail.password, ready: mailReady() || !!db.state.seeded, demo: !!db.state.seeded });
    delete o.password;
    return o;
  }
  function deliver(msg) {
    if (db.state.seeded) {
      outbox.unshift(Object.assign({ at: new Date().toISOString(), attachments: (msg.attachments || []).map((a) => a.filename) }, { to: msg.to, subject: msg.subject, text: msg.text }));
      outbox.length = Math.min(outbox.length, 50);
      return Promise.resolve({ messageId: '<demo-' + crypto.randomBytes(6).toString('hex') + '@tjs>', response: 'Demo: captured, not sent' });
    }
    if (!mailReady()) return Promise.reject(new Error('Email is not set up yet (Privacy → Email).'));
    return (opts.sendMail || Mailer.send)(mail, msg);
  }
  function clinicName() { return (db.state.settings.messaging && db.state.settings.messaging.clinicName) || 'the clinic'; }
  function emailIn(text) { const m = /[^\s<>,;]+@[^\s<>,;]+\.[a-z]{2,}/i.exec(text || ''); return m ? m[0] : ''; }
  function changed() { db.version++; persist(); broadcast(); }

  /* Tomorrow's email reminders: patients who agreed to reminders and gave an email, not yet reminded on any channel. */
  function emailReminders(now) {
    const r = mail.reminders || {};
    const day = new Date(now.getTime() + (Number(r.daysAhead) || 1) * 864e5);
    const iso = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
    const ms = db.state.settings.messaging || {};
    const tpl = ms.emailTemplate || 'Hello,\n\nThis is a reminder of your appointment at {clinic} on {day} at {time}.\n\nDetails: {link}\n\nIf you cannot come, please let us know.\n\n{clinic}';
    const jobs = db.state.appointments.filter((a) => a.date === iso && a.status === 'scheduled').map((a) => {
      const p = db.state.patients.find((x) => x.id === a.patientId);
      const to = p && p.reminders && p.reminders.optIn && p.reminders.channel !== 'none' && emailIn(p.contact);
      const done = db.state.reminders.some((x) => x.apptId === a.id && x.date === a.date && x.time === a.time && x.status === 'sent');
      return to && !done ? { a: a, p: p, to: to } : null;
    }).filter(Boolean);
    const vars = (a) => ({ clinic: clinicName(), day: L.formatDate(a.date, { weekday: 'short', day: 'numeric', month: 'short' }), date: L.formatDate(a.date, { day: 'numeric', month: 'short', year: 'numeric' }), time: L.formatTime(a.time), link: ms.portalLink || '', meeting: a.meetingUrl || '' });
    return jobs.reduce((pr, j) => pr.then((out) => deliver({ to: [j.to], subject: 'Appointment reminder – ' + clinicName(), text: L.fillTemplate(tpl, vars(j.a)) }).then((res) => {
      db.state.reminders.push({ id: L.uid('rem'), patientId: j.p.id, apptId: j.a.id, date: j.a.date, time: j.a.time, channel: 'email', status: 'sent', sentAt: new Date().toISOString(), by: 'system', messageId: res.messageId });
      out.sent++; return out;
    }, (e) => {
      db.state.reminders.push({ id: L.uid('rem'), patientId: j.p.id, apptId: j.a.id, date: j.a.date, time: j.a.time, channel: 'email', status: 'failed', sentAt: new Date().toISOString(), by: 'system', error: String(e.message).slice(0, 200) });
      out.failed++; return out;
    })), Promise.resolve({ sent: 0, failed: 0, date: iso })).then((out) => {
      mail.lastReminderRun = { at: new Date().toISOString(), date: iso, sent: out.sent, failed: out.failed };
      persistMail();
      if (out.sent || out.failed) changed();
      log(null, null, 'Email reminders', iso + ': ' + out.sent + ' sent, ' + out.failed + ' failed');
      return out;
    });
  }
  // Check once a minute; run once a day at the chosen time (the server computer's clock).
  let running = false;
  const reminderClock = setInterval(() => {
    const r = mail.reminders || {}, now = new Date();
    if (!r.enabled || running || !(mailReady() || db.state.seeded)) return;
    const today = now.toISOString().slice(0, 10), hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    if (hhmm < (r.time || '18:00') || (mail.lastReminderRun && mail.lastReminderRun.at.slice(0, 10) === today)) return;
    running = true;
    emailReminders(now).then(() => { running = false; }, () => { running = false; });
  }, 60000);
  reminderClock.unref();
  // Forget expired sessions and old failed sign-ins, so neither map grows without end.
  const housekeeping = setInterval(() => {
    const now = Date.now();
    for (const [t, s] of sessions) if (now - s.seen > SESSION_IDLE_MS || now - s.created > SESSION_MAX_MS) { sessions.delete(t); endStreams((st) => st.token === t); }
    // An account's count of wrong passwords lasts until a good sign-in, or a day without further tries.
    for (const [k, f] of failures) if (k.startsWith('ip:') ? now - f.since >= IP_WINDOW_MS : now - f.last > 24 * 60 * 60 * 1000) failures.delete(k);
  }, 60000);
  housekeeping.unref();
  function userById(id) { return db.state.users.find((u) => u.id === id); }

  function sessionFor(req) {
    const m = /(?:^|;\s*)tp_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
    if (!m) return null;
    const s = sessions.get(m[1]), now = Date.now();
    if (!s || now - s.seen > SESSION_IDLE_MS || now - s.created > SESSION_MAX_MS || !userById(s.userId)) { sessions.delete(m[1]); return null; }
    s.seen = now;
    return { token: m[1], user: userById(s.userId) };
  }
  function endStreams(which) {
    for (const st of streams) if (which(st)) { streams.delete(st); try { st.res.end(); } catch (e) { /* already closed */ } }
  }
  // Sign someone out everywhere (except, optionally, the session they are using now).
  function endSessionsOf(userId, keepToken) {
    for (const [t, s] of sessions) if (s.userId === userId && t !== keepToken) sessions.delete(t);
    endStreams((st) => st.userId === userId && st.token !== keepToken);
  }
  function cookie(token, maxAge) {
    return 'tp_session=' + token + '; Path=/; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : '') + (maxAge === 0 ? '; Max-Age=0' : '');
  }

  function broadcast() {
    for (const st of streams) st.res.write('data: ' + JSON.stringify({ version: db.version }) + '\n\n');
  }

  const STATIC = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '': 'text/plain; charset=utf-8' };
  const ALLOWED = /^\/(index\.html|sw\.js|manifest\.webmanifest|LICENSE|NOTICE|css\/[\w.-]+\.css|js\/[\w.-]+\.js|icons\/[\w.-]+\.(svg|png))$/;

  function headers(type, extra) {
    return Object.assign({
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-cache'
    }, secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}, extra || {});
  }
  function json(res, status, body, extra) { res.writeHead(status, headers('application/json; charset=utf-8', Object.assign({ 'Cache-Control': 'no-store' }, extra))); res.end(JSON.stringify(body)); }

  function serveStatic(req, res, pathname) {
    if (pathname === '/') pathname = '/index.html';
    if (!ALLOWED.test(pathname)) { res.writeHead(404, headers('text/plain')); res.end('Not found'); return; }
    fs.readFile(path.join(ROOT, pathname), (err, buf) => {
      if (err) { res.writeHead(404, headers('text/plain')); res.end('Not found'); return; }
      // Tell the app it is talking to a clinic server (it then keeps no patient data on the device).
      if (pathname === '/index.html') buf = Buffer.from(buf.toString('utf8').replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="therapy-server" content="1">'));
      res.writeHead(200, headers(STATIC[path.extname(pathname)] || STATIC['']));
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  }

  /* The request body, at most `max` bytes. Too large: refused before reading when the length is declared, otherwise as soon as
   * it passes the limit; the rest is not kept, and the connection is closed once the refusal has been sent (see `fail`). */
  function readRaw(req, max, tooLarge) {
    return new Promise((resolve, reject) => {
      const big = () => Object.assign(new Error(tooLarge || 'Too large'), { status: 413, close: true });
      if (Number(req.headers['content-length']) > max) { req.resume(); reject(big()); return; }
      let size = 0, over = false; const chunks = [];
      req.on('data', (c) => {
        if (over) return;
        size += c.length;
        if (size > max) { over = true; chunks.length = 0; reject(big()); } else chunks.push(c);
      });
      req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
      req.on('error', reject);
    });
  }
  // A JSON object (not an array, a string or null), so handlers can read fields from it.
  async function readBody(req) {
    const raw = await readRaw(req, MAX_BODY);
    let body;
    try { body = raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch (e) { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('Bad JSON'), { status: 400 });
    return body;
  }

  // A stored file that no record points to (deleted, or its patient erased) is removed; fresh uploads get 15 minutes to be described.
  function sweepNow(ids) { ids.forEach((id) => vault.deleteFile(id)); }

  function info() {
    return { app: 'TJS', version: PKG.version, license: 'AGPL-3.0-or-later', author: 'Meenakshi Ramesh', source: opts.source, clinic: db.state.settings.messaging && db.state.settings.messaging.clinicName || '',
      encryptedAtRest: !!process.env.THERAPY_DATA_PASSPHRASE, https: secure, demo: !!db.state.seeded,
      demoAccounts: db.state.seeded ? db.state.users.map((u) => ({ login: u.email || u.name, name: u.name, role: u.role })) : null };
  }

  async function api(req, res, pathname) {
    // Changes must be same-origin JSON: a cross-site form or script cannot send these.
    const fileRoute = /^\/api\/files\/(fil_[a-z0-9]{6,40})$/.exec(pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // A cross-site page can send neither JSON nor a custom header without the browser asking this server first.
      if (fileRoute ? req.headers['x-tjs-upload'] !== '1' : !/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
      const origin = req.headers.origin;
      if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return json(res, 403, { error: 'Cross-site request refused' });
    }
    if (pathname === '/api/info') return json(res, 200, info());

    if (pathname === '/api/login' && req.method === 'POST') {
      const body = await readBody(req);
      const login = String(body.login || '').trim().toLowerCase().slice(0, 320), password = String(body.password || '');
      const ukey = 'u:' + login, ipkey = 'ip:' + (req.socket.remoteAddress || ''), now = Date.now();
      const f = failures.get(ukey), fi = failures.get(ipkey);
      if ((f && f.until > now) || (fi && fi.n >= IP_FAILS && now - fi.since < IP_WINDOW_MS)) return json(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
      const u = login ? db.state.users.find((x) => (x.email || '').toLowerCase() === login || String(x.name || '').toLowerCase() === login) : null;
      // Every account has a password; one without (never set) cannot sign in. The hash is always worked out (see DUMMY_USER).
      const known = !!(u && u.pwHash && u.pwSalt);
      const match = password.length <= MAX_PASSWORD && checkPassword(known ? u : DUMMY_USER, password);
      if (!(known && match)) {
        const n = (f ? f.n : 0) + 1;
        failures.set(ukey, { n: n, until: n >= LOGIN_FAILS ? now + LOGIN_HOLD_MS : 0, last: now });
        failures.set(ipkey, fi && now - fi.since < IP_WINDOW_MS ? { n: fi.n + 1, since: fi.since } : { n: 1, since: now });
        log(req, null, 'Failed sign-in');
        return json(res, 401, { error: 'Email or password not recognised.' });
      }
      failures.delete(ukey);
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, { userId: u.id, created: Date.now(), seen: Date.now() });
      log(req, u, 'Signed in');
      return json(res, 200, { user: Sync.publicUser(u) }, { 'Set-Cookie': cookie(token) });
    }

    const sess = sessionFor(req);
    if (!sess) return json(res, 401, { error: 'Not signed in' });
    const me = sess.user;
    // Someone still on a temporary password may look, but changes nothing (files, email, keys) until they choose their own.
    if (me.mustChange && req.method !== 'GET' && req.method !== 'HEAD' && pathname !== '/api/password' && pathname !== '/api/logout') return json(res, 403, { error: 'Choose your own password first' });

    if (pathname === '/api/logout' && req.method === 'POST') {
      sessions.delete(sess.token);
      endStreams((st) => st.token === sess.token);
      log(req, me, 'Signed out');
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (pathname === '/api/state' && req.method === 'GET') {
      const view = Sync.viewFor(me, db.state);
      log(req, me, 'Opened records', view.patients.length + ' patients visible');
      return json(res, 200, { version: db.version, me: me.id, state: view, keys: me.role === 'supervisor' ? keys : null });
    }
    if (pathname === '/api/changes' && req.method === 'POST') {
      const body = await readBody(req);
      if (!Array.isArray(body.ops)) return json(res, 400, { error: 'No changes' });
      const filesBefore = new Set(db.state.attachments.map((a) => a.id));
      const refused = [], ops = [], at = []; // at[j]: the position in body.ops of ops[j], so refusals name what the browser sent
      body.ops.forEach((op, i) => {
        const why = unsafeChange(op, db.state);
        if (why) refused.push({ i: i, c: op && typeof op.c === 'string' ? op.c : undefined, reason: why });
        // Real patients only once the data on disk is encrypted (the demo is fake data).
        else if (!process.env.THERAPY_DATA_PASSPHRASE && !db.state.seeded && op.c === 'patients' && !op.del && !db.state.patients.some((p) => p.id === op.id)) refused.push({ i: i, c: 'patients', reason: 'Set THERAPY_DATA_PASSPHRASE on the server before adding patients' });
        else { ops.push(op); at.push(i); }
      });
      // Who might be erased in this batch, as they were before: their names are taken out of the access log below.
      const named = {};
      ops.forEach((op) => { const p = op && op.c === 'patients' && op.del && db.state.patients.find((x) => x.id === op.id); if (p) named[p.id] = p; });
      const r = Sync.applyFrom(me, db.state, ops);
      r.rejected.forEach((x) => { x.i = at[x.i]; });
      const scrubbed = scrubAudit(r.erased.map((pid) => named[pid]).filter(Boolean));
      r.rejected = r.rejected.concat(refused).sort((a, b) => a.i - b.i);
      if (r.applied) {
        r.erased.forEach((pid) => { delete keys[pid]; });
        if (r.erased.length) persistKeys();
        // Files of erased patients, and deleted files, go at once: only those whose record this batch really removed,
        // so a refused delete (or one for a colleague's fresh, not yet described upload) removes nothing.
        const live = new Set(db.state.attachments.map((a) => a.id));
        sweepNow([...filesBefore].filter((id) => !live.has(id)));
        sweepNow(vault.listFiles().filter((f) => !live.has(f.id) && Date.now() - f.mtime > 15 * 60 * 1000).map((f) => f.id));
        // A scrubbed log counts as one more version, so the browser that sent the batch reloads it instead of keeping the names.
        db.version += scrubbed ? 2 : 1;
        persist();
        broadcast();
      }
      const counts = Object.create(null);
      body.ops.forEach((op) => { const c = op && typeof op.c === 'string' ? op.c.slice(0, 40) : '?'; counts[c] = (counts[c] || 0) + 1; });
      log(req, me, 'Changed records', Object.keys(counts).map((k) => k + '×' + counts[k]).join(' ') + (r.rejected.length ? ' · ' + r.rejected.length + ' refused' : ''));
      return json(res, 200, { version: db.version, applied: r.applied, rejected: r.rejected });
    }
    if (pathname === '/api/password' && req.method === 'POST') {
      const body = await readBody(req);
      const target = userById(body.userId);
      if (!target) return json(res, 404, { error: 'No such account' });
      if (target.id !== me.id && me.role !== 'supervisor') return json(res, 403, { error: 'Only a supervisor can reset someone else\'s password' });
      if (typeof body.password !== 'string' || body.password.length < 8) return json(res, 400, { error: 'Use at least 8 characters.' });
      if (body.password.length > MAX_PASSWORD) return json(res, 400, { error: 'Use at most ' + MAX_PASSWORD + ' characters.' });
      // Changing your own password (other than the first, temporary one) needs the current one, so a borrowed session can't take the account.
      if (target.id === me.id && !me.mustChange && !(typeof body.current === 'string' && body.current.length <= MAX_PASSWORD && checkPassword(me, body.current))) return json(res, 403, { error: 'Enter your current password.' });
      Object.assign(target, hashPassword(body.password), { mustChange: target.id === me.id ? false : !!body.mustChange });
      // A new password signs out every other session of that account (on your own: all but this one).
      endSessionsOf(target.id, target.id === me.id ? sess.token : undefined);
      db.version++;
      persist();
      broadcast();
      log(req, me, target.id === me.id ? 'Set own password' : 'Reset password', target.id);
      return json(res, 200, { ok: true, version: db.version });
    }
    if (fileRoute && req.method === 'PUT') {
      const id = fileRoute[1], type = String(req.headers['content-type'] || '');
      if (!FILE_TYPES.test(type)) return json(res, 415, { error: 'Only photos, PDFs, audio and video can be added.' });
      // A record may already name this id (its file lost, or the record sent first): only the person who added it may supply the contents.
      const rec = db.state.attachments.find((a) => a.id === id);
      if (vault.hasFile(id) || uploading.has(id) || (rec && rec.addedBy !== me.id)) return json(res, 409, { error: 'That file already exists' });
      if (!process.env.THERAPY_DATA_PASSPHRASE && !db.state.seeded) return json(res, 403, { error: 'Set THERAPY_DATA_PASSPHRASE on the server before adding files' });
      uploading.add(id);
      let buf;
      try { buf = await readRaw(req, MAX_FILE, 'Files can be at most 25 MB.'); } finally { uploading.delete(id); }
      if (vault.hasFile(id)) return json(res, 409, { error: 'That file already exists' });
      vault.writeFile(id, buf);
      log(req, me, 'Uploaded file', id + ' · ' + type + ' · ' + buf.length + ' bytes');
      return json(res, 200, { ok: true });
    }
    if (fileRoute && req.method === 'GET') {
      const meta = db.state.attachments.find((a) => a.id === fileRoute[1]);
      if (!meta || !Sync.canRead(me, 'attachments', meta, db.state) || !vault.hasFile(meta.id)) return json(res, 404, { error: 'Not found' });
      const buf = vault.readFile(meta.id);
      log(req, me, 'Opened file', meta.id);
      // The type comes from the record, which people write: only the allowed types are sent as they are, and the browser
      // is told to download, never to run anything (sandbox).
      const type = FILE_TYPES.test(String(meta.type || '')) ? meta.type : 'application/octet-stream';
      res.writeHead(200, headers(type, { 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store', 'Content-Length': buf.length, 'Content-Security-Policy': "sandbox; default-src 'none'" }));
      return res.end(buf);
    }
    if (pathname === '/api/mail/settings' && req.method === 'GET') {
      if (me.role !== 'supervisor') return json(res, 200, { ready: mailReady() || !!db.state.seeded, demo: !!db.state.seeded, reminders: { enabled: !!(mail.reminders || {}).enabled, time: (mail.reminders || {}).time } });
      return json(res, 200, Object.assign(publicMail(), { presets: Mailer.PRESETS, outbox: db.state.seeded ? outbox : [] }));
    }
    if (pathname === '/api/mail/settings' && req.method === 'PUT') {
      if (me.role !== 'supervisor') return json(res, 403, { error: 'Only a supervisor sets up email' });
      const b = await readBody(req);
      const from = String(b.from || '').trim();
      if (from && !Mailer.EMAIL.test(from)) return json(res, 400, { error: 'The sending address does not look right.' });
      if (from && Mailer.PERSONAL_DOMAINS.test(from) && !b.personalOk) return json(res, 400, { error: 'This looks like a personal mailbox. Use the clinic\'s business account (Google Workspace, Microsoft 365), or confirm that you accept the risk.' });
      const security = b.security || 'tls', host = String(b.host || '').trim(), port = Number(b.port) || 587, replyTo = String(b.replyTo || '').trim();
      if (!['tls', 'starttls', 'none'].includes(security)) return json(res, 400, { error: 'Unknown security setting' });
      if (host && !/^[a-z0-9.-]{1,253}$/i.test(host) && !/^\[?[0-9a-f:]+\]?$/i.test(host)) return json(res, 400, { error: 'The mail server name does not look right.' });
      if (!Number.isInteger(port) || port < 1 || port > 65535) return json(res, 400, { error: 'The port must be a number from 1 to 65535.' });
      if (replyTo && !Mailer.EMAIL.test(replyTo)) return json(res, 400, { error: 'The reply-to address does not look right.' });
      if (security === 'none' && !/^(localhost|127\.0\.0\.1|::1)$/.test(host)) return json(res, 400, { error: 'Unencrypted connections are allowed only to this computer.' });
      const rm = b.reminders && typeof b.reminders === 'object' ? b.reminders : {};
      // Checked in full before anything changes: a refused setting is never left in use until the next restart.
      mail = Object.assign({}, mail, {
        provider: String(b.provider || 'other').slice(0, 40), host: host, port: port, security: security,
        user: String(b.user || '').trim().slice(0, 320), from: from, fromName: String(b.fromName || '').slice(0, 80), replyTo: replyTo, personalOk: !!b.personalOk,
        reminders: { enabled: !!rm.enabled, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(rm.time) ? rm.time : '18:00', daysAhead: Math.min(Math.max(Number(rm.daysAhead) || 1, 1), 3) }
      }, b.password ? { password: String(b.password) } : {});
      persistMail();
      log(req, me, 'Changed email settings', mail.host + ' · reminders ' + (mail.reminders.enabled ? 'on at ' + mail.reminders.time : 'off'));
      return json(res, 200, publicMail());
    }
    if (pathname === '/api/mail/test' && req.method === 'POST') {
      if (me.role !== 'supervisor') return json(res, 403, { error: 'Only a supervisor' });
      const b = await readBody(req);
      try {
        const r = await deliver({ to: [String(b.to || me.email || '').trim()], subject: 'Test email from TJS', text: 'This is a test from TJS at ' + clinicName() + '. Email sending works.' });
        log(req, me, 'Sent test email');
        return json(res, 200, { ok: true, response: r.response });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (pathname === '/api/mail/send' && req.method === 'POST') {
      const b = await readBody(req);
      const letter = db.state.letters.find((l) => l.id === b.letterId);
      if (!letter || !Sync.canRead(me, 'letters', letter, db.state)) return json(res, 404, { error: 'Letter not found' });
      if (letter.status === 'sent' || sending.has(letter.id)) return json(res, 409, { error: 'Already sent' });
      const p = db.state.patients.find((x) => x.id === letter.patientId);
      if (letter.kind === 'family-report' && !(p && p.consent && p.consent.shareReports)) return json(res, 403, { error: 'No consent to send reports to this family.' });
      // Only this patient's own files, and only ones this person may open.
      const files = (letter.attachmentIds || []).map((id) => db.state.attachments.find((a) => a.id === id));
      if (files.some((a) => !a || a.patientId !== letter.patientId || !Sync.canRead(me, 'attachments', a, db.state) || !vault.hasFile(a.id))) return json(res, 400, { error: 'An attached file is not available.' });
      // One send at a time per letter: a double click, or two colleagues at once, must not email the family twice.
      sending.add(letter.id);
      try {
        const r = await deliver({ to: [String(letter.to || '')], subject: String(letter.subject || ''), text: String(letter.body || ''), attachments: files.map((a) => ({ filename: a.name, contentType: a.type, content: vault.readFile(a.id) })) });
        Object.assign(letter, { status: 'sent', sentAt: new Date().toISOString(), via: db.state.seeded ? 'demo' : 'email', messageId: r.messageId, error: '' });
        log(req, me, 'Sent email', letter.id + ' · ' + letter.kind + ' · ' + files.length + ' attachment(s)');
        changed();
        return json(res, 200, { ok: true, demo: !!db.state.seeded });
      } catch (e) {
        Object.assign(letter, { status: 'failed', error: String(e.message).slice(0, 200) });
        log(req, me, 'Email failed', letter.id);
        changed();
        return json(res, 502, { error: e.message });
      } finally { sending.delete(letter.id); }
    }
    if (pathname === '/api/mail/reminders-now' && req.method === 'POST') {
      if (me.role !== 'supervisor') return json(res, 403, { error: 'Only a supervisor' });
      const out = await emailReminders(new Date());
      return json(res, 200, out);
    }
    if (pathname === '/api/keys' && req.method === 'PUT') {
      if (me.role !== 'supervisor') return json(res, 403, { error: 'Only a supervisor manages patient keys' });
      const body = await readBody(req);
      if (!body.keys || typeof body.keys !== 'object') return json(res, 400, { error: 'No keys' });
      keys = {};
      Object.keys(body.keys).forEach((pid) => { if (/^[\w-]+$/.test(pid) && typeof body.keys[pid] === 'string') keys[pid] = body.keys[pid]; });
      persistKeys();
      log(req, me, 'Updated patient keys', Object.keys(keys).length + ' keys');
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, headers('text/event-stream', { 'Cache-Control': 'no-store', Connection: 'keep-alive' }));
      res.write('retry: 3000\ndata: ' + JSON.stringify({ version: db.version }) + '\n\n');
      const st = { res: res, userId: me.id, token: sess.token };
      streams.add(st);
      const beat = setInterval(() => res.write(': keep-alive\n\n'), 25000);
      req.on('close', () => { clearInterval(beat); streams.delete(st); });
      return;
    }
    return json(res, 404, { error: 'Unknown request' });
  }

  function handler(req, res) {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); res.end(); return; }
    if (pathname.indexOf('/api/') === 0) {
      api(req, res, pathname).catch((e) => {
        if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Server error' }, e.close ? { Connection: 'close' } : {});
        if (!e.status) console.error(e);
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers('text/plain')); res.end(); return; }
    serveStatic(req, res, pathname);
  }

  const server = secure
    ? https.createServer({ cert: fs.readFileSync(opts.tlsCert), key: fs.readFileSync(opts.tlsKey) }, handler)
    : http.createServer(handler);
  server.vault = vault;
  server.on('close', () => { clearInterval(reminderClock); clearInterval(housekeeping); });
  server.state = () => db;
  return server;
}

function emptyState() {
  return {
    settings: { dayStart: '08:00', dayEnd: '17:00', lunchStart: '12:30', lunchEnd: '13:30', retentionYears: 8, autoLockMinutes: 10, nextCaseNo: 1, autoCover: false, autoErase: false, lastRetentionRun: '' },
    users: [], patients: [], goals: [], materials: [], appointments: [], logs: [], assessments: [], referrals: [], documents: [],
    audit: [], messages: [], leave: [], deletionReceipts: [], reminders: [], events: [], consents: [], attachments: [], packed: {}
  };
}

function initAdmin(opts) {
  const vault = makeVault(opts.data, process.env.THERAPY_DATA_PASSPHRASE || '');
  const db = vault.read('clinic-data.json') || { version: 1, state: emptyState() };
  const email = String(opts.initAdmin.email || '').trim();
  if (!opts.initAdmin.name || !email) throw new Error('Usage: --init-admin "Full name" email');
  if (db.state.users.some((u) => (u.email || '').toLowerCase() === email.toLowerCase())) throw new Error('Someone already uses ' + email);
  const pass = tempPassword();
  db.state.users.push(Object.assign({ id: L.uid('use'), name: opts.initAdmin.name, email: email, role: 'supervisor', mustChange: true }, hashPassword(pass)));
  db.version++;
  vault.write('clinic-data.json', db);
  console.log('Created supervisor ' + opts.initAdmin.name + ' <' + email + '>\nTemporary password: ' + pass + '\nThey choose their own password at first sign-in.');
}

if (require.main === module) {
  let opts;
  try { opts = parseArgs(process.argv); } catch (e) { console.error(e.message + '\n\n' + HELP); process.exit(2); }
  if (opts.help) { console.log(HELP); process.exit(0); }
  try {
    if (opts.initAdmin) { initAdmin(opts); process.exit(0); }
    const server = createServer(opts);
    server.listen(opts.port, opts.host, () => {
      const proto = opts.tlsCert ? 'https' : 'http';
      console.log('TJS clinic server ' + PKG.version + ' – ' + proto + '://' + (opts.host === '0.0.0.0' ? 'localhost' : opts.host) + ':' + opts.port);
      console.log('Data folder: ' + opts.data + (process.env.THERAPY_DATA_PASSPHRASE ? ' (encrypted)' : ' (NOT encrypted: set THERAPY_DATA_PASSPHRASE, and use full-disk encryption)'));
      if (!opts.tlsCert) console.log('No HTTPS: use only inside a VPN such as Tailscale/WireGuard, which encrypts the traffic. See docs/SERVER-SETUP.md.');
      if (!server.state().state.users.length) console.log('No accounts yet. Stop the server and run: node server/server.js --init-admin "Your name" you@clinic.example');
    });
  } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { createServer: createServer, parseArgs: parseArgs, hashPassword: hashPassword, unsafeChange: unsafeChange };
