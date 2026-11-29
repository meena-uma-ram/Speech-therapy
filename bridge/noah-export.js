// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
/*
 * Reads fitting sessions from XML files the fitting software exports into a folder (Noah or the maker's own
 * software, e.g. Phonak Target, Oticon Genie 2, Cochlear Custom Sound, MED-EL Maestro). No licence is needed:
 * the clinic points the export at the watched folder.
 *
 * Export formats differ between makers and versions, so this parser is tolerant: it looks for the usual element
 * names (case-insensitive) and ignores the rest. Check the mapping against your own exports before relying on it;
 * see docs/DEVICE-BRIDGE.md. Nothing here writes back to the fitting software.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function decode(s) {
  return String(s == null ? '' : s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); }).replace(/&amp;/g, '&').trim();
}
/* Text of the first element with one of these names inside `xml`. */
function tag(xml, names) {
  for (const n of names) {
    const m = new RegExp('<(?:\\w+:)?' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?' + n + '>', 'i').exec(xml);
    if (m) return decode(m[1].replace(/<[^>]+>/g, ''));
  }
  return '';
}
function attr(openTag, names) {
  for (const n of names) {
    const m = new RegExp('\\s' + n + '\\s*=\\s*"([^"]*)"', 'i').exec(openTag);
    if (m) return decode(m[1]);
  }
  return '';
}
/* Every element with this name, written as <X …>…</X> or <X …/>: [{ open: '<X …>', body: '…' }]. */
function blocks(xml, names) {
  const out = [];
  for (const n of names) {
    const re = new RegExp('<(?:\\w+:)?' + n + '(\\s[^>]*?)?(?:\\/>|>([\\s\\S]*?)</(?:\\w+:)?' + n + '>)', 'gi');
    let m;
    while ((m = re.exec(xml))) out.push({ open: '<' + n + (m[1] || '') + '>', body: m[2] || '' });
    if (out.length) break;
  }
  return out;
}
function side(s) {
  s = String(s || '').toLowerCase();
  if (/^(r|right|rechts|droit)/.test(s)) return 'Right';
  if (/^(l|left|links|gauche)/.test(s)) return 'Left';
  if (/bin|both/.test(s)) return 'Both';
  return '';
}
function typeOf(maker, model, explicit) {
  const e = String(explicit || '').toLowerCase();
  if (/abi|brainstem/.test(e)) return 'abi';
  if (/ci|cochlear implant|implant/.test(e)) return 'ci';
  if (/bone|baha|ponto/.test(e)) return 'bone-anchored';
  const m = (maker + ' ' + model).toLowerCase();
  if (/nucleus|kanso|synchrony|sonnet|rondo|naida ci|harmony|neuro 2|cp\d{3}/.test(m)) return 'ci';
  if (/baha|ponto|bonebridge|osia/.test(m)) return 'bone-anchored';
  return 'hearing-aid';
}

/* One exported file → one fitting session, or null if it holds no device. */
function parse(xml, fileName) {
  const devices = blocks(xml, ['Device', 'HearingInstrument', 'Instrument', 'Implant', 'Processor']).map(function (b) {
    const maker = tag(b.body, ['Manufacturer', 'Maker', 'Brand']) || attr(b.open, ['manufacturer', 'maker']);
    const model = tag(b.body, ['Model', 'ModelName', 'ProductName', 'Name']) || attr(b.open, ['model', 'name']);
    const electrodes = blocks(b.body, ['Electrode', 'Channel']).map(function (e) {
      const n = function (v) { return v === '' || isNaN(Number(v)) ? null : Number(v); };
      return { n: n(attr(e.open, ['number', 'id', 'index']) || tag(e.body, ['Number'])), t: n(attr(e.open, ['t', 'tlevel', 'thr']) || tag(e.body, ['T', 'TLevel'])),
        c: n(attr(e.open, ['c', 'clevel', 'm', 'mcl', 'mlevel']) || tag(e.body, ['C', 'CLevel', 'M', 'MCL'])), z: n(attr(e.open, ['impedance', 'z']) || tag(e.body, ['Impedance'])),
        on: !/false|off|disabled/i.test(attr(e.open, ['enabled', 'active']) || '') };
    }).filter(function (e) { return e.n != null; });
    return {
      side: side(attr(b.open, ['side', 'ear']) || tag(b.body, ['Side', 'Ear'])), maker: maker, model: model,
      serial: tag(b.body, ['SerialNumber', 'Serial', 'SerialNo']) || attr(b.open, ['serial', 'serialnumber']),
      firmware: tag(b.body, ['Firmware', 'FirmwareVersion', 'SoftwareVersion']),
      type: typeOf(maker, model, tag(b.body, ['DeviceType', 'Type']) || attr(b.open, ['type'])),
      programs: blocks(b.body, ['Program', 'Programme']).map(function (p) { return tag('<x>' + p.body + '</x>', ['Name']) || decode(p.body.replace(/<[^>]+>/g, '')) || attr(p.open, ['name']); }).filter(Boolean).slice(0, 12),
      electrodes: electrodes
    };
  });
  if (!devices.length) return null;
  // <Patient>…</Patient>, or a self-closing <Client Id="…"/>.
  const selfClosing = /<(?:\w+:)?(?:Patient|Client)\b[^>]*\/>/i.exec(xml);
  const pt = blocks(xml, ['Patient', 'Client'])[0] || { open: selfClosing ? selfClosing[0] : '', body: selfClosing ? '' : xml };
  const at = tag(xml, ['SessionDate', 'ActionDate', 'FittingDate', 'Date', 'CreateDate']) || attr(xml.slice(0, 2000), ['date', 'created']);
  const date = /^\d{4}-\d{2}-\d{2}/.test(at) ? at.slice(0, 10) : new Date().toISOString().slice(0, 10);
  return {
    id: 'brg_' + crypto.createHash('sha256').update(xml).digest('hex').slice(0, 16),
    source: 'noah-export', file: fileName || '', at: date,
    software: tag(xml, ['FittingSoftware', 'Software', 'Application', 'ModuleName']),
    kind: /map|mapping/i.test(tag(xml, ['ActionType', 'SessionType', 'TypeOfData'])) || devices.some(function (d) { return d.electrodes.length; }) ? 'mapping' : 'fine-tune',
    patient: {
      number: tag(pt.body, ['PatientNo', 'PatientNumber', 'ExternalId', 'ClientNo', 'Id']) || attr(pt.open, ['id', 'number']),
      name: [tag(pt.body, ['FirstName', 'GivenName']), tag(pt.body, ['LastName', 'FamilyName', 'Surname'])].filter(Boolean).join(' '),
      dob: tag(pt.body, ['DateOfBirth', 'BirthDate', 'DOB'])
    },
    devices: devices,
    notes: tag(xml, ['Notes', 'Comment', 'Remark']).slice(0, 2000)
  };
}

/* Watch a folder; call onSession(session) for each new export file (existing files are read once at start). */
function watch(dir, onSession, log) {
  const seen = new Set();
  function scan() {
    let files = [];
    try { files = fs.readdirSync(dir).filter(function (f) { return /\.xml$/i.test(f); }); } catch (e) { log && log('Cannot read ' + dir + ': ' + e.message); return; }
    files.forEach(function (f) {
      const full = path.join(dir, f);
      let st;
      try { st = fs.statSync(full); } catch (e) { return; }
      const key = f + ':' + st.size + ':' + st.mtimeMs;
      if (seen.has(key) || st.size > 20 * 1024 * 1024) return;
      seen.add(key);
      try {
        const s = parse(fs.readFileSync(full, 'utf8'), f);
        if (s) onSession(s); else log && log('No device found in ' + f);
      } catch (e) { log && log('Could not read ' + f + ': ' + e.message); }
    });
  }
  scan();
  // Polling works on network drives and every platform; exports are small and infrequent.
  const timer = setInterval(scan, 3000);
  return { close: function () { clearInterval(timer); }, scan: scan };
}

module.exports = { parse: parse, watch: watch };
