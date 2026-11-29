#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
/*
 * TJS Device Bridge: runs on the clinic's fitting PC (the one with Noah / the hearing aid and implant software).
 * It picks up fitting sessions as they are saved and offers them to TJS in the browser on the same PC, where the
 * audiologist checks and imports each one into the patient's Devices tab. Nothing is saved in TJS without that check.
 *
 *   node bridge/bridge.js --watch "C:\Noah\Export"        export folder (works with every maker, no licence)
 *   node bridge/bridge.js --mock                           sample sessions, for trying it out
 *   node bridge/bridge.js --noah                           live Noah link (needs the HIMSA SDK; see noah-api.js)
 *
 * Security: listens on 127.0.0.1 only; answers only the TJS sites listed with --allow-origin; every data request needs
 * a token, issued once in exchange for the pairing code printed here. Patient data never leaves this PC through it,
 * except to the TJS page the audiologist has open.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const noahExport = require('./noah-export.js');

const VERSION = '1.0.0';
const DEFAULT_PORT = 47820;
const DEFAULT_ORIGINS = ['http://localhost:8080', 'http://127.0.0.1:8080'];

function parseArgs(argv) {
  const o = { port: DEFAULT_PORT, origins: [], watch: '', mock: false, noah: false, data: path.join(os.homedir(), '.tjs-bridge'), mockEvery: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = function () { return argv[++i]; };
    if (a === '--port') o.port = Number(next());
    else if (a === '--allow-origin') o.origins = o.origins.concat(next().split(',').map(function (x) { return x.trim().replace(/\/$/, ''); }).filter(Boolean));
    else if (a === '--watch') o.watch = next();
    else if (a === '--mock') o.mock = true;
    else if (a === '--mock-every') o.mockEvery = Number(next());
    else if (a === '--noah') o.noah = true;
    else if (a === '--data') o.data = next();
    else if (a === '--help' || a === '-h') o.help = true;
  }
  if (!o.origins.length) o.origins = DEFAULT_ORIGINS;
  return o;
}

function pairingCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

/* Sample sessions for the demo and tests: a Phonak fine-tuning and a Cochlear mapping. */
function mockSession(n, caseCode) {
  const t = new Date().toISOString().slice(0, 10);
  if (n % 2) {
    return { id: 'brg_mock_' + n + '_' + Date.now().toString(36), source: 'mock', at: t, software: 'Custom Sound Pro (mock)', kind: 'mapping',
      patient: { number: caseCode || 'SLT-26-011', name: 'Demo patient', dob: '' },
      devices: [{ side: 'Right', maker: 'Cochlear', model: 'Nucleus 8 (CP1110)', serial: 'CI-' + (400000 + n), firmware: '2.1', type: 'ci', programs: ['Everyday', 'Noise', 'Music'],
        electrodes: Array.from({ length: 22 }, function (x, i) { return { n: i + 1, t: 100 + i * 2, c: 170 + i * 2, z: 6 + (i % 5) / 2, on: i !== 21 }; }) }],
      notes: 'Mock mapping session' };
  }
  return { id: 'brg_mock_' + n + '_' + Date.now().toString(36), source: 'mock', at: t, software: 'Phonak Target (mock)', kind: 'fine-tune',
    patient: { number: caseCode || 'SLT-26-010', name: 'Demo patient', dob: '' },
    devices: [{ side: 'Right', maker: 'Phonak', model: 'Audéo Lumity L90-R', serial: 'PH-' + (2300000 + n), firmware: '5.1', type: 'hearing-aid', programs: ['AutoSense OS', 'Speech in loud noise', 'Music'], electrodes: [] },
      { side: 'Left', maker: 'Phonak', model: 'Audéo Lumity L90-R', serial: 'PH-' + (2300100 + n), firmware: '5.1', type: 'hearing-aid', programs: ['AutoSense OS', 'Speech in loud noise', 'Music'], electrodes: [] }],
    notes: 'Mock fine-tuning: gain at 2–4 kHz +3 dB' };
}

function createBridge(opts) {
  opts = Object.assign(parseArgs([]), opts || {});
  try { fs.mkdirSync(opts.data, { recursive: true, mode: 0o700 }); } catch (e) { /* exists */ }
  const stateFile = path.join(opts.data, 'bridge-state.json');
  let saved = { tokens: [], acked: [] };
  try { saved = Object.assign(saved, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) { /* first run */ }
  function persist() { try { fs.writeFileSync(stateFile, JSON.stringify(saved), { mode: 0o600 }); } catch (e) { /* read-only */ } }

  const hashToken = function (t) { return crypto.createHash('sha256').update(t).digest('hex'); };
  let code = pairingCode(), failures = 0;
  const queue = []; // pending sessions, newest last
  const streams = new Set();
  const log = opts.log || function (m) { console.log('[bridge] ' + m); };
  const adapters = [];

  function offer(sess) {
    if (saved.acked.indexOf(sess.id) >= 0 || queue.some(function (q) { return q.id === sess.id; })) return;
    queue.push(sess);
    if (queue.length > 500) queue.shift();
    log('New session: ' + sess.devices.map(function (d) { return d.maker + ' ' + d.model; }).join(', ') + (sess.patient.number ? ' for ' + sess.patient.number : ''));
    const line = 'event: session\ndata: ' + JSON.stringify(sess) + '\n\n';
    streams.forEach(function (res) { res.write(line); });
  }

  if (opts.watch) { adapters.push('noah-export'); const w = noahExport.watch(opts.watch, offer, log); adapters.close = w.close; }
  if (opts.noah) { adapters.push('noah-api'); require('./noah-api.js').start(offer); }
  let mockN = 0, mockTimer = null;
  if (opts.mock) {
    adapters.push('mock');
    offer(mockSession(mockN++)); offer(mockSession(mockN++));
    if (opts.mockEvery > 0) mockTimer = setInterval(function () { offer(mockSession(mockN++)); }, opts.mockEvery * 1000);
  }

  function cors(req, res) {
    const origin = (req.headers.origin || '').replace(/\/$/, '');
    if (!origin) return true; // same machine, no browser (curl, tests)
    if (opts.origins.indexOf(origin) < 0 && opts.origins.indexOf('*') < 0) return false;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    // Chrome's Private Network Access: a public HTTPS page may call 127.0.0.1 only if we say so.
    if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
    return true;
  }
  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  function authed(req, url) {
    const h = req.headers.authorization || '';
    const t = h.indexOf('Bearer ') === 0 ? h.slice(7) : url.searchParams.get('token') || '';
    return !!t && saved.tokens.indexOf(hashToken(t)) >= 0;
  }
  function body(req) {
    return new Promise(function (resolve) {
      let b = '';
      req.on('data', function (c) { b += c; if (b.length > 1e6) req.destroy(); });
      req.on('end', function () { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } });
    });
  }

  const server = http.createServer(function (req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!cors(req, res)) return json(res, 403, { error: 'This site is not allowed. Start the bridge with --allow-origin <your TJS address>.' });
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const p = url.pathname;
    if (p === '/status' && req.method === 'GET') {
      const ok = authed(req, url);
      return json(res, 200, Object.assign({ name: 'TJS Device Bridge', version: VERSION, paired: ok }, ok ? { adapters: adapters.slice(), pending: queue.length, host: os.hostname() } : {}));
    }
    if (p === '/pair' && req.method === 'POST') {
      return body(req).then(function (b) {
        if (String(b.code || '') !== code) {
          if (++failures >= 5) { code = pairingCode(); failures = 0; log('Too many wrong codes. New pairing code: ' + code); }
          return json(res, 401, { error: 'Wrong pairing code.' });
        }
        const token = crypto.randomBytes(32).toString('hex');
        saved.tokens.push(hashToken(token)); saved.tokens = saved.tokens.slice(-20); persist();
        code = pairingCode(); failures = 0;
        log('Paired with ' + (req.headers.origin || 'a local client') + '. Next pairing code: ' + code);
        return json(res, 200, { token: token, name: 'TJS Device Bridge', host: os.hostname() });
      });
    }
    if (!authed(req, url)) return json(res, 401, { error: 'Pair this browser with the bridge first.' });
    if (p === '/sessions' && req.method === 'GET') return json(res, 200, { sessions: queue.slice() });
    if (p === '/ack' && req.method === 'POST') {
      return body(req).then(function (b) {
        const i = queue.findIndex(function (q) { return q.id === b.id; });
        if (i >= 0) queue.splice(i, 1);
        if (b.id && saved.acked.indexOf(b.id) < 0) { saved.acked.push(b.id); saved.acked = saved.acked.slice(-5000); persist(); }
        return json(res, 200, { ok: true, pending: queue.length });
      });
    }
    if (p === '/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 3000\n\n');
      streams.add(res);
      const ping = setInterval(function () { res.write(': ping\n\n'); }, 25000);
      req.on('close', function () { clearInterval(ping); streams.delete(res); });
      return;
    }
    if (p === '/mock/session' && req.method === 'POST' && opts.mock) {
      return body(req).then(function (b) { const s = mockSession(mockN++, b.caseCode); offer(s); json(res, 200, s); });
    }
    json(res, 404, { error: 'Not found' });
  });

  return {
    server: server,
    pairingCode: function () { return code; },
    offer: offer,
    listen: function (port) {
      return new Promise(function (resolve) { server.listen(port == null ? opts.port : port, '127.0.0.1', function () { resolve(server.address().port); }); });
    },
    close: function () {
      if (mockTimer) clearInterval(mockTimer);
      if (adapters.close) adapters.close();
      streams.forEach(function (r) { r.end(); });
      return new Promise(function (resolve) { server.close(resolve); });
    }
  };
}

if (require.main === module) {
  const o = parseArgs(process.argv.slice(2));
  if (o.help || (!o.watch && !o.mock && !o.noah)) {
    console.log('TJS Device Bridge ' + VERSION + '\n\n' +
      '  node bridge/bridge.js --watch <folder>   read fitting sessions exported by Noah / the fitting software\n' +
      '  node bridge/bridge.js --mock             sample sessions, to try it out\n' +
      '  node bridge/bridge.js --noah             live Noah link (needs the HIMSA SDK)\n\n' +
      'Options: --allow-origin <https://your-tjs-site> (repeatable; default ' + DEFAULT_ORIGINS.join(', ') + ')\n' +
      '         --port <n> (default ' + DEFAULT_PORT + ')  --data <folder>  --mock-every <seconds>\n\nSee docs/DEVICE-BRIDGE.md.');
    process.exit(o.help ? 0 : 1);
  }
  const b = createBridge(o);
  b.listen().then(function (port) {
    console.log('TJS Device Bridge ' + VERSION + ' on http://127.0.0.1:' + port + ' (' + o.origins.join(', ') + ')');
    console.log('Pairing code: ' + b.pairingCode() + '   (TJS → patient → Devices → Fitting PC → Pair)');
  });
}

module.exports = { createBridge: createBridge, parseArgs: parseArgs, mockSession: mockSession, DEFAULT_PORT: DEFAULT_PORT };
