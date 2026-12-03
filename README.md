# TJS

A workspace for a multi-department clinic. It started with speech **diagnostics** and speech **therapy**, including university clinics where supervisors allot cases to students. It now also covers a **front desk**, **audiology** (hearing aids, cochlear and brainstem implants), **auditory-verbal therapy**, **occupational therapy**, **physiotherapy**, **behaviour therapy** and **doctors** (paediatrics, neurology, ENT and others). Patients move between departments by referral. It also covers the daily work: a timetable, SMART goals, materials, session logging, progress and family reports.

## Departments

The organisation lead manages departments under **Privacy → Departments**. The organisation lead is a supervisor with no department. Each department has a discipline, which gives it the right forms and job titles. For example, a therapist in Audiology is an "Audiologist", and a supervisor in Physiotherapy is "Head of physiotherapy". People are put in a department when they are invited, or later with **Department** next to their name.

**Case codes** show where a patient first came: the letters are that department's code (`AUD-26-047` came to Audiology first; speech patients, diagnostics included, are `SLT`), and the number runs across the whole clinic, so every code is unique. The code never changes when the patient is referred on. The patient page says *First came to …*, the patient list filters by it, and the director's **Reports** shows where new patients came first. Patients registered before this change keep their codes.

A patient can be with several departments at once. The **Departments** strip on the patient page shows each one, its status (*Referred*, *To allot*, *In care*, *Discharged*) and the clinician. A patient reaches a department in one of three ways:

- **From the front desk (Intake).** The front desk registers the patient with no clinical fields, records consent, and sends them to a department with a priority and reason. The patient then waits on that department's **To allot** list.
- **By referral.** Anyone caring for the patient chooses **Refer to department**. The head of the receiving department sees the patient and **accepts** or **declines** with a reason, and the person who referred is told either way.
- **Directly.** Staff in a department register the patient themselves. A clinician gets the patient allotted to them; a department head puts the patient on the list to allot.

**Shared care record.** Every department caring for a patient sees the others' work, read only. Open Noah as his speech therapist and the **All departments** tab shows the paediatrician's consultation and developmental screen, their plan (supplements, sleep routine), their goals and the next paediatric review, next to speech therapy's own goals and sessions. Each card says *Your department* or *Read only*. Only the department that owns a report, goal, session, session log, device or letter can change it (the director can change anything; the front desk still books and checks in every department's sessions). Two shared actions cross departments: withdrawing consent to treatment cancels every department's upcoming sessions, and anyone invited to observe or co-treat can answer the invitation. Under **Privacy → Settings** the director chooses who can open a record: the **care team** (departments caring for the patient or asked to; the default, and what the privacy notice describes) or the **whole clinic** (every department's clinicians and heads; students still only their own cases). The browser, the clinic server and the hosted database (`supabase/migrations/0003_shared_care.sql`) apply the same rule.

The **Department** page gives a head referrals in, the list to allot, the patients in care and referrals sent out. A clinician sees their own patients there. Diagnostics and Speech therapy keep their own workflow (**Diagnostics**, **Cases**): referrals they accept join those queues, and their screens keep the department records up to date.

**Who sees what**

| Role | Home page | Sees |
|---|---|---|
| Director (organisation lead) | Overview | Every department, read only. Manages departments, people, supervisors' leave and erasure, but does not answer referrals, allot, assess, review students' work or arrange cover: each department's supervisor does that. Oversees the front desk (its **Front desk** page, read only) but does not register patients, book, check in, take payments or record consent: the front desk does that. Can ask for a new patient. |
| Department supervisor | My department | Their department's patients, sessions, materials, leave and students' work. |
| Clinician | My day | Patients allotted to them, their department's waiting list, assessments and letters. |
| Student | My day | Cases their supervisor allots (with the family's consent) and their coursework. |
| Front desk | Today | Every patient's registration, departments and consent; books sessions and checks patients in. No diagnosis, notes, goals, evaluations or devices. |

Every department works the same way, with the same Department page tabs: Referrals in, Waiting list, To allot, Caseload, Assessed, Students' work, Reschedules, Letters to send, Consent to ask again and Referred out. Audiology adds Devices due; the medical departments add Investigations pending.

- **New patients** come two ways. Walk-ins are registered at the front desk. Everyone else is a request (from the director, another department, a clinician, or an outside referrer entered by the front desk): the department's supervisor accepts it, the front desk registers the patient, and they join the waiting list labelled with where they came from.
- **Leave** goes to the person's own department supervisor, who approves or declines it before arranging cover; supervisors ask the director. Cover comes only from the same department.
- **People:** supervisors add, reset and remove their own department's clinicians and students; the director can add anyone.
- **Registers:** clinicians and students keep daily, weekly and monthly registers, filled in from their sessions, with their own remarks. Their supervisor checks each one (approve or send back) and sends the department's monthly register to the director.
- **Fees and income:** each department sets its services and fees; the front desk records payment at check-in (paid, insurance, waived or due). The director's **Reports** page shows income and patients by department and month, which department brings in most, and which monthly registers are in.
- **Billing with TJS Pay:** a visit marked **Due** goes to [TJS Pay](pay/README.md), which invoices the family (PayPal, or cash, UPI and bank transfers recorded there) and chases it. Each session then shows *TJS Pay: To invoice*, *Invoiced*, *Overdue* or *Paid*, and becomes *Paid* here when TJS Pay has the money. The front desk presses **Send to TJS Pay** on **Today**; the director sees **Billing in TJS Pay** on **Reports** and connects it under **Privacy → Settings → TJS Pay** (on the clinic server: `TJS_PAY_URL` and `TJS_PAY_KEY`, see [docs/SERVER-SETUP.md](docs/SERVER-SETUP.md)). Only billing facts are sent, never diagnoses, notes or goals. The two demos are one clinic: the TJS demo is connected to the TJS Pay demo (same departments, fees and patients, in rupees, PayPal simulated).
- **TJS Pay inside TJS:** TJS Pay opens inside TJS at the same address (`/pay/`), as the signed-in person's part of it, with no separate sign-in or role switch. The front desk gets **Billing** (invoices, payments, insurance, check-in links); each department head gets **Budget** (their budget, spending and money requests, no patients' bills); the director gets **Billing & finance**; the front desk and director see a patient's bills on the patient's **Billing** tab. Each clinic chooses who does finance (department budgets and money requests) under **Privacy → Settings → TJS Pay**: the front desk, with the director overseeing (the default), or the director. The departments are TJS's: TJS Pay follows their names, codes and fees, and only budgets are set there. On the clinic server, the server tells TJS Pay who each person is and what they may do (signed with `TJS_PAY_KEY`); TJS Pay checks it again.
- **Materials** belong to a department. Nothing is lent between departments; the director sees them all.
- **Team calendar** shows colleagues in the same department.

The clinic server enforces the same rules, and so does the planned hosted database (`supabase/migrations/0002_departments.sql` and `0003_shared_care.sql`).

**Overview** is the home page for supervisors and department heads. It shows patients in care, today's sessions, referrals waiting, patients to allot, devices to review and sessions needing cover, with a table of every department and a "Needs attention" list.

## Evaluations for every discipline

The patient page has an **Evaluations** tab for patients outside speech. Forms are saved as drafts, completed, amended and printed.

- **Audiology:**
  - Pure-tone audiometry, with an **audiogram** drawn as you type. It uses the standard O, X, < and > symbols, and NR for no response. Each ear gets a four-frequency average and its WHO 2021 grade.
  - Tympanometry and reflexes, OAE, ABR and speech audiometry.
  - Hearing aid evaluation, and cochlear or brainstem implant candidacy.
- **OT:** standardised tests, daily living, fine motor and sensory processing.
- **PT:** range of motion, strength, GMFCS, balance, gait and outcome measures.
- **AVT:** devices, wear time and hearing age, the Ling six-sound check, and auditory skill level.
- **Behaviour therapy:** a functional behaviour assessment.
- **Doctors:** a consultation, plus ENT, neurology and developmental forms.

Clinicians in these departments book sessions and set goals in their own discipline's areas. A department session belongs to that clinician, so it appears on their schedule.

**Pure-tone audiometry.** Each threshold has two ticks: **M** (the other ear was masked) and **NR** (no response). For a no-response point, type the highest level presented; leave it empty to use the audiometer limit (120 dB air, 70 dB bone). Typing `NR 100` also works. The audiogram uses the standard symbols: right O / <, left X / >, masked △ / [ and □ / ], and an arrow for no response. No-response points aren't joined into the line or counted in air–bone gaps, and an average that includes one shows as "≥". Record the masking noise and levels under *Masking levels / notes*.

## Hearing devices and the fitting PC

Audiology and AVT patients have a **Devices** tab for hearing aids, cochlear implants, brainstem implants, bone-anchored devices and remote microphones. Each records maker, model, serial, firmware, programs, warranty and status. Fitting sessions are recorded on each device. Implant maps hold T and C/M levels and impedances per electrode. Devices whose warranty is ending, or that have had no review for six months, are flagged.

The **TJS Device Bridge** (`bridge/`) runs on the PC with the fitting software (Noah, Phonak Target, Cochlear Custom Sound and others). It offers each saved session to TJS, where the audiologist checks it and imports it. Sessions are matched by case code and device serial. See [docs/DEVICE-BRIDGE.md](docs/DEVICE-BRIDGE.md), and try it with `npm run bridge:mock`.

## Countries

TJS is privacy by design for clinics anywhere, built for the strictest laws (Europe's **GDPR** and India's **DPDP Act**). Under **Privacy → Settings → Country** (India, Sweden, another EU/EEA country, UK, other) a supervisor sets which law applies, the authority patients can complain to (named in notices and receipts), guardianship options, consent languages (Swedish added), the age at which consent is asked again, and the clinic's legal checklist. Every country's details are drafts for a local lawyer: see [docs/legal/13-countries.md](docs/legal/13-countries.md). The USA (HIPAA) is not covered.

## Demo and clinics: separate workspaces

The first screen asks: **Try the demo** or **Set up my clinic**. Each device keeps the two completely apart.

| | Demo | Clinic |
|---|---|---|
| Data | A full fake clinic: ten departments, a front desk, staff in each, patients at every stage, referrals between departments, hearing aids and a cochlear implant, coursework, messages | Starts **empty** |
| Accounts | Demo accounts, password `demo1234` | You create the first supervisor with **your own password**; they add everyone else |
| Encryption | Not needed (fake data) | A passphrase is **required before any patient can be added** |
| Banner | "Demo – fake data only" on every screen | None |
| Tools | **+ Generate fake patients** (Indian names, child and adult cases, waiting list → allotment → therapy → discharge, spread across every role), **Reset demo**, simulated one-time code for identity checks ("Demo code: 123456") | **Clean start** deletes every patient *and every account*, then asks for a new first supervisor |

So you can always show TJS to people with a full, realistic demo, and your clinic's real records are never mixed with it. Switch from the sign-in screen (*Open the demo* / *Go to my clinic*). A clinic server started with `--demo` runs the demo for everyone.

**Several clinics on one browser.** One browser can hold more than one clinic. Use *+ Set up a new clinic* on the lock or sign-in screen, or *Set up a new clinic* in the name panel (top right). Each clinic has its own patients, accounts, encryption passphrase and files, and signing in to one never shows another. Only the clinic names are stored openly, so the lock and sign-in screens can list them. Switch between clinics from those screens or from the name panel.

## Consent

Consent has its own page (**Patient → Details & consent → Record consent**), and new patients go straight to it after registration.

1. **Language and format:** English, Tamil, Hindi, Malayalam or Kannada; **accessible mode** (pictures, simple sentences, larger text, read aloud, a witness) for aphasia, dementia, low literacy or low vision.
2. **Who consents:** the patient, a parent, a guardian, or a legal guardian / nominated representative of an adult, with the **legal basis** and a reference.
3. **Answers per purpose, nothing pre-ticked.** Consent to *assessment and therapy* (clinical) is separate from each use of data: keeping records, supervised students, reports to the family, reminders, pseudonymised teaching use.
4. **Their consent, given by them:** signature on screen, a photo of a signed paper form, or a thumbprint with a witness. The clinician never answers for them.
5. **Identity check, kept separate:** known to the clinic, ID document seen (type only, no number), or a one-time code to their registered phone (simulated in the demo; real SMS needs the online version). A code proves who has the phone, not what they chose, so it is never taken as consent. For a child, it helps make the parent's consent verifiable.
6. **Sealed** into an **append-only ledger**: each entry records purpose, decision, who, relationship, recorded by, notice version, language and method, and its hash includes the previous entry's, so any later change shows. A **receipt** can be printed or copied for the family.

**Withdrawal** is per purpose and takes effect at once: no students → the case comes off the student and goes back to *To allot*, students are removed as observers; no treatment → upcoming sessions are cancelled; no reminders → reminders stop; no teaching → coursework can't be copied out; no records → the supervisor is asked to review for erasure. **Ask again** is flagged when a child turns 18, the guardian changes, a new purpose is added, the notice changes, or consent predates the ledger (*Cases → Consent to ask again*).

The notice text is versioned. **English is a draft for clinical and legal review; the other four languages are draft translations** that must be checked by a qualified translator. The app says so, and asks the clinician to confirm the notice was explained.

## Files: scanned reports, letters, photos, voice notes

Each patient has a **Files** tab. Add scanned reports, referral letters, audiograms, school reports, photos, voice notes and videos (PDF, JPG/PNG/WebP, audio, video; up to 25 MB each):

- **Choose files**, **Take a photo** (phone camera), or **drag and drop**, also straight out of Gmail or Outlook.
- **From WhatsApp on Android:** install TJS as an app, then in WhatsApp press and hold the photo, PDF or voice note → **Share → TJS**. It lands in **Files to file** (top bar and Inbox), where you choose the patient. On iPhone: *Share → Save to Files*, then *Choose files*.
- Files are **encrypted** with the patient's own key (on the clinic server: encrypted on the server's disk), shown only to people who can see that patient, included in backups, and **erased with the patient**.
- *Open* shows photos, plays audio and video, and opens PDFs in a new tab. *Save a copy* writes an unencrypted copy: delete it when done.
- **Automatic intake** from the clinic's own email address or WhatsApp Business number needs the online version (see docs/BACKEND-PLAN.md).

## Emails after an assessment

When an assessment is complete, its page offers **Email the report to the family**, **Thank the referrer** and **Other email**. TJS drafts each one from the assessment (what was done, found and recommended, and the next step). You check and edit it, then **Open in my email program** (or copy the text) and tick **I have sent it**.

**Sending straight from TJS (clinic server):** once a supervisor sets up the clinic's email account under **Privacy → Email** (Google Workspace/Gmail, Microsoft 365/Outlook, Zoho or any SMTP server, with an app password), letters get a **Send now** button and can **attach the patient's files** (e.g. the written report). TJS records sent or failed by itself. Without the server, *Open in my email program* still works. On a demo server, emails are captured in an outbox and never sent.

**Keeping track:** *Diagnostics → Letters to send* lists every completed assessment still waiting for its family report or thank-you; each assessment shows *sent ✓ / to send*; the patient's record lists every letter and email. Diagnosticians see *Letters to send* in the top bar. Family reports need consent for reports; the referrer letter uses initials and the case code. Add the referrer's name and email in the assessment form.

## Appointment reminders: where and how to track

**Automatic email reminders (clinic server):** turn on under *Privacy → Email*: every day at the chosen time (e.g. 18:00) TJS emails tomorrow's patients who agreed to reminders and gave an email address, unless they were already reminded by SMS or WhatsApp. Sent and failed ones appear in the history. Automatic SMS and WhatsApp follow once a provider is connected (DLT registration for SMS).

**Reports → Appointment reminders** (or *Reminders to send* in the top bar) shows tomorrow's sessions, each patient's channel (SMS or WhatsApp Business) and the message. Copy the list into your provider, send, then press **Mark all as sent**. **Sent in the last 30 days** below shows what was marked, when and by whom; each patient's record shows their reminders too.

## The workflow

```
Diagnostics                     Therapy department                       Student clinician
───────────                     ──────────────────                       ─────────────────
Register patient + consent  →   Referral arrives in "To allot"
Assessment (tests, findings,    Supervisor allots to a student           Pre-assessment
diagnosis, severity)            (needs consent for students) or          Lesson plan   (per session)
Complete & refer to therapy     a therapist takes it on                  Session report (per session)
                                Supervisor reviews submissions:          Conclusion report
                                approve or request changes  ←──────────  Submit for review
```

| Role | Sees |
|---|---|
| **Clinical supervisor** | All diagnostics and all therapy patients: allotment, review queue, leave & cover, reschedules, people, retention and erasure |
| **Diagnostician** | The waiting list and the patients they assessed |
| **Speech therapist** | Only their own patients, plus sessions they cover or were invited to observe |
| **Student clinician** | Only their allotted cases and coursework, plus sessions they cover or observe |

### Signing in

Everyone signs in with their **email and own password** (stored only as a salted PBKDF2 hash). A supervisor creates accounts under **Privacy → People & sign-in**. The app shows a temporary password once, and the person must choose their own at first sign-in. Supervisors can reset forgotten passwords. People are signed out after the idle time set in Privacy. **Every account needs a password**: there is no first sign-in without one. Demo accounts (demo workspace only) use `demo1234`.

### Inbox

Review comments ("Lesson plan returned with comments"), approvals, new allotments, referrals, leave requests, cover assignments, reschedules, missed sessions and invitations arrive in the **Inbox**. Unread messages **pop up when you sign in**, and the menu shows the unread count. You can also write to a colleague. Messages refer to patients by case code and initials.

### Sessions, attendance and rescheduling

Each patient has **sessions allotted** (set when the case is allotted). The patient file, cases table and session page show *attended of allotted*, *did not attend*, *cancelled*, *rescheduled* and *booked*. Mark attendance on the session page. **Reschedule** asks for the new time, **who asked for it** (patient/family, clinician, supervisor, other) and the reason. The supervisor is told each time, and **Cases → Reschedules** lists them all with totals by who asked for the change.

### Appointment reminders: SMS or WhatsApp Business

Under **Privacy → Appointment reminders**, a supervisor chooses **SMS only**, **WhatsApp Business only**, or **both, with each patient choosing** (and a default). Each patient's details hold their mobile number, chosen channel and **opt-in with a timestamp**. **Reports → Appointment reminders** lists the day's sessions with the channel and message for each, plus who won't get one and why. Messages contain only the clinic name, date, time and portal link, and the app warns if a template includes health words. The app can't send messages until there's a server version; for now, *Copy SMS list* and *Copy WhatsApp list* produce a phone,message list to paste into your provider.

### Where the data is stored

Two ways to run it:

- **On one device** (the single file, or any website): only in **this browser on this device** (local storage). Nothing is sent anywhere. Each browser and device keeps its own separate copy.
- **For the whole clinic, from one computer** (the clinic server): the records live on that computer's disk, for example the boss's computer or a small clinic PC. Everyone signs in from their own computer, at the clinic or at home over a VPN, and sees the same records, live. See [One clinic, many computers](#one-clinic-many-computers-the-clinic-server).

**Privacy → Where your data is stored** shows which mode you are in, each item, its size and whether it is encrypted.

### Team calendar

**Team calendar** shows colleagues' schedules side by side. Pick the people (for example Priya, Sam and two students), or use *Everyone*, *Only me* or a role. **Day** view has a column per person with sessions, meetings, lunch and leave; **Week** view has a row per person. **Free for everyone shown** lists the times when all of them are free; tap one to book a meeting with them. Meetings appear in every attendee's column and inbox.

Privacy is built in: you see details only for your own patients. Other sessions show as *Session* with the time and room, leave as *Away* (the reason only to the person and supervisors), and meetings you're not invited to as *Busy*. On the clinic server this filtering is done **on the server**, so the details never reach other people's browsers.

### Online sessions: Zoom, Google Meet, Microsoft Teams

A session or meeting can be held **online**. In the session or meeting form, choose **Zoom**, **Google Meet** or **Microsoft Teams** under *Online (video call)*. Use **Create a meeting in …** to open that app's new-meeting page, then paste its join link back. TJS keeps only `https` links on that app's own domains. It doesn't sign in to Zoom, Google or Microsoft, so no patient data goes to them through TJS. Online sessions show an *Online* badge and a **Join** button, and invitations to a meeting include the link. In reminder templates, `{meeting}` puts in the join link.

**Calendar sync:** each session and meeting has **Add to calendar (.ics)**, **Google Calendar** and **Outlook / Teams**. **Team calendar → Export my calendar** downloads all of your own sessions and meetings for the next 12 weeks as one `.ics` file, for Google Calendar, Outlook or Apple Calendar. Calendar entries carry only the case code, time, room, clinician and join link: never the patient's name or diagnosis. This is a one-way copy, so export again after changes.

### Invite to observe

From a session, **Invite to observe** (or co-treat or supervise) sends an invitation. When it is accepted, the session appears on that person's timetable and they can open the record for it.

### Leave & cover

A clinician enters their leave dates. The app lists the sessions that will need cover, highlights them on the timetable and sends them to the supervisor. On **Leave**, the supervisor picks cover for each session from the clinicians who are free (not on leave, no clash, students only with patient consent) or clicks **Auto-assign cover**. Supervisors can also switch on **automatic cover**, which assigns it as soon as leave is requested. Cover clinicians and the person on leave get a message.

The bar at the top shows your quick links with counts, e.g. *To allot · To review · Needs cover · Rescheduled* for a supervisor, *My cases · Covering · Invitations* for a therapist, or *Allotted cases · Changes requested* for a student.

Documents are **pre-filled** from what the app already knows. The pre-assessment uses the diagnostic assessment, the lesson plan uses the session's goals and materials, the session report uses the session log (SOAP), and the conclusion report uses baseline → final accuracy for each goal. They identify the patient only by case code and initials.

## GDPR safeguards

| Principle | What the app does |
|---|---|
| Security (Art. 32) | Passphrase encrypts all data at rest (AES-256-GCM, PBKDF2 key), required in the clinic workspace before patients; auto-lock after inactivity; lock button |
| Data minimisation | Need-to-know screens by role (on one device a screen filter, not a security barrier; on the clinic server, enforced by the server); case codes; coursework pseudonymised; "Hide names" for screens others can see |
| No third parties | No web fonts, CDNs, analytics or trackers: the page makes no network requests at all; `no-referrer` |
| Consent | Append-only, sealed consent ledger per purpose, with notice version and language; withdrawal with immediate effect; re-consent triggers. Allotment to students, family reports, reminders and coursework export check it |
| Accountability | Access log of opening, editing, sharing, allotting, reviewing, exporting and erasing records, visible only to supervisors |
| Right of access & portability | "Copy full record" exports everything held about a person as JSON |
| Right to erasure | Erasing a patient removes all linked records on the device **and destroys the patient's key** (crypto-shredding), so earlier backups can no longer be read for that patient. Each erasure issues a **deletion receipt** |
| Backups | The whole file is encrypted with a backup password, and each patient again with their own key; keys are never in the backup. The key file is the recovery copy of the keys. Erased patients are never restored, and a key file older than the latest erasure is refused |
| Deletion test | One click creates a fake patient, backs it up, erases it, and checks every place data lives on the device |
| Storage limitation | Retention period after therapy ends; records past it are listed, or **erased automatically** by a daily rule |

**Limits, stated plainly:** on its own, this is a single-device app: sign-in protects records on a shared clinic computer, but everyone's data is on that one device. For staff and students on their own devices, run the **clinic server**: individual accounts checked by the server, role-based access enforced on the server, encryption at rest, and encrypted transport through a VPN or HTTPS. It is a single-clinic server, not yet independently security-reviewed. Your organisation, as data controller, still needs a DPIA, a privacy notice, a documented lawful basis (usually Art. 6(1)(e)/(b) with Art. 9(2)(h)), and processes for access requests and breaches. See [docs/SECURITY-PLAN.md](docs/SECURITY-PLAN.md) for the server design, risks and launch plan.

## One clinic, many computers: the clinic server

```
 Boss's / clinic computer                         Everyone else (clinic, home, university)
 ┌───────────────────────────────┐   VPN         ┌──────────────────────────┐
 │ node server/server.js         │ ◄──────────►  │ Browser → sign in        │
 │ clinic-data/  (encrypted)     │  (Tailscale / │ sees only their role's   │
 │  • records  • patient keys    │   WireGuard)  │ records, live updates    │
 │  • access.log                 │               │ keeps nothing on sign-out│
 └───────────────────────────────┘               └──────────────────────────┘
```

- **One copy** of the records, on one computer's disk. No copies on laptops.
- **Record-level sync:** each change (a goal, a session, a message) is sent on its own, so people working at the same time don't overwrite each other. Colleagues' changes appear **live**; the pill at the top shows *Live*, *Saving…* or *Offline*.
- **Checked by the server:** each person receives only what their role may see, and the server refuses changes they may not make. Passwords are hashed on the server and never sent to browsers.
- **Encrypted at rest** with `THERAPY_DATA_PASSPHRASE`; per-patient keys in a separate file; an access log of sign-ins, records opened and changes.
- **No dependencies**: Node.js 18+ only.

```
THERAPY_DATA_PASSPHRASE="a long passphrase" node server/server.js --init-admin "Dr. Priya Nair" priya@clinic.in
THERAPY_DATA_PASSPHRASE="a long passphrase" node server/server.js --host 127.0.0.1
tailscale serve --bg 8080        # gives everyone https://clinic-pc.<tailnet>.ts.net
```

Try it with demo data: `npm run server:demo`, then open http://localhost:8080.

**How others reach it:** your VPN idea is the right transport. We compared nine options (LAN only, port forwarding, classic WireGuard/OpenVPN, mesh VPNs, tunnels, cloud hosting, shared files, peer-to-peer, hosted databases) and recommend **a dedicated always-on clinic computer + a mesh VPN (Tailscale, or the fully open-source NetBird/Headscale)** now, moving the same server to an Indian cloud region later. Details and reasons: [docs/SYNC-OPTIONS.md](docs/SYNC-OPTIONS.md). Setup, start-on-boot, Tailscale and backups: [docs/SERVER-SETUP.md](docs/SERVER-SETUP.md).

## Licence

Copyright (C) 2026 Meenakshi Ramesh. All rights reserved. **TJS was created by Meenakshi Ramesh.**

**TJS is proprietary software** under the **TJS Proprietary Licence** ([LICENSE](LICENSE)). It is not open source. Without a paid licence, anyone may only read the source and try the demo, with fake data, for up to 30 days. Using it with real patients or in a clinic, changing it, copying it, hosting it for others, reselling it, building a competing product from it, or using it to train AI all need a licence signed by Meenakshi Ramesh. Contributions are assigned to her, so she keeps full ownership and can sell it.

Versions published before 2 December 2026 were under the GNU AGPL; that licence stays with those earlier copies only. Third-party components and their licences are listed in [NOTICE](NOTICE).

**The author's name must stay on it.** Every copy must keep the copyright notices and show the credit "Created by Meenakshi Ramesh" on screen, as TJS does in its footer and on the Privacy page. The names TJS and TJS Pay are not licensed to anyone else. The licence covers the software, not your clinic's records. What this means for clinics, contributors and anyone who hosts or sells it, plus the data protection law for this setup (DPDP Act 2023 and Rules 2025, IT Act, CERT-In, GDPR), is in [docs/LEGAL.md](docs/LEGAL.md).

## Daily work

| Area | What you get |
|---|---|
| **Schedule** | A **timetable** of the day with a lunch band splitting morning and afternoon. Each block shows the time, patient, **case type** (e.g. *Child · CLP*, *Adult · Stroke – aphasia*, colour-coded by area) and the clinician. Tap an empty slot to book. **List** view groups sessions by morning and afternoon, with materials. |
| **Session** | Goals & materials, plus the lesson plan and session report status for student cases → **Log session** (trials, correct, accuracy, cueing, progress, notes, home practice) → **Progress** → **Report** for the family (checks consent). |
| **Materials** | Common materials across sessions, the full pick list, per session, and the library. |
| **Home** | "Good morning, Priya", what to do today, a short calendar, and the **time in / time out** card. Click your name (top right) for your email, when you signed in and your previous sign-in. Corrections need a reason; heads see their team's hours under **Attendance**. |
| **The patient page** | A summary every department sees (when they first came, how, the main concern, the diagnosis, alerts, the journey), then a **pocket** per department with its assessments done and treatment plan. **Pre-visit history** and the **Diary** have their own tabs. |
| **Audiology** | First visit, tests (PTA, tympanometry, OAE, ABR, ASSR, aided testing…), and the **hearing aid journey**: recommendation → trial → order → fitting → real-ear measurements → handover (who collected it, ID seen, serials, items, signature) → follow-ups and repairs. |
| **Online requests** | Requests from Instagram, WhatsApp, the website, LinkedIn, phone or walk-in, with urgent warnings. The family answers the **pre-visit history** (typed or as voice notes, also on a clinic tablet) so the first visit starts filled in. |
| **Symptom diary** | Giddiness, tinnitus, hearing aid use, stammering, new words, behaviour (ABC), seizures, pain and sleep, entered as they happen, with a chart and "new since the last visit". |
| **Goals / Patients / Reports** | SMART goals, patient files (goals, progress, session journal, details & consent), daily report status. |

## Running it

No install or build step. Either:

- open **`tjs.html`** (everything in one file; easy to email, put on a USB stick or desktop), or
- open `index.html` directly in a browser, or
- serve the folder: `npm start` opens http://localhost:8080 in your browser (needs only Node.js 18+, nothing is downloaded; if 8080 is busy it uses 8081, 8082…), or any static host (GitHub Pages works).

The old file name `therapy-planner.html` still works: it forwards to `tjs.html`.

The first screen offers the **demo** (ten departments with their staff, patients at each stage, referrals between departments, coursework waiting for review; password `demo1234`). The sign-in screen groups the accounts by department: the director (`priya@clinic.example`), the front desk (`rina@clinic.example`), and a supervisor, clinician and student for each therapy department (a head and a doctor for paediatrics, neurology and ENT) or **your clinic** (empty; you create the first supervisor and a passphrase). See [Demo and clinic](#demo-and-clinic-two-separate-workspaces).

## Published on Cloudflare

The repository is connected to the Cloudflare Worker **speech-therapy**. Every push to `main` publishes the app (Workers Builds runs `npx wrangler deploy`; settings in `wrangler.jsonc`, no build step).

- Only the app is published: `index.html`, `tjs.html`, `css/`, `js/`, `icons/`, the manifest, the offline worker and the licence. `.assetsignore` keeps the server code, database schema, tests and documents off the site.
- `_headers` adds the security headers (HTTPS only, content security policy, no framing, no referrer).
- Patient data still stays in each visitor's browser: the published site has no server for it (only the clinic check-ins above). It is the single-device version, so use the **demo** there, or a clinic workspace on your own device.

## Which clinics use TJS (owner page)

Each clinic (never the demo) sends a small check-in to the published site about twice a day: its **name**, **how many accounts** it has, **how many people used it in the last 7 days**, and the app version. Nothing about patients or staff is sent: no names, emails or records. The setup screen and the Privacy page say so.

The owner page at **`/owner`** lists every clinic: users, active this week, when it was last used, whether it is still using TJS, and when it signed up. It asks for the **owner key**, stored as the `OWNER_KEY` secret on the `speech-therapy` Worker (Cloudflare → Workers → speech-therapy → Settings → Variables and secrets). Change it there at any time. The check-ins are kept in the D1 database `tjs-clinics` (one row per clinic).

## Install it as an app

TJS is an installable web app (PWA). Once it is served from a website address (for example GitHub Pages, Netlify or the clinic's own server):

- **Android (Chrome):** open the address → menu ⋮ → **Install app** (or *Add to Home screen*).
- **iPhone / iPad (Safari):** Share → **Add to Home Screen**.
- **Windows / Mac (Chrome or Edge):** the **Install** icon in the address bar.

It then opens in its own window with its own icon, and **works offline**. The offline worker caches only the app's own files. Patient data stays in the device's local storage, exactly as before. The single `tjs.html` file still works by double-clicking, but it can't be installed (browsers only install apps served from a web address).

To try it locally: `npm start` (it opens the browser for you).

**Store apps** (Google Play and the App Store) wrap this same app once it is hosted for the whole clinic: see [docs/HOSTING-PLAN.md](docs/HOSTING-PLAN.md), phase 2.

## Where the data lives

- **Single file / static website:** only in the browser on this device (`localStorage`, encrypted if you set a passphrase). It does not sync between devices, and clearing browser data deletes it. If the passphrase is lost, the data cannot be recovered.
- **Clinic server:** in the server's `clinic-data/` folder (encrypted with `THERAPY_DATA_PASSPHRASE`). Browsers hold records in memory only while signed in. Back up from **Privacy → Backups & keys**, not by copying the folder.

## Documents

| | |
|---|---|
| [docs/HOSTING-PLAN.md](docs/HOSTING-PLAN.md) | **Hosting plan**: web and mobile apps, the clinic server on a cloud server in India, then the app stores, costs and decisions |
| [docs/SERVER-SETUP.md](docs/SERVER-SETUP.md) | Running the clinic server on one computer, with Tailscale |
| [docs/SYNC-OPTIONS.md](docs/SYNC-OPTIONS.md) | Nine ways to connect the computers, and the choice |
| [docs/BACKEND-PLAN.md](docs/BACKEND-PLAN.md) | Hosted version: Supabase (Mumbai) + Cloudflare Pages, the conditions, and the status of each task |
| [docs/LEGAL.md](docs/LEGAL.md) | Licence and data protection law in detail |
| [docs/legal/](docs/legal/README.md) | Drafts: privacy notice, consent forms, terms, DPA, sub-processors, data map, risk assessment, retention, breach plan, GDPR position, questions for the lawyer, pentest scope |
| [docs/SECURITY-PLAN.md](docs/SECURITY-PLAN.md) | Security design and launch plan |

## Development

```
js/logic.js   pure helpers (accuracy, trends, materials-for-the-day, report text, free slots), departments and
              referral pathways, evaluation templates and audiogram maths, device rules, unit tested
js/consent.js consent purposes, versioned notices (5 languages), sealed ledger, re-consent triggers, unit tested
js/sync.js    record-level changes, who sees what, who may change what (shared by browser and server), unit tested
js/store.js   localStorage persistence, clinic-server sync, demo data
server/       clinic server (Node.js, no dependencies), tested end to end
bridge/       TJS Device Bridge for the fitting PC (Node.js, no dependencies), tested end to end
supabase/     hosted backend schema with row-level security (0003: shared care record)  →  npm run test:db (needs PostgreSQL)
js/app.js     hash router, views, forms
css/styles.css
tests/        node --test unit and server tests  →  npm test
```

After changing any source file, rebuild the single-file version with `npm run build`.
