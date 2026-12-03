# Plan: sign-in screen, home page, time in / time out, the holistic patient page, audiology in depth, online registration and a symptom diary

Status: **built (version 2026.12.03), except the parts that need hosting.** Built: the sign-in picture, the name panel with sign-in times, Home (greeting, things to do today, short calendar, time card), time in / time out with reasons for corrections and a team view, the patient summary and department pockets, Special education as a department, audiology in depth (first visit, tests, the hearing aid journey from recommendation to handover with signature, follow-ups and repairs), online requests from any source with red-flag warnings, the pre-visit history (typed or recorded, filled in at home by staff or on a clinic tablet) that prefills the first-visit form, and the symptom diary with a chart.

Still to come, because each needs a server or an outside service: a public link families can open themselves (Instagram, WhatsApp, the website, LinkedIn) and a family login for the diary, automatic transcription of voice notes (they are recorded and kept; staff can type what was said), and the audiology bridge that reads audiograms, tympanometry and real-ear results from the equipment.

The aim of TJS is one record per patient that every department adds to, not separate notes kept in separate places. Everything below serves that aim.

---

## 1. Sign-in screen

**What it looks like:** a faded picture of the clinic fills the whole screen behind the sign-in card.

- **Default picture:** a drawn floor plan of a clinic (reception, therapy rooms, audiology booth, corridors) in the brand colour, at about 8–10% strength and slightly blurred, so the sign-in card stays easy to read. It is drawn in code (SVG), so it loads instantly, works offline and looks sharp on any screen.
- **Your own clinic:** the director can upload a photo or floor plan of the real building under **Settings → Look**. TJS fades and blurs it the same way. A warning reminds them not to use photos that show patients or screens.
- On phones the picture is cropped to the centre and the card fills the width.
- The demo keeps its "Demo – fake data only" banner on top.

## 2. The bar at the top: your name, top right

Top right shows the person's **name** (and a small status dot, see section 4). Clicking it opens a small panel:

| Line | Example |
|---|---|
| Name and job title | Priya Raman · Speech therapist |
| Department | Speech therapy |
| Email | the address they sign in with |
| Signed in at | Today, 9:04 am (on this device) |
| Last sign-in before this | Yesterday, 8:57 am |
| Time in today | In since 9:02 am, or *Not timed in* |
| Buttons | Time in / Time out · Change password · Lock screen · Sign out |

"Last sign-in before this" lets people notice if someone else used their account.

## 3. Home page (first item on the left)

The left menu starts with **Home** for everyone (today it is called *My day* or *Overview*, depending on the role).

```
┌───────────────────────────────────────────────┬──────────────────────────┐
│ Good morning, Priya                            │  TIME IN / TIME OUT      │
│ Thursday, 3 December 2026                      │  ● In since 9:02 am      │
│                                                │  [ Time out ]            │
│ THINGS TO DO TODAY                             ├──────────────────────────┤
│ ☐ 4 sessions (next: 10:00, SLT-26-010 N.K.)     │  DECEMBER 2026           │
│ ☐ 2 session reports to write                   │  Mo Tu We Th Fr Sa Su    │
│ ☐ 1 referral to answer (from Paediatrics)       │      1  2 [3] 4  5  6    │
│ ☐ 1 letter to send to a family                 │   7• 8  9• 10 11 12 13   │
│ ☐ Lesson plan returned with comments           │  ...  • = sessions       │
│                                                ├──────────────────────────┤
│ TODAY'S SESSIONS                               │  Leave / cover this week │
│ 10:00  SLT-26-010 N.K.  Room 2                 │                          │
│ 11:30  AUD-26-047 R.S.  Booth                  │                          │
└───────────────────────────────────────────────┴──────────────────────────┘
```

- **Greeting** by time of day: *Good morning* until 12:00, *Good afternoon* until 17:00, then *Good evening*, followed by the first name.
- **Things to do today** is built from what TJS already tracks (sessions, reports due, referrals, letters, reviews, reschedules, devices due). Each line opens the right page. The list changes with the role: a department head sees *To allot* and *To review*, the front desk sees *Check-ins* and *Payments due*, and the director sees what needs attention across departments.
- **Short calendar:** this month, with a dot on days that have sessions or meetings, leave shaded. Click a day to open that day's timetable.
- Supervisors and the director still get their department table and *Needs attention* list below.

## 4. Time in / time out: where it goes (recommendation)

**Recommendation: on the Home page, in a card at the top of the right-hand column, with a status dot next to your name (top right) that is visible on every page.**

Why there:
- Home is the first page after signing in, so arriving and timing in happen together.
- The dot by your name reminds you on every page if you forgot (grey = not timed in, green = in, amber = on a break).
- Clicking your name gives the same button, so you can time out from any page without going back to Home.

**Signing in is not the same as timing in**, so TJS should not do it automatically: people sign in from home, on two devices, or again after the screen locks. Instead:

1. The first sign-in of the day asks once: *"Time in now? 9:02 am"* → **Time in** / **Not now**.
2. **Time out** is a button. Signing out asks *"Also time out?"*.
3. Optional **Break** button (lunch), off by default.
4. **Forgot to time out:** at midnight the day is marked *No time out*. The person adds the time with a reason, and their supervisor sees the correction. Times are never changed silently: every change is kept with who and why, like the consent record.
5. **Only at the clinic (optional, clinic server):** the director can allow time in only from the clinic's network, so nobody times in from home by mistake.

**Where the times show up:**
- The person's **daily register** (already in TJS) gets *Time in / Time out / Hours* filled in.
- The **Department** page gets an *Attendance* tab for the head: who is in now, late, absent or on leave, and missing time-outs.
- The director's **Reports** get monthly hours by person and department.
- Timing in on a day of approved leave is flagged to the supervisor.

## 5. The patient page: one summary for everyone, then a pocket per department

Every department works the same way: **the patient arrives → assessment → treatment plan → sessions and reviews → discharge or referral on.** The patient page is built around that.

### 5a. The summary at the top (seen by every department caring for the patient)

The summary carries what every department needs, and nothing department-specific:

| Field | Example |
|---|---|
| Name | Noah K. |
| Age | 4 years |
| Chief complaint | "Not talking in sentences, doesn't respond to name" |
| General case history | since when, getting better or worse, seen before, treatment so far, medicines, allergies, family history, languages at home; for a child also pregnancy, birth, NICU, newborn screen, milestones and school |

Below that: where they first came and how, diagnoses so far, alerts, findings from each department, the diary and the journey.

The general case history comes from the family's pre-visit answers to the general questions. Until those exist, it shows the background already written in a department's first-visit form (birth, development, medical history, family history). **Each department's own case-history questions are not in the summary: they sit in that department's pocket** (Audiology: hearing and giddiness; Speech therapy: speech, language and swallowing; Behaviour therapy: behaviour; Physiotherapy: movement; Special education: learning and school; ENT, Neurology and the other doctors by specialty).

The **journey** is a short timeline: who saw the patient first and who referred them where, and why.

### 5b. Department "pockets"

Under the summary is a row of chips, one per department the patient has seen:

`[ Paediatrics ✓ ]  [ PT · in care ]  [ BT · referred ]  [ Special education ]  [ AVT ]  [ Audiology · in care ]  [ Speech therapy · in care ]`

Click a chip to open that department's pocket. Every pocket has the same layout:

1. **Arrival in this department:** date, referred by (which department or person, and why), and the concern as told to this department
1. **Case history for this department:** its own questions (see above)
2. **Assessments done:** list with date, test name, who did it and the main finding. Click one to open the full form.
3. **Treatment plan:** goals, how often, how long
4. **Progress:** sessions attended of allotted (in Audiology, **visits**: patients come for visits, not sessions), latest review
5. **Status:** referred / waiting / in care / discharged, and the clinician

Your own department's pocket opens first and is editable. The others are read only (as today). This replaces the current *All departments* tab with something faster to scan.

**New department needed: Special education.** It is not in TJS yet. It needs its own forms: an educational assessment, an IEP or learning plan, a school liaison note, and classroom observation.

---

## 6. Audiology pocket in depth

### 6a. First visit (the top of the pocket)

- Name, age, case code
- **Referred by:** department, outside doctor, school, self or walk-in
- **First date in Audiology**
- **Chief complaint** (in the family's words)
- Audiology's own case history: which ear, onset, how long, tinnitus, vertigo, ear pain or discharge, noise exposure, earlier tests or hearing aids. It shows the family's pre-visit answers until the audiologist records the first visit, then what the audiologist recorded. (Birth, family and medical history are general, so they sit in the summary.)

### 6b. Tests

We'll use one list called **Tests** instead of "subjective" and "objective" headings. Each test can carry a small *behavioural* or *physiological* tag for anyone who wants it. Each entry has the date, tester, equipment, ear, results, reliability and conclusion, and you can repeat a test over time to compare.

| Test | In TJS today? |
|---|---|
| Pure-tone audiometry (PTA), with audiogram | Yes |
| Tympanometry and acoustic reflexes | Yes |
| OAEs (DPOAE / TEOAE) | Yes |
| ABR (click, tone-burst, threshold estimation) | Yes |
| Speech audiometry (SRT, SDS) | Yes |
| ASSR | To add |
| Behavioural tests for young children (BOA, VRA, play audiometry) | To add |
| Aided testing (aided thresholds or speech in the sound field) | To add |

### 6c. The hearing aid journey: a stage tracker

A strip across the pocket shows where the patient is. Each stage has its own short form and keeps its date and who did it.

```
Recommended → Trial → Ordered → Fitted → Real-ear check → Handed over → Follow-ups
     ✓          ✓        ✓        ●            ○               ○              ○
```

1. **Recommendation:** degree and type of loss, which ear or both, type of aid suggested, and what the family was told and agreed
2. **Hearing aid trial:**
   - aids tried (maker, model, style, ear) and how long
   - aided results and the patient's or family's feedback
   - decision: go ahead / try another / not now, and why
3. **Order:**
   - final model, side, colour, receiver or tube size
   - earmould impressions taken (date, who) and order date
   - supplier, expected date, quote and payment (through TJS Pay)
4. **Fitting:** date, fitting software, prescription target (NAL-NL2, DSL v5), programs, and the serial numbers, which create the device in **Devices**
5. **Real-ear measurements (REM):**
   - which measurements: REUR / REAR / REIG, or RECD for children
   - how close it came to target at each frequency (the fit is shown as a curve against the target)
   - equipment used and who did it
6. **Handover (dispensing):**
   - date and time handed over
   - **who collected it:** the patient, a parent or guardian, or someone else (name, relationship, ID seen), and their signature on screen
   - serial numbers checked against the order
   - what went home: case, charger or batteries, cleaning kit, wax guards, domes, warranty card
   - warranty start date
   - counselling checklist: putting in and taking out, cleaning, battery or charging, wearing schedule, phone and TV use, what to do if it whistles or stops, when to come back
   - payment status
7. **Follow-ups:** about 2 weeks, 3 months, then every 6 months. Each records wear time from datalogging, adjustments and new aided tests. TJS already flags devices with no review in six months.
8. **Afterwards:** repairs (sent when, came back when), new earmoulds, loaners, and the date a replacement is due

Cochlear and brainstem implants get the same kind of tracker: candidacy → counselling → surgery (by ENT) → switch-on → mapping sessions (already in TJS) → follow-ups.

---

## 7. The audiology bridge (connecting to the fitting and testing software)

**Today:** the TJS Device Bridge runs on the fitting PC. It reads session files that Noah or the fitting software exports to a folder and offers them to TJS to check and import (see [DEVICE-BRIDGE.md](DEVICE-BRIDGE.md)). A live link to Noah needs a HIMSA licence and SDK, which only HIMSA members can get.

**What's weak, and the plan to fix it:**

| Problem | Fix |
|---|---|
| Needs Node.js installed on the fitting PC | Ship it as a **one-click Windows installer** that starts with Windows and sits in the tray, with no command line |
| The export format varies by maker and software version | Take **one real export file** from each machine the clinic uses (Noah, Phonak Target, Oticon Genie and others) and tune the reader to it. Without real files we are guessing. |
| Only fittings come across | Also read the **audiogram** that Noah stores from the audiometer (so PTA isn't typed twice), **tympanometry**, and **REM curves** from the REM system (Affinity, Aurical, Verifit). These fill sections 6b and 6c automatically, still with the audiologist's check. |
| No live Noah link | Long term: apply for **HIMSA membership** to get the Noah SDK. Until then, the export folder works. |
| Machines that can't export (some ABR/OAE units) | Save their PDF printout to the patient's **Files** (drag and drop, or *Share → TJS* from a phone) and enter the key numbers in the test form |

---

## 8. Before the first visit: online registration and a symptom diary

### 8a. One form, whichever way they find us

People find the clinic through Instagram, WhatsApp, the website, LinkedIn, Google, or a doctor or school. They all go to **the same secure online form**, not a direct message. DMs on Instagram, WhatsApp and LinkedIn are not a safe place for health details, and they end up spread across staff phones.

- Each channel gets its own link: Instagram bio, WhatsApp Business auto-reply, website button, LinkedIn post, a QR code on posters and visiting cards. The link carries its source (for example `…/register?from=instagram`), so TJS records **where they came from** automatically. The form also asks *"How did you hear about us?"* in case they typed the address in themselves.
- **What the form asks:**
  - who is filling it in (the patient, a parent, a carer) and their contact details
  - the patient's name, age and language
  - the **main concern in their own words**
  - **symptoms**, picked from a short list for each area (hearing, speech, movement, behaviour, development, giddiness and so on) plus free text
  - **for how long** (days, weeks, months, years, or since birth) and whether it is getting better, worse or staying the same
  - anything that makes it better or worse
  - doctors or clinics already seen, with reports, photos or videos attached
  - which department they think they need (optional, "not sure" is fine) and times that suit them
  - consent to the clinic keeping these details before the first visit
- **Where it lands:** a new **Online requests** list on the front desk's *Today* page, showing the source, the concern and how long ago it came in. The front desk calls back, registers the patient with what the form already holds (nothing typed twice), records consent and sends them to a department. Their answers become the first entry in the patient's record ("Before first visit"), so the first clinician reads them before meeting the patient.
- The director's **Reports** gain *New patients by source* (for example Instagram 12, WhatsApp 30, doctors 18, website 9 this month), so you can see which channels bring people in.

### 8a-2. The history is taken before the visit, so the first session starts with the detail

**The main purpose:** clinicians and doctors should not spend the first visit on introductory history. The family answers those questions at home, and the clinician walks in already knowing the basics, ready to ask the specific questions.

**A pre-visit history questionnaire,** after the short registration form:

- **It follows their answers.** Everyone gets the core questions: main concern, since when, getting better or worse, earlier treatment, medicines, family history. Then only the parts that apply:
  - a **child:** pregnancy and birth (term, NICU, jaundice), milestones (sitting, walking, first words), school
  - **hearing:** which ear, sudden or gradual, ringing, ear discharge, noise exposure, earlier hearing aids
  - **giddiness:** spinning or light-headed, how long each spell lasts, what brings it on, nausea, hearing changes during a spell
  - **speech and language:** languages at home, what the child understands and says, stammering
  - **behaviour, movement, feeding and sleep:** the questions each department asks today

  Each department writes its own question set: the same questions it asks at a first visit now.
- **Short and forgiving:** about 10 minutes, saved as they go, so they can stop and finish later. Every question can be skipped ("don't know" is a fine answer). It's available in English, Tamil, Hindi, Malayalam and Kannada. Families who can't do it at home can fill it in on a tablet in the waiting room, or the front desk can go through it with them on the phone.

**Speak instead of type:** every question has a **🎤 Record** button, and there is also a **"Just tell us in your own words"** option: one recording for families who would rather talk than tap through questions.

- **The recording is always kept.** The clinician can play it, because tone, hesitation and a child's voice in the background are worth hearing.
- It is **transcribed**, and the transcript fills in the answers. Everything filled this way is marked *From voice note: check*, with a play button next to it. Nothing is treated as confirmed until a clinician has looked at it.
- **Mixed languages** are normal ("He's not talking properly, *bilkul bolta nahi*"). The transcription service must handle Indian languages and code-mixing, not just English.

**How to transcribe (to decide):**

| Option | Privacy | Indian languages | Cost |
|---|---|---|---|
| Built-in browser speech recognition | Poor: audio goes to Google or Apple with no agreement with the clinic | Fair | Free |
| Open-source model run on the clinic's own server (e.g. Whisper, or AI4Bharat's Indian-language models) | Best: audio never leaves the clinic's server | Good (AI4Bharat is built for Indian languages) | Server with enough power; no per-minute fee |
| A cloud speech service with a data processing agreement and Indian data storage (Google, Microsoft, AWS, or an Indian provider) | Good, if the agreement is signed and storage is in India | Good | Pay per minute |

**Recommendation:** start with a cloud service that stores data in India and signs a data processing agreement, because it is quickest to get working. Keep the design so it can move to a self-hosted model later. Never use the built-in browser recognition for patient health information. Voice is health data under DPDP and GDPR, so the consent form must say recordings are transcribed, and by whom.

**Optional, later: a short summary.** An AI step could turn a long voice note into a few lines ("4-year-old boy, no sentences, responds to loud sounds only, NICU 5 days, no earlier hearing test") and a list of **questions still to ask**. It would be shown as a draft for the clinician to check, never written into the record by itself.

**What the clinician sees before the first visit:** a **Pre-visit history** card on the patient page.
- The answers, grouped as in a case history, each marked with where it came from (form, voice note or front desk).
- **Gaps** highlighted (for example "birth history not answered").
- **Suggested questions to ask** (for example "spells last minutes or hours?", "any hearing change during spells?").
- Their own first-visit assessment form opens **already filled** with these answers. They confirm or correct them, and spend the time on the detail.

### 8b. Symptom diary: the patient adds things as they happen

After registering, the patient or family gets their own login: a link plus a one-time code to their phone, the patient portal already planned in [BACKEND-PLAN.md](BACKEND-PLAN.md). It has a **My diary** tab where they add an entry whenever something happens:

> **24 Nov:** felt giddy this morning when I got out of bed, the room spun for about a minute.
> **26 Nov:** ringing in the left ear all evening, 6/10.
> **3 Dec:** better today, no giddiness.

- **Each entry:** date and time (today by default, can be backdated), what they noticed (free text or picked from their symptom list), how bad (0–10), how long it lasted, what they were doing, and an optional photo, video or voice note (voice notes help families who prefer not to type).
- **Diary types by department,** so the questions fit:

  | Department | Diary type |
  |---|---|
  | Audiology / ENT | Giddiness and vertigo, tinnitus, hearing aid wear and problems |
  | Speech therapy | Stammering moments, new words the child said |
  | Behaviour therapy | What happened before, the behaviour and what happened after (ABC) |
  | Neurology | Seizures (what, how long, what happened after) |
  | Physiotherapy | Pain, falls, exercises done |
  | Paediatrics | Sleep, feeding, illness |

  The clinician can switch on a diary type for a patient ("please note every dizzy spell until your next visit").
- **What clinicians see:** a **Diary** section in the patient summary, seen by every department caring for the patient, since a giddy spell matters to Audiology, ENT and Neurology alike. It shows the entries as a timeline, a simple chart of how often and how bad, and **"New since the last visit"** highlighted on the morning of the session.
- **Safety:**
  - Before the first entry, the patient is told plainly that the diary is **not watched live**.
  - Some entries show an "urgent" message straight away, with the clinic's phone number and emergency advice, and are flagged to the front desk. Examples: sudden hearing loss (urgent within days), fainting, a seizure lasting more than 5 minutes, chest pain, or thoughts of self-harm. The list of these warning signs needs sign-off from your doctors.
- **Privacy:** diary entries are health data, so the same consent, encryption, audit and erasure rules apply as for the rest of the record. A parent's login sees only their own child. An adult patient can choose which family members also have access.

**Needs the online (hosted) version.** A form open to the public and patient logins can't work from a single browser or a clinic PC that isn't on the internet. Until then, the front desk can type in what people send, using the same fields.

---

## 9. Suggested order to build

1. **Look and Home:** sign-in background, name panel top right, greeting, *Things to do today*, short calendar. Small and visible.
2. **Time in / time out:** Home card, dot by name, register and attendance tab.
3. **Patient summary and department pockets** (and add the Special education department).
4. **Audiology pocket:** first visit, the new tests, and the hearing aid stage tracker with handover.
5. **Bridge:** Windows installer, then audiogram, tympanometry and REM import (needs real export files from the clinic).
6. **Online registration and symptom diary:** needs the hosted version. The fields, the *Online requests* list and the clinician's diary view can be built first, with the front desk entering what people send.

## Open questions

1. When you said "ear more measurements", did you mean **real-ear measurements (REM)**? This plan assumes so.
2. Should time in work only from the clinic's network, or from anywhere (home visits, online sessions)?
3. Is **Special education** a department in the clinic, with its own head and staff?
4. Which fitting software, audiometer, REM system and ABR/OAE equipment does the clinic use? This decides what the bridge reads first.
5. For the sign-in background: the drawn floor plan, or a photo of your building?
6. Should the diary stay open after discharge, or close when the patient leaves every department?
7. Who looks at diary entries between visits: the clinician, the front desk, or nobody until the next session?
8. Could each department write down the questions it asks at a first visit today? Those become its pre-visit question set.
9. For transcription: a cloud service with Indian data storage first, or straight to a model on your own server?
