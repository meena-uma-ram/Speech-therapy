# Plan: sign-in screen, home page, time in / time out, the holistic patient page, and audiology in depth

Status: **plan, not built yet.** Each part says what exists today and what changes.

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

| Field | Example |
|---|---|
| Name, age, sex, case code | Noah K., 4 y 2 m, PAE-26-012 |
| First came to the clinic | 12 Jan 2026, **Paediatrics** |
| How they came | Referred by Dr Mehta (outside) / walk-in / self |
| Main concern on first visit | "Not talking in sentences, doesn't respond to name" |
| Diagnoses so far | Global developmental delay (Paediatrics); mild–moderate bilateral hearing loss (Audiology) |
| Allergies and alerts | needs an interpreter, seizures, etc. |
| Journey | Paediatrics 12 Jan → Audiology 20 Jan → Speech therapy 2 Feb → BT 15 Feb |

The **journey** is a short timeline: who saw the patient first and who referred them where, and why.

### 5b. Department "pockets"

Under the summary is a row of chips, one per department the patient has seen:

`[ Paediatrics ✓ ]  [ PT · in care ]  [ BT · referred ]  [ Special education ]  [ AVT ]  [ Audiology · in care ]  [ Speech therapy · in care ]`

Click a chip to open that department's pocket. Every pocket has the same layout:

1. **Arrival in this department:** date, referred by (which department or person, and why), and the concern as told to this department
2. **Assessments done:** list with date, test name, who did it and the main finding. Click one to open the full form.
3. **Treatment plan:** goals, how often, how long
4. **Progress:** sessions attended of allotted, latest review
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
- Case history: which ear, onset, tinnitus, vertigo, ear discharge, noise exposure, family history, birth history (NICU, jaundice) for children, earlier hearing aids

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

## 8. Suggested order to build

1. **Look and Home:** sign-in background, name panel top right, greeting, *Things to do today*, short calendar. Small and visible.
2. **Time in / time out:** Home card, dot by name, register and attendance tab.
3. **Patient summary and department pockets** (and add the Special education department).
4. **Audiology pocket:** first visit, the new tests, and the hearing aid stage tracker with handover.
5. **Bridge:** Windows installer, then audiogram, tympanometry and REM import (needs real export files from the clinic).

## Open questions

1. When you said "ear more measurements", did you mean **real-ear measurements (REM)**? This plan assumes so.
2. Should time in work only from the clinic's network, or from anywhere (home visits, online sessions)?
3. Is **Special education** a department in the clinic, with its own head and staff?
4. Which fitting software, audiometer, REM system and ABR/OAE equipment does the clinic use? This decides what the bridge reads first.
5. For the sign-in background: the drawn floor plan, or a photo of your building?
