#!/usr/bin/env node
/*
 * TJS clinic server: keeps one shared copy of the clinic's records on this computer's disk and
 * serves the app to everyone's browser. Each person signs in; the server sends them only what their role may see,
 * checks every change against the same rules, and pushes updates to everyone who is signed in.
 *
 * No dependencies beyond Node.js 18+.  Usage: see docs/SERVER-SETUP.md, or `node server/server.js --help`.
 *
 * Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary software: see LICENSE and NOTICE.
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

/* ---------- options ---------- */

function parseArgs(argv) {
  const o = {
    port: Number(process.env.PORT) || 8080, host: process.env.HOST || '0.0.0.0',
    data: process.env.THERAPY_DATA_DIR || path.join(ROOT, 'clinic-data'),
    tlsCert: process.env.TLS_CERT || '', tlsKey: process.env.TLS_KEY || '',
    source: process.env.THERAPY_SOURCE_URL || (PKG.repository && PKG.repository.url) || '',
    demo: false, initAdmin: null, help: false, quiet: false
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
    else if (a === '--quiet') o.quiet = true;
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
  --source URL                Link shown with the licence (where the licence and contact are)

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
  const fileName = (id) => path.join(filesDir, id + '.bin');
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
  function hasFile(id) { return fs.existsSync(fileName(id)); }
  function listFiles() { return fs.readdirSync(filesDir).filter((f) => f.endsWith('.bin')).map((f) => ({ id: f.slice(0, -4), mtime: fs.statSync(path.join(filesDir, f)).mtimeMs })); }
  function deleteFile(id) { try { fs.unlinkSync(fileName(id)); } catch (e) { /* already gone */ } }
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
function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(12), (b) => chars[b % chars.length]).join('').replace(/(.{4})(?!$)/g, '$1-');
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
  // A demo server whose data predates the current demo is rebuilt (demo data is fake; a real clinic is never touched).
  if (opts.demo && db.state.seeded && (db.state.seedVersion || 0) < L.DEMO_VERSION) {
    db = { version: (db.version || 1) + 1, state: require('./demo.js')() };
    vault.write('clinic-data.json', db);
  }
  Sync.ensureIds(db.state);
  Sync.migrateDepartments(db.state);
  ['attachments', 'consents', 'events', 'letters'].forEach((k) => { if (!Array.isArray(db.state[k])) db.state[k] = []; });
  const sessions = new Map(); // token -> { userId, created, seen }
  const failures = new Map(); // login -> { n, until }
  const streams = new Set();
  const secure = !!(opts.tlsCert && opts.tlsKey);
  const logFile = path.join(vault.dir, 'access.log');

  // Accountability: who did what and when. Never patient names or clinical content.
  function log(req, user, action, detail) {
    const line = JSON.stringify({ at: new Date().toISOString(), ip: req ? req.socket.remoteAddress : '', user: user ? user.id : '', role: user ? user.role : '', action: action, detail: detail || '' });
    fs.appendFile(logFile, line + '\n', { mode: 0o600 }, () => {});
  }

  function persist() { vault.write('clinic-data.json', db); }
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
  function userById(id) { return db.state.users.find((u) => u.id === id); }

  function sessionFor(req) {
    const m = /(?:^|;\s*)tp_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
    if (!m) return null;
    const s = sessions.get(m[1]), now = Date.now();
    if (!s || now - s.seen > SESSION_IDLE_MS || now - s.created > SESSION_MAX_MS || !userById(s.userId) || L.accountClosed(db.state, userById(s.userId))) { sessions.delete(m[1]); return null; }
    s.seen = now;
    return { token: m[1], user: userById(s.userId) };
  }
  function endSessionsOf(userId) {
    for (const [t, s] of sessions) if (s.userId === userId) sessions.delete(t);
    for (const st of streams) if (st.userId === userId) st.res.end();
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
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' http://127.0.0.1:47820; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('Too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(Object.assign(new Error('Bad JSON'), { status: 400 })); } });
      req.on('error', reject);
    });
  }

  function readRaw(req, max) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('Files can be at most 25 MB.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  // A stored file that no record points to (deleted, or its patient erased) is removed; fresh uploads get 15 minutes to be described.
  function sweepNow(ids) { ids.forEach((id) => vault.deleteFile(id)); }

  /* TJS Pay: the server holds the key, builds what is due from the full records, and records the billing status that comes back. */
  function payCfg() {
    const url = opts.payUrl || process.env.TJS_PAY_URL || (db.state.seeded ? L.PAY_DEMO_URL : '');
    return { url: url.replace(/\/+$/, ''), key: opts.payKey || process.env.TJS_PAY_KEY || '' };
  }
  async function paySync() {
    const c = payCfg();
    if (!c.url) throw Object.assign(new Error('TJS Pay is not connected: start the server with TJS_PAY_URL and TJS_PAY_KEY.'), { status: 400 });
    const doFetch = opts.payFetch || fetch;
    let res;
    try {
      res = await doFetch(c.url + '/api/tjs/sync', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, c.key ? { 'X-TJS-Key': c.key } : {}), body: JSON.stringify(L.paySyncPayload(db.state)) });
    } catch (e) { throw Object.assign(new Error('Can’t reach TJS Pay at ' + c.url + '.'), { status: 502 }); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error || 'TJS Pay refused this (' + res.status + ').'), { status: 502 });
    const changed = L.applyPayResult(db.state, j);
    if (changed.length) { db.version++; persist(); broadcast(); }
    return { ok: true, added: j.added || {}, warnings: j.warnings || [], changed: changed.length, practice: j.practice || '', version: db.version };
  }

  function info() {
    return { app: 'TJS', tjsPay: { connected: !!payCfg().url, url: payCfg().url }, version: PKG.version, license: 'LicenseRef-TJS-Proprietary', author: 'Meenakshi Ramesh', source: opts.source, clinic: db.state.settings.messaging && db.state.settings.messaging.clinicName || '',
      encryptedAtRest: !!process.env.THERAPY_DATA_PASSPHRASE, https: secure, demo: !!db.state.seeded,
      demoAccounts: db.state.seeded ? db.state.users.map((u) => ({ login: u.email || u.name, name: u.name, role: u.role, deptId: u.deptId || '', dept: ((db.state.departments || []).find((d) => d.id === u.deptId) || {}).name || '', title: L.jobTitle(u, db.state.departments) })) : null };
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
      const login = String(body.login || '').trim().toLowerCase();
      const f = failures.get(login);
      if (f && f.until > Date.now()) return json(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
      const u = db.state.users.find((x) => (x.email || '').toLowerCase() === login || x.name.toLowerCase() === login);
      // Every account has a password; one without (never set) cannot sign in.
      const ok = !!(u && u.pwHash && checkPassword(u, body.password || ''));
      if (!ok) {
        const n = (f ? f.n : 0) + 1;
        failures.set(login, { n: n, until: n >= 5 ? Date.now() + 5 * 60 * 1000 : 0 });
        log(req, null, 'Failed sign-in');
        return json(res, 401, { error: 'Email or password not recognised.' });
      }
      failures.delete(login);
      // A new account signs in once the director has approved it.
      if (u.pending) { log(req, u, 'Sign-in refused: account waiting for approval'); return json(res, 403, { error: 'Your account is waiting for the director\u2019s approval.' }); }
      if (L.accountClosed(db.state, u)) { log(req, u, 'Sign-in refused: left the clinic'); return json(res, 403, { error: 'This account closed on your leaving date.' }); }
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, { userId: u.id, created: Date.now(), seen: Date.now() });
      log(req, u, 'Signed in');
      return json(res, 200, { user: Sync.publicUser(u) }, { 'Set-Cookie': cookie(token) });
    }

    const sess = sessionFor(req);
    if (!sess) return json(res, 401, { error: 'Not signed in' });
    const me = sess.user;

    if (pathname === '/api/logout' && req.method === 'POST') {
      sessions.delete(sess.token);
      log(req, me, 'Signed out');
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (pathname === '/api/state' && req.method === 'GET') {
      const view = Sync.viewFor(me, db.state);
      log(req, me, 'Opened records', view.patients.length + ' patients visible');
      return json(res, 200, { version: db.version, me: me.id, state: view, keys: me.role === 'supervisor' || me.role === 'manager' ? keys : null });
    }
    if (pathname === '/api/changes' && req.method === 'POST') {
      const body = await readBody(req);
      if (!Array.isArray(body.ops)) return json(res, 400, { error: 'No changes' });
      if (me.mustChange) return json(res, 403, { error: 'Choose your own password first' });
      // Real patients only once the data on disk is encrypted (the demo is fake data).
      let ops = body.ops, held = [];
      if (!process.env.THERAPY_DATA_PASSPHRASE && !db.state.seeded) {
        held = ops.map((op, i) => op && op.c === 'patients' && !op.del && !db.state.patients.some((p) => p.id === op.id) ? i : -1).filter((i) => i >= 0);
        ops = ops.map((op, i) => held.indexOf(i) >= 0 ? null : op).filter(Boolean);
      }
      const r = Sync.applyFrom(me, db.state, ops);
      held.forEach((i) => r.rejected.push({ i: i, c: 'patients', reason: 'Set THERAPY_DATA_PASSPHRASE on the server before adding patients' }));
      if (r.applied) {
        r.erased.forEach((pid) => { delete keys[pid]; });
        if (r.erased.length) persistKeys();
        // Files of erased patients, and deleted files, go at once.
        sweepNow(ops.filter((op) => op && op.c === 'attachments' && op.del).map((op) => op.id).filter((id) => !db.state.attachments.some((a) => a.id === id)));
        const live = new Set(db.state.attachments.map((a) => a.id));
        sweepNow(vault.listFiles().filter((f) => !live.has(f.id) && Date.now() - f.mtime > 15 * 60 * 1000).map((f) => f.id));
        db.version++;
        persist();
        broadcast();
      }
      const counts = {};
      body.ops.forEach((op) => { counts[op.c] = (counts[op.c] || 0) + 1; });
      log(req, me, 'Changed records', Object.keys(counts).map((k) => k + '×' + counts[k]).join(' ') + (r.rejected.length ? ' · ' + r.rejected.length + ' refused' : ''));
      return json(res, 200, { version: db.version, applied: r.applied, rejected: r.rejected });
    }
    if (pathname === '/api/tjs-pay/sync' && req.method === 'POST') {
      if (me.role !== 'admin' && !L.runsAdmin(me)) return json(res, 403, { error: 'The front desk or the Administrator sends sessions to TJS Pay.' });
      try {
        const r = await paySync();
        log(req, me, 'TJS Pay sync', (r.added.sessions || 0) + ' sent · ' + r.changed + ' updated');
        return json(res, 200, r);
      } catch (e) { return json(res, e.status || 500, { error: e.message }); }
    }
    if (pathname === '/api/password' && req.method === 'POST') {
      const body = await readBody(req);
      const target = userById(body.userId);
      if (!target) return json(res, 404, { error: 'No such account' });
      if (target.id !== me.id && !L.canManageAccount(me, target)) return json(res, 403, { error: 'Only the Administrator or the person\'s department supervisor can reset their password' });
      if (String(body.password || '').length < 8) return json(res, 400, { error: 'Use at least 8 characters.' });
      Object.assign(target, hashPassword(body.password), { mustChange: target.id === me.id ? false : !!body.mustChange });
      if (target.id !== me.id) endSessionsOf(target.id);
      db.version++;
      persist();
      broadcast();
      log(req, me, target.id === me.id ? 'Set own password' : 'Reset password', target.id);
      return json(res, 200, { ok: true, version: db.version });
    }
    if (fileRoute && req.method === 'PUT') {
      const id = fileRoute[1], type = String(req.headers['content-type'] || '');
      if (!FILE_TYPES.test(type)) return json(res, 415, { error: 'Only photos, PDFs, audio and video can be added.' });
      if (vault.hasFile(id)) return json(res, 409, { error: 'That file already exists' });
      if (!process.env.THERAPY_DATA_PASSPHRASE && !db.state.seeded) return json(res, 403, { error: 'Set THERAPY_DATA_PASSPHRASE on the server before adding files' });
      const buf = await readRaw(req, MAX_FILE);
      vault.writeFile(id, buf);
      log(req, me, 'Uploaded file', id + ' · ' + type + ' · ' + buf.length + ' bytes');
      return json(res, 200, { ok: true });
    }
    if (fileRoute && req.method === 'GET') {
      const meta = db.state.attachments.find((a) => a.id === fileRoute[1]);
      if (!meta || !Sync.canRead(me, 'attachments', meta, db.state) || !vault.hasFile(meta.id)) return json(res, 404, { error: 'Not found' });
      const buf = vault.readFile(meta.id);
      log(req, me, 'Opened file', meta.id);
      res.writeHead(200, headers(meta.type, { 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store', 'Content-Length': buf.length }));
      return res.end(buf);
    }
    if (pathname === '/api/mail/settings' && req.method === 'GET') {
      if (!L.runsAdmin(me)) return json(res, 200, { ready: mailReady() || !!db.state.seeded, demo: !!db.state.seeded, reminders: { enabled: !!(mail.reminders || {}).enabled, time: (mail.reminders || {}).time, daysAhead: (mail.reminders || {}).daysAhead || 1 } });
      return json(res, 200, Object.assign(publicMail(), { presets: Mailer.PRESETS, outbox: db.state.seeded ? outbox : [] }));
    }
    if (pathname === '/api/mail/settings' && req.method === 'PUT') {
      if (!L.runsAdmin(me) && !L.isDeptHead(me)) return json(res, 403, { error: 'Only the Administrator sets up email' });
      const b = await readBody(req);
      // A department head changes the reminders only; the email account is the Administrator's.
      if (!L.runsAdmin(me)) {
        mail = Object.assign({}, mail, { reminders: { enabled: !!(b.reminders && b.reminders.enabled), time: /^\d\d:\d\d$/.test((b.reminders || {}).time) ? b.reminders.time : '18:00', daysAhead: Math.min(Math.max(Number((b.reminders || {}).daysAhead) || 1, 1), 3) } });
        persistMail();
        log(req, me, 'Changed email reminders', mail.reminders.enabled ? 'on at ' + mail.reminders.time : 'off');
        return json(res, 200, publicMail());
      }
      const from = String(b.from || '').trim();
      if (from && !Mailer.EMAIL.test(from)) return json(res, 400, { error: 'The sending address does not look right.' });
      if (from && Mailer.PERSONAL_DOMAINS.test(from) && !b.personalOk) return json(res, 400, { error: 'This looks like a personal mailbox. Use the clinic\'s business account (Google Workspace, Microsoft 365), or confirm that you accept the risk.' });
      if (!['tls', 'starttls', 'none'].includes(b.security || 'tls')) return json(res, 400, { error: 'Unknown security setting' });
      mail = Object.assign({}, mail, {
        provider: String(b.provider || 'other'), host: String(b.host || '').trim(), port: Number(b.port) || 587, security: b.security || 'tls',
        user: String(b.user || '').trim(), from: from, fromName: String(b.fromName || '').slice(0, 80), replyTo: String(b.replyTo || '').trim(), personalOk: !!b.personalOk,
        reminders: { enabled: !!(b.reminders && b.reminders.enabled), time: /^\d\d:\d\d$/.test((b.reminders || {}).time) ? b.reminders.time : '18:00', daysAhead: Math.min(Math.max(Number((b.reminders || {}).daysAhead) || 1, 1), 3) }
      }, b.password ? { password: String(b.password) } : {});
      if (b.security === 'none' && !/^(localhost|127\.0\.0\.1)$/.test(mail.host)) return json(res, 400, { error: 'Unencrypted connections are allowed only to this computer.' });
      persistMail();
      log(req, me, 'Changed email settings', mail.host + ' · reminders ' + (mail.reminders.enabled ? 'on at ' + mail.reminders.time : 'off'));
      return json(res, 200, publicMail());
    }
    if (pathname === '/api/mail/test' && req.method === 'POST') {
      if (!L.runsAdmin(me)) return json(res, 403, { error: 'Only the Administrator' });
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
      if (letter.status === 'sent') return json(res, 409, { error: 'Already sent' });
      const p = db.state.patients.find((x) => x.id === letter.patientId);
      if (letter.kind === 'family-report' && !(p && p.consent && p.consent.shareReports)) return json(res, 403, { error: 'No consent to send reports to this family.' });
      // Only this patient's own files, and only ones this person may open.
      const files = (letter.attachmentIds || []).map((id) => db.state.attachments.find((a) => a.id === id));
      if (files.some((a) => !a || a.patientId !== letter.patientId || !Sync.canRead(me, 'attachments', a, db.state) || !vault.hasFile(a.id))) return json(res, 400, { error: 'An attached file is not available.' });
      try {
        const r = await deliver({ to: [letter.to], subject: letter.subject, text: letter.body, attachments: files.map((a) => ({ filename: a.name, contentType: a.type, content: vault.readFile(a.id) })) });
        Object.assign(letter, { status: 'sent', sentAt: new Date().toISOString(), via: db.state.seeded ? 'demo' : 'email', messageId: r.messageId, error: '' });
        log(req, me, 'Sent email', letter.id + ' · ' + letter.kind + ' · ' + files.length + ' attachment(s)');
        changed();
        return json(res, 200, { ok: true, demo: !!db.state.seeded });
      } catch (e) {
        Object.assign(letter, { status: 'failed', error: String(e.message).slice(0, 200) });
        log(req, me, 'Email failed', letter.id);
        changed();
        return json(res, 502, { error: e.message });
      }
    }
    if (pathname === '/api/mail/reminders-now' && req.method === 'POST') {
      if (!L.runsAdmin(me) && !L.isDeptHead(me)) return json(res, 403, { error: 'Only the Administrator or a department head' });
      const out = await emailReminders(new Date());
      return json(res, 200, out);
    }
    if (pathname === '/api/keys' && req.method === 'PUT') {
      if (me.role !== 'supervisor' && me.role !== 'manager') return json(res, 403, { error: 'Only the Administrator, the director or a department head manages patient keys' });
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
      const st = { res: res, userId: me.id };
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
        if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
        if (!e.status) console.error(e);
      });
      return;
    }
    if (pathname === '/pay' || pathname.indexOf('/pay/') === 0) {
      payProxy(req, res, pathname).catch((e) => {
        if (!res.headersSent) json(res, e.status || 502, { error: e.status ? e.message : 'TJS Pay could not be reached.' });
        if (!e.status) console.error(e);
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers('text/plain')); res.end(); return; }
    serveStatic(req, res, pathname);
  }

  /*
   * TJS Pay inside TJS: /pay/ on this server is TJS Pay. The server signs each request with the shared key and says
   * what the signed-in person may do there (L.payRole); nothing the browser sends about the role is trusted.
   */
  async function payProxy(req, res, pathname) {
    const c = payCfg();
    if (!c.url) { res.writeHead(404, headers('text/plain; charset=utf-8')); res.end('TJS Pay is not connected: start the server with TJS_PAY_URL and TJS_PAY_KEY.'); return; }
    if (pathname === '/pay') { res.writeHead(301, { Location: '/pay/' }); res.end(); return; }
    const sess = sessionFor(req);
    if (!sess) { res.writeHead(302, { Location: '/' }); res.end(); return; }
    const sub = pathname.slice(4), q = new URL(req.url, 'http://x').search;
    const isApi = sub.indexOf('/api/') === 0;
    if (isApi && sub.indexOf('/api/pay/') !== 0) return json(res, 404, { error: 'Not found' });
    const role = L.payRole(sess.user, db.state.settings);
    if (isApi && !role) return json(res, 403, { error: 'Billing is not part of your work in TJS.' });
    let body;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (!isApi || !/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
      const origin = req.headers.origin;
      if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return json(res, 403, { error: 'Cross-site request refused' });
      body = JSON.stringify(await readBody(req));
    }
    const h = { 'Content-Type': 'application/json' };
    if (isApi) Object.assign(h, { 'X-TJS-As': role }, c.key ? { 'X-TJS-Key': c.key } : {});
    const r = await (opts.payFetch || fetch)(c.url + sub + q, { method: req.method, headers: h, body });
    const buf = Buffer.from(await r.arrayBuffer());
    const out = {};
    ['content-type', 'content-security-policy', 'cache-control'].forEach((k) => { const v = r.headers.get(k); if (v) out[k] = k === 'content-security-policy' ? v.replace("frame-ancestors 'none'", "frame-ancestors 'self'") : v; });
    out['X-Content-Type-Options'] = 'nosniff'; out['Referrer-Policy'] = 'no-referrer';
    if (isApi) log(req, sess.user, 'TJS Pay', req.method + ' ' + sub.slice('/api/pay/'.length));
    res.writeHead(r.status, out);
    res.end(req.method === 'HEAD' ? undefined : buf);
  }

  const server = secure
    ? https.createServer({ cert: fs.readFileSync(opts.tlsCert), key: fs.readFileSync(opts.tlsKey) }, handler)
    : http.createServer(handler);
  server.vault = vault;
  server.on('close', () => clearInterval(reminderClock));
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
  db.state.users.push(Object.assign({ id: L.uid('use'), name: opts.initAdmin.name, email: email, role: 'supervisor', alsoAdmin: true, mustChange: true }, hashPassword(pass)));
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

module.exports = { createServer: createServer, parseArgs: parseArgs, hashPassword: hashPassword };
