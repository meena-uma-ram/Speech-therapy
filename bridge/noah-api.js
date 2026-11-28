// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
/*
 * Live link to Noah 4 / Noah ES through HIMSA's integration interface.
 *
 * Noah is how fitting software from Phonak, Oticon, Signia, ReSound, Widex, Starkey and others shares patients and
 * fitting sessions. Talking to it directly needs HIMSA membership, their SDK (Windows, .NET/COM) and a licence, none
 * of which can be shipped here. This adapter is the place to plug that SDK in: it must call onSession() with the same
 * shape noah-export.js produces. Until then, use the export-folder adapter, which works with every maker today.
 */
'use strict';

function start() {
  throw new Error('The Noah API adapter needs the HIMSA Noah SDK and a HIMSA licence. Use --watch <export folder> instead (see docs/DEVICE-BRIDGE.md).');
}

module.exports = { start: start };
