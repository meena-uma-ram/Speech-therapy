// SPDX-License-Identifier: LicenseRef-TJS-Proprietary
// Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. Proprietary: see LICENSE.
/*
 * The TJS site: the app's files are static; /pay/ is TJS Pay, reached through a Cloudflare service binding so it opens
 * at the same address and inside the TJS screens. This published site runs the demo, so TJS Pay is its demo.
 */
const PAY_ORIGIN = 'https://tjs-pay.meena-uma.workers.dev';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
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
