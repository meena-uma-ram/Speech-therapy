// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
// Bundles index.html + CSS + JS into one self-contained file: tjs.html
// Usage: node scripts/build-single.js [--fragment out.html]
//   --fragment writes the page without <html>/<head>/<body> wrappers (for hosts that add their own).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
function fail(msg) { console.error('build-single: ' + msg); process.exit(1); }

const html = read('index.html');
const css = read('css/styles.css');
// The scripts, in the order index.html loads them, so the bundle never drifts from the page.
const scriptTags = html.match(/[ \t]*<script src="js\/[\w.-]+\.js"><\/script>\s*/g) || [];
if (!scriptTags.length) fail('no <script src="js/..."> tags found in index.html');
// Inline code must not contain "</script", which would end the <script> element early (and let the rest be read as HTML).
const js = scriptTags.map((t) => read(/src="([^"]+)"/.exec(t)[1])).join('\n').replace(/<\/(script)/gi, '<\\/$1');
const fontMatch = html.match(/<link rel="preconnect"[\s\S]*?display=swap">/);
const fonts = fontMatch ? fontMatch[0] : '';
const bodyOpen = /<body[^>]*>/.exec(html);
if (!bodyOpen) fail('no <body> in index.html');
const body = html.slice(bodyOpen.index + bodyOpen[0].length, html.indexOf(scriptTags[0].trim())).trim();

const fragIdx = process.argv.indexOf('--fragment');
if (fragIdx > -1) {
  const outFile = process.argv[fragIdx + 1];
  if (!outFile || outFile.startsWith('--')) fail('--fragment needs an output file name');
  const out = [
    '<title>TJS</title>',
    '<meta name="claude:viewport-fit-sides" content="cover">',
    '<meta name="referrer" content="no-referrer">',
    fonts,
    '<style>\n' + css + '\n</style>',
    body,
    '<script>\n' + js + '\n</script>'
  ].join('\n');
  fs.writeFileSync(outFile, out);
  console.log('wrote', outFile);
} else {
  const icon = 'data:image/svg+xml;base64,' + Buffer.from(read('icons/icon.svg')).toString('base64');
  const stylesheet = '<link rel="stylesheet" href="css/styles.css">';
  if (html.indexOf(stylesheet) < 0) fail('the stylesheet link was not found in index.html');
  // Replacement functions, not strings: "$&" or "$'" in the CSS or code must be copied as they are, not expanded.
  let out = html
    .replace(/  <link rel="manifest"[^>]*>\n/, '')
    .replace(/  <link rel="apple-touch-icon"[^>]*>\n/, '')
    .replace('href="icons/icon.svg"', () => 'href="' + icon + '"')
    .replace(stylesheet, () => '<style>\n' + css + '\n</style>');
  let first = true;
  out = out.replace(/[ \t]*<script src="js\/[\w.-]+\.js"><\/script>\s*/g, (m) => {
    if (!first) return '';
    first = false;
    return '  <script>\n' + js + '\n</script>\n';
  });
  fs.writeFileSync(path.join(root, 'tjs.html'), out);
  console.log('wrote tjs.html');
}
