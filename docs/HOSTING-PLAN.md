# Hosting plan: TJS as a web app and a mobile app

TJS is one code base (`index.html`, `js/`, `css/`). The same app runs in a browser, installs on a phone, and can be put in the app stores. What decides whether a whole clinic shares one set of records is **where the data is hosted**, not the app. This plan covers both, in the order to do them.

## Where things stand (December 2026)

| Piece | Status |
|---|---|
| Web app | Live on Cloudflare (Worker **speech-therapy**), published from `main`. Single-device: each browser keeps its own records |
| Installable app (PWA) | Done. Android, iPhone/iPad, Windows and Mac can install it from the website, it works offline, and it accepts files shared from WhatsApp on Android |
| Phone layout | Done. Bottom navigation, one-column cards, large touch targets |
| Clinic server (`server/`) | Done, tested. One clinic's shared records, role rules and the shared care record enforced on the server, encrypted at rest, HTTPS built in (`--tls-cert`, `--tls-key`) |
| Hosted database (Supabase) | Schema and row-level security done and tested (`supabase/migrations/0001`–`0003`). The app does not talk to it yet (task 4.14 in [BACKEND-PLAN.md](BACKEND-PLAN.md)) |
| TJS Pay (billing) | Separate Cloudflare Worker (`pay/`), deployed by hand with `wrangler deploy`. Connected to TJS: sessions marked *Due* are invoiced there and their status comes back. In India PayPal takes no rupee payments, so Indian clinics record cash, UPI and card there until an Indian provider (e.g. Razorpay) is added |
| App store apps | Not started |

## The recommendation in one paragraph

Host the **existing clinic server on a small cloud server in India** (Mumbai), behind its own HTTPS address, so every computer and phone at the clinic uses the same records from anywhere, without a VPN. Then publish the same app to **Google Play** (as a Trusted Web Activity) and the **App Store** (as a Capacitor app with a few native features). Move to the **Supabase** design only when TJS serves several clinics as a service. Keep every clinic's data in its own region (India: Mumbai; Sweden and the EU: Stockholm or Frankfurt).

```
                      app.yourclinic.in  (HTTPS, Let's Encrypt)
 Phones (installed app) ─┐        │
 Laptops (browser)  ─────┼──────► │  Cloud server, Mumbai region
 Clinic PCs ─────────────┘        │   node server/server.js
                                  │   clinic-data/ (encrypted, encrypted disk)
 Fitting PC (Noah) ── Device Bridge ┘   nightly encrypted backup → second region-local store
```

## Phase 1 – one clinic online (2–3 weeks of work)

1. **Pick the region and provider.** AWS Mumbai (ap-south-1), Azure Central India, Google Cloud Mumbai or DigitalOcean Bangalore all work. A 2 vCPU / 2–4 GB machine is plenty for one clinic. For a Swedish clinic, use Stockholm.
2. **Domain and HTTPS.** Point `app.<clinic-domain>` at the server. Use Caddy (or certbot) for a free Let's Encrypt certificate, or run TJS directly with `--tls-cert/--tls-key`. Terminate HTTPS on our own server, not on a tunnel or CDN, so no other company sees patient data in transit (see option 5 in [SYNC-OPTIONS.md](SYNC-OPTIONS.md)).
3. **Harden the machine.** Full-disk encryption, automatic security updates, firewall open only on 443 (and 22 from your own IP, or use the provider's console instead of SSH), a non-root service user, `THERAPY_DATA_PASSPHRASE` from the provider's secret store, start on boot (systemd unit in [SERVER-SETUP.md](SERVER-SETUP.md)).
4. **Backups.** Nightly encrypted backup (Privacy → Backups & keys format) to object storage in the **same country**, with 30 days of versions. Do a restore test before going live, then every quarter. Keep the key file separate from the backups.
5. **Monitoring.** An uptime check on `/api/info`, disk-space alerts, and the server's access log kept for at least 180 days (CERT-In asks Indian providers to keep logs that long; check with the lawyer).
6. **Two-step sign-in.** Before real patients, add a one-time code by authenticator app for every account (the hosted plan requires it; the clinic server should match).
7. **Paperwork.** The cloud provider becomes a processor: sign its DPA and list it in [legal/05-subprocessors.md](legal/05-subprocessors.md). Update the privacy notice to say where data is hosted.

Cost: roughly ₹1,000–2,500 (US$12–30) a month for the server, backups and domain.

## Phase 2 – the mobile apps (2–4 weeks, after phase 1)

The installed web app (PWA) already works on phones today, so store apps are optional. They help with trust ("download TJS from the Play Store"), push notifications on iPhone, and device management at larger clinics. They only make sense once phase 1 is done, because a store app on its own would keep data on one phone.

| | Android | iPhone and iPad |
|---|---|---|
| How | **Trusted Web Activity**: a thin Play Store app that opens the hosted app full screen (made with Bubblewrap or PWABuilder). Updates go out with the website, no store review for each change | **Capacitor** shell around the same code. Apple rejects apps that are only a website, so add native value: push notifications for referrals and reminders, Face ID / fingerprint to unlock, the camera document scanner for reports, and the share sheet for files from WhatsApp |
| Needs | Google Play developer account (US$25 once); a `/.well-known/assetlinks.json` file on the website linking the domain to the app | Apple Developer Program (US$99 a year); a Mac with Xcode, or a cloud build service (Codemagic, Ionic Appflow, Expo EAS) |
| Store forms | Health app declaration, data safety form, privacy policy link, account deletion route | Privacy "nutrition" labels, privacy policy link, in-app account deletion, review notes with a demo account |
| Keep | Same sign-in, same server, nothing extra stored on the phone (records are held in memory while signed in, as in the browser) | Same |

Publish under the clinic's or the author's developer account, keep the "Created by Meenakshi Ramesh" credit on the store page and in the app, and sell it under the TJS Proprietary Licence (see [LEGAL.md](LEGAL.md), section 1).

## Phase 3 – TJS as a service for many clinics (when needed)

Follow [BACKEND-PLAN.md](BACKEND-PLAN.md): Supabase Pro per region (Mumbai, Stockholm), Edge Functions pinned to the region, patient keys in AWS KMS outside the database backups, MFA required by row-level security. The schema, row-level security, department rules and the shared care record are written and tested (`npm run test:db`). The main remaining job is replacing the sync layer (`js/sync.js`) with calls to the hosted API (task 4.14). Cost starts around US$25–60 a month per region, plus KMS and SMS/WhatsApp providers.

## Who sees what, wherever it is hosted

The **shared care record** works the same in all three: every department caring for a patient sees the others' reports, goals, sessions and devices (read only), and only the department that owns a record can change it. The director chooses under **Privacy → Settings** whether records open to the *care team* (the default) or to *every department in the clinic*. The rule is in `js/logic.js` (`recordDept`, `canEditRecord`), enforced by the clinic server (`js/sync.js`) and by the hosted database (`supabase/migrations/0003_shared_care.sql`).

## Decisions for you

1. **Region and provider** for the first clinic (Mumbai on AWS is the default suggestion).
2. **Domain name** for the app (for example `app.<clinic>.in`).
3. **Store accounts:** whose name the Google Play and Apple developer accounts are in (the clinic's organisation account is better than a personal one: it needs a D-U-N-S number for Apple).
4. **Sharing default:** keep *care team*, or open records to the whole clinic.
5. **Lawyer check** ⚖️ before real patients: the cloud provider as processor and log retention. The draft privacy notice says only the clinicians caring for the patient see their record, which matches the *care team* setting; choosing *whole clinic* means changing the notice first.
