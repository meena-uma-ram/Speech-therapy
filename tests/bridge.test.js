const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createBridge } = require('../bridge/bridge.js');
const noah = require('../bridge/noah-export.js');
const L = require('../js/logic.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'tjs-bridge-')); }

async function call(port, method, p, body, headers) {
  const r = await fetch('http://127.0.0.1:' + port + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: r.status === 204 ? null : await r.json(), headers: r.headers };
}

test('bridge: pairing code for a token, origins checked, sessions offered and acknowledged', async () => {
  const b = createBridge({ mock: true, data: tmp(), origins: ['https://tjs.example'], log: () => {} });
  const port = await b.listen(0);
  try {
    assert.strictEqual((await call(port, 'GET', '/sessions')).status, 401);
    assert.strictEqual((await call(port, 'GET', '/status', null, { Origin: 'https://evil.example' })).status, 403);
    const pre = await call(port, 'OPTIONS', '/pair', null, { Origin: 'https://tjs.example', 'Access-Control-Request-Private-Network': 'true' });
    assert.strictEqual(pre.status, 204);
    assert.strictEqual(pre.headers.get('access-control-allow-private-network'), 'true');
    assert.strictEqual(pre.headers.get('access-control-allow-origin'), 'https://tjs.example');
    assert.strictEqual((await call(port, 'POST', '/pair', { code: 'nope' })).status, 401);
    const code = b.pairingCode();
    const ok = await call(port, 'POST', '/pair', { code });
    assert.strictEqual(ok.status, 200);
    assert.notStrictEqual(b.pairingCode(), code, 'a code works once');
    const auth = { Authorization: 'Bearer ' + ok.body.token };
    const st = await call(port, 'GET', '/status', null, auth);
    assert.deepStrictEqual([st.body.paired, st.body.adapters], [true, ['mock']]);
    const list = await call(port, 'GET', '/sessions', null, auth);
    assert.strictEqual(list.body.sessions.length, 2);
    const first = list.body.sessions[0];
    await call(port, 'POST', '/ack', { id: first.id }, auth);
    assert.strictEqual((await call(port, 'GET', '/sessions', null, auth)).body.sessions.length, 1);
    b.offer(first); // acknowledged sessions are not offered again
    assert.strictEqual((await call(port, 'GET', '/sessions', null, auth)).body.sessions.length, 1);
    const injected = await call(port, 'POST', '/mock/session', { caseCode: 'SLT-26-042' }, auth);
    assert.strictEqual(injected.body.patient.number, 'SLT-26-042');
  } finally { await b.close(); }
});

test('bridge: five wrong codes replace the pairing code', async () => {
  const b = createBridge({ mock: true, data: tmp(), log: () => {} });
  const port = await b.listen(0);
  try {
    const code = b.pairingCode();
    for (let i = 0; i < 5; i++) await call(port, 'POST', '/pair', { code: 'x' + i });
    assert.notStrictEqual(b.pairingCode(), code);
    assert.strictEqual((await call(port, 'POST', '/pair', { code })).status, 401);
  } finally { await b.close(); }
});

const EXPORT = `<?xml version="1.0"?>
<FittingSession>
  <Patient><PatientNo>slt-26-010</PatientNo><FirstName>Meera</FirstName><LastName>Iyer</LastName></Patient>
  <SessionDate>2026-11-20T10:15:00</SessionDate><FittingSoftware>Phonak Target 10.1</FittingSoftware>
  <Device Side="R"><Manufacturer>Phonak</Manufacturer><Model>Aud&#233;o Lumity L90-R</Model><SerialNumber>PH2311</SerialNumber>
    <Programs><Program><Name>AutoSense OS</Name></Program><Program><Name>Music</Name></Program></Programs></Device>
  <Device Side="Left"><Manufacturer>Phonak</Manufacturer><Model>Aud&#233;o Lumity L90-R</Model><SerialNumber>PH2312</SerialNumber></Device>
  <Notes>Gain +3 dB at 2-4 kHz &amp; feedback check</Notes>
</FittingSession>`;
const MAP = `<Export><Client Id="SLT-26-011"/><ActionType>Mapping</ActionType><Date>2026-11-21</Date>
  <Implant side="right" type="CI"><Manufacturer>Cochlear</Manufacturer><Model>Nucleus 8</Model><SerialNumber>CI9</SerialNumber>
    <Electrode number="1" T="100" C="180" impedance="6.1"/><Electrode number="2" T="104" C="182" enabled="false"/></Implant></Export>`;

test('Noah-style export: patient number, devices by ear, programs, CI electrode levels', () => {
  const s = noah.parse(EXPORT, 'a.xml');
  assert.strictEqual(s.patient.number, 'slt-26-010');
  assert.strictEqual(s.patient.name, 'Meera Iyer');
  assert.strictEqual(s.at, '2026-11-20');
  assert.deepStrictEqual(s.devices.map((d) => [d.side, d.serial, d.type]), [['Right', 'PH2311', 'hearing-aid'], ['Left', 'PH2312', 'hearing-aid']]);
  assert.strictEqual(s.devices[0].model, 'Audéo Lumity L90-R');
  assert.deepStrictEqual(s.devices[0].programs, ['AutoSense OS', 'Music']);
  assert.match(s.notes, /& feedback/);
  assert.strictEqual(noah.parse(EXPORT).id, s.id, 'the same file has the same id');
  const m = noah.parse(MAP);
  assert.strictEqual(m.kind, 'mapping');
  assert.strictEqual(m.patient.number, 'SLT-26-011');
  assert.strictEqual(m.devices[0].type, 'ci');
  assert.deepStrictEqual(m.devices[0].electrodes, [{ n: 1, t: 100, c: 180, z: 6.1, on: true }, { n: 2, t: 104, c: 182, z: null, on: false }]);
  assert.strictEqual(noah.parse('<Patient><PatientNo>1</PatientNo></Patient>'), null);
});

test('export folder: a file saved by the fitting software reaches TJS through the bridge', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'session.xml'), EXPORT);
  const b = createBridge({ watch: dir, data: tmp(), log: () => {} });
  const port = await b.listen(0);
  try {
    const tok = (await call(port, 'POST', '/pair', { code: b.pairingCode() })).body.token;
    const list = (await call(port, 'GET', '/sessions', null, { Authorization: 'Bearer ' + tok })).body.sessions;
    assert.strictEqual(list.length, 1);
    // Matching in TJS: by case code (any case) and serial.
    const state = { patients: [{ id: 'p1', caseCode: 'SLT-26-010' }], devices: [{ id: 'd1', patientId: 'p1', serial: 'PH2311' }], fittings: [] };
    const m = L.matchBridgeSession(state, list[0]);
    assert.strictEqual(m.patient.id, 'p1');
    assert.deepStrictEqual(m.devices.map((x) => x.existing && x.existing.id), ['d1', null]);
    state.fittings.push({ bridgeRef: list[0].id });
    assert.strictEqual(L.matchBridgeSession(state, list[0]).already, true);
  } finally { await b.close(); }
});

test('devices: electrode counts and review alerts', () => {
  assert.strictEqual(L.electrodeCount({ type: 'ci', maker: 'Cochlear' }), 22);
  assert.strictEqual(L.electrodeCount({ type: 'ci', maker: 'Advanced Bionics' }), 16);
  assert.strictEqual(L.electrodeCount({ type: 'abi', maker: 'MED-EL' }), 12);
  assert.strictEqual(L.electrodeCount({ type: 'hearing-aid' }), 0);
  const d = { id: 'd', status: 'active', fittedAt: '2026-01-01', warrantyTo: '2026-12-20' };
  assert.deepStrictEqual(L.deviceAlerts(d, [], '2026-11-28'), ['Warranty ends 2026-12-20', 'No review for 6 months']);
  assert.deepStrictEqual(L.deviceAlerts(d, [{ deviceId: 'd', at: '2026-10-01' }], '2026-11-28'), ['Warranty ends 2026-12-20']);
  assert.deepStrictEqual(L.deviceAlerts(Object.assign({}, d, { status: 'lost' }), [], '2026-11-28'), []);
});
