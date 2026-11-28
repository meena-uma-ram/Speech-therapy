// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
// `npm start`: serves the app from this folder on http://localhost:8080 and opens it in the browser.
// No downloads, no dependencies: only Node.js. Usage: node scripts/serve.js [port] [--no-open]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
let port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8080);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '': 'text/plain; charset=utf-8' };
const BASE = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };

const server = http.createServer((req, res) => {
  let file;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, BASE); res.end(); return; }
  try { file = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400, BASE); res.end(); return; }
  if (file === '/') file = '/index.html';
  const full = path.join(root, path.normalize(file));
  // Only files inside the app folder, never the data folders or hidden files.
  if (file.indexOf('\0') >= 0 || !full.startsWith(root + path.sep) || /[\\/](\.|clinic-data|node_modules)/.test(file)) { res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain' }, BASE)); res.end('Not found'); return; }
  fs.readFile(full, (err, buf) => {
    // The requested path is not echoed back: a page must never be able to make this server say what it chooses.
    if (err) { res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain' }, BASE)); res.end('Not found'); return; }
    res.writeHead(200, Object.assign({ 'Content-Type': path.extname(full) in TYPES ? TYPES[path.extname(full)] : 'application/octet-stream', 'Cache-Control': 'no-cache' }, BASE));
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
});

function open(url) {
  if (args.includes('--no-open')) return;
  const cmd = process.platform === 'win32' ? 'start "" "' + url + '"' : process.platform === 'darwin' ? 'open "' + url + '"' : 'xdg-open "' + url + '"';
  exec(cmd, () => { /* no browser to open: the URL is printed */ });
}

if (require.main === module) {
  // If the port is taken (another copy is running), try the next one.
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && port < 8100) { port++; server.listen(port, '127.0.0.1'); }
    else { console.error('Could not start: ' + e.message); process.exit(1); }
  });
  server.on('listening', () => {
    const url = 'http://localhost:' + port + '/';
    console.log('TJS is running at ' + url + '\nOpen that address in Chrome, Edge, Firefox or Safari. Press Ctrl+C to stop.');
    open(url);
  });
  server.listen(port, '127.0.0.1');
}

module.exports = { server: server };
