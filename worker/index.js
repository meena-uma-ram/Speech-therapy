// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
/*
 * The TJS site: the app's files are static; /pay/ is TJS Pay, reached through a Cloudflare service binding so it opens
 * at the same address and inside the TJS screens. This published site runs the demo, so TJS Pay is its demo.
 */
const PAY_ORIGIN = 'https://tjs-pay.meena-uma.workers.dev';

/*
 * Clinic check-ins, for the owner of TJS: each clinic set up on any browser sends its name, how many accounts it has,
 * how many used it in the last 7 days, and the app version (see js/app.js, sendCheckIn). Nothing about patients or
 * staff. Kept in the D1 database bound as CLINICS; read on /owner with the OWNER_KEY secret.
 */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const json = (body, status, extra) => new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, extra || {}) });
const MAX_CLINICS = 20000;

async function checkIn(req, env) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405, CORS);
  if (!env.CLINICS) return json({ error: 'not set up' }, 503, CORS);
  const text = await req.text();
  if (text.length > 2000) return json({ error: 'too large' }, 413, CORS);
  let b;
  try { b = JSON.parse(text); } catch (e) { return json({ error: 'bad json' }, 400, CORS); }
  const id = String(b.id || '');
  if (!/^[a-z0-9]{16,40}$/.test(id)) return json({ error: 'bad id' }, 400, CORS);
  const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  const name = String(b.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
  const users = int(b.users, 100000), active7 = Math.min(users, int(b.active7, 100000));
  const version = String(b.version || '').replace(/[^\w .·:()-]/g, '').slice(0, 60);
  const now = new Date().toISOString();
  const known = await env.CLINICS.prepare('SELECT 1 FROM clinics WHERE id = ?').bind(id).first();
  if (!known) {
    const n = await env.CLINICS.prepare('SELECT COUNT(*) AS n FROM clinics').first();
    if (n && n.n >= MAX_CLINICS) return json({ error: 'full' }, 429, CORS);
  }
  await env.CLINICS.prepare('INSERT INTO clinics (id, name, users, active7, version, first_seen, last_seen, pings) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, 1) ' +
    'ON CONFLICT(id) DO UPDATE SET name = excluded.name, users = excluded.users, active7 = excluded.active7, version = excluded.version, last_seen = excluded.last_seen, pings = clinics.pings + 1')
    .bind(id, name, users, active7, version, now).run();
  return json({ ok: true }, 200, CORS);
}

function sameKey(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function clinicList(req, env) {
  const key = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.OWNER_KEY || !sameKey(key, env.OWNER_KEY)) return json({ error: 'Owner key not recognised.' }, 401);
  if (!env.CLINICS) return json({ error: 'Database not connected.' }, 503);
  const r = await env.CLINICS.prepare('SELECT id, name, users, active7, version, first_seen, last_seen, pings FROM clinics ORDER BY last_seen DESC').all();
  return json({ clinics: r.results || [], now: new Date().toISOString() });
}

function ownerPage() {
  const nonce = btoa(String.fromCharCode.apply(null, crypto.getRandomValues(new Uint8Array(16))));
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>TJS – clinics</title><style nonce="${nonce}">
body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#f4f2ec;color:#1d2433}main{max-width:1000px;margin:0 auto;padding:24px}
h1{font-family:Georgia,serif;margin:0 0 4px}.muted{color:#6b7280}.card{background:#fff;border-radius:12px;padding:16px 20px;margin:16px 0;box-shadow:0 1px 3px #0001}
.tiles{display:flex;gap:12px;flex-wrap:wrap}.tile{flex:1;min-width:140px}.tile b{display:block;font-size:28px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #eee}th{font-size:12px;text-transform:uppercase;color:#6b7280}
.on{color:#1d7a46;font-weight:600}.quiet{color:#9a5b00}.off{color:#9ca3af}input{font:inherit;padding:8px 10px;border:1px solid #ccc;border-radius:8px;width:320px;max-width:100%}
button{font:inherit;padding:8px 14px;border:0;border-radius:8px;background:#1f3a5f;color:#fff;cursor:pointer}.err{color:#b42318}
</style></head><body><main><h1>Clinics using TJS</h1><p class="muted">Each clinic sends its name, number of accounts, how many used it in the last 7 days, and when it was last used. Nothing about patients or staff.</p>
<form id="f" class="card"><label>Owner key <input id="k" type="password" autocomplete="current-password" required></label> <button>Show</button> <span id="e" class="err"></span></form>
<div id="out"></div></main><script nonce="${nonce}">
const $=(s)=>document.querySelector(s), esc=(s)=>String(s).replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const days=(t,now)=>Math.floor((Date.parse(now)-Date.parse(t))/864e5);
const ago=(d)=>d<=0?'today':d===1?'yesterday':d+' days ago';
async function load(key){
  const r=await fetch('/telemetry/clinics',{headers:{Authorization:'Bearer '+key},cache:'no-store'});
  const d=await r.json().catch(()=>({error:'Could not read the answer.'}));
  if(!r.ok){$('#e').textContent=d.error||'Not allowed.';sessionStorage.removeItem('tjs-owner');return;}
  sessionStorage.setItem('tjs-owner',key);$('#f').hidden=true;
  const c=d.clinics, active=c.filter((x)=>days(x.last_seen,d.now)<=7), month=c.filter((x)=>days(x.last_seen,d.now)<=30);
  const users=c.reduce((n,x)=>n+x.users,0);
  $('#out').innerHTML='<div class="tiles"><div class="card tile"><span class="muted">Clinics signed up</span><b>'+c.length+'</b></div>'+
   '<div class="card tile"><span class="muted">Used in the last 7 days</span><b>'+active.length+'</b></div>'+
   '<div class="card tile"><span class="muted">Used in the last 30 days</span><b>'+month.length+'</b></div>'+
   '<div class="card tile"><span class="muted">User accounts</span><b>'+users+'</b></div></div>'+
   '<div class="card"><table><thead><tr><th>Clinic</th><th>Users</th><th>Active, last 7 days</th><th>Last used</th><th>Using?</th><th>Signed up</th><th>Version</th></tr></thead><tbody>'+
   (c.length?c.map((x)=>{const dd=days(x.last_seen,d.now),st=dd<=7?['on','Yes']:dd<=30?['quiet','Not this week']:['off','Stopped'];
     return '<tr><td><strong>'+esc(x.name||'(no name)')+'</strong></td><td>'+x.users+'</td><td>'+x.active7+'</td><td>'+ago(dd)+'</td><td class="'+st[0]+'">'+st[1]+'</td><td>'+esc(x.first_seen.slice(0,10))+'</td><td class="muted">'+esc(x.version)+'</td></tr>';}).join('')
    :'<tr><td colspan="7" class="muted">No clinics yet.</td></tr>')+'</tbody></table></div>';
}
$('#f').addEventListener('submit',(e)=>{e.preventDefault();$('#e').textContent='';load($('#k').value);});
const saved=sessionStorage.getItem('tjs-owner'); if(saved) load(saved);
</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/telemetry/ping') return checkIn(req, env);
    if (url.pathname === '/telemetry/clinics') return clinicList(req, env);
    if (url.pathname === '/owner') return ownerPage();
    if (url.pathname === '/pay') return Response.redirect(url.origin + '/pay/' + url.search, 301);
    if (url.pathname.startsWith('/pay/') && env.PAY) {
      // TJS Pay sees its own address, so the links it writes (family payment pages) point to it.
      const target = new URL(url.pathname.slice(4) + url.search, PAY_ORIGIN);
      const res = await env.PAY.fetch(new Request(target, req));
      const out = new Response(res.body, res);
      // TJS shows TJS Pay inside its own page (same address), so TJS Pay may be framed by this site only.
      const csp = out.headers.get('Content-Security-Policy');
      if (csp) out.headers.set('Content-Security-Policy', csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
      return out;
    }
    return env.ASSETS.fetch(req);
  },
};
