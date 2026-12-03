# Plan: branches, HR, and a menu each person can shape

Status: **built (version 2026.12.04)**, except the items marked *Later*.

Three requests:

1. Some clinics and hospitals have several branches. Patients may have therapy at one branch and audiology at another, and staff refer between branches.
2. Bring HR into TJS.
3. Make the tabs customisable, because not everyone wants everything.

---

## 1. Branches

### Brainstorm: how multi-branch clinics really work

| Situation | What TJS needs |
|---|---|
| Speech therapy at Anna Nagar, audiology only at Velachery | A department can run at **some branches, not all** |
| Kavya does AVT at Anna Nagar and audiology at Velachery | **Each department episode has its own branch**, so one patient can attend two places |
| The OT at Anna Nagar refers to physio, which runs at both | The referral asks **which branch**, offering only the branches that run physio, and suggests the patient's usual one |
| An ENT consultant comes to Velachery on Tuesdays | Staff have a **home branch, plus other branches they work at** |
| Front desk at Velachery doesn't want Anna Nagar's arrivals | A **branch switcher** in the top bar (*All branches* or one) that filters the day's work |
| The director compares branches | A **Branches** section in Reports: patients in care, sessions, attendance, income and referrals between branches |
| One patient, one record | Case codes stay **unique across the whole organisation**; the record moves with the patient, never copied |
| Single-site clinics | With one branch or none, **nothing about branches appears** anywhere |

### What's built

- **Branches** (Director → People → Branches): name, short code, address, phone. Can be made inactive.
- **Departments run at branches**: each department ticks the branches it runs at. None ticked means every branch.
- **Staff**: a home branch and other branches they work at (the *Department* button by a person's name is now *Department & branch*).
- **Patients**: a usual branch, chosen at registration. Each department episode records where that department sees them.
- **Referrals**: choose department, then branch. A referral to another branch is marked *Another branch* in the head's list, and the message says so.
- **Booking**: a session's branch comes from the patient's episode in that department. It can be changed.
- **Top bar**: a *Branch* switcher (remembered on each device). Front desk staff start on their own branch, everyone else on *All branches*. It filters Today, Appointments, the Department page lists and Patients.
- **Patient page**: the department chips show where (`Audiology · Velachery`), and the summary has an *Attends* line.
- **Reports → Branches, last 30 days**: one row per branch, plus referrals between branches.

### Later

- **Branch-only front desk (server-enforced)**: front desk staff could see only their own branch's patients. Today the switcher is a filter, not a barrier.
- **Rooms and equipment per branch** (booth, mat room), with clash checks.
- **Moving a patient's whole care** to another branch in one step, with a letter to the family.
- **Fees per branch**, and a separate TJS Pay account per legal entity (a different GST number).
- **Online requests sent to the nearest branch** by PIN code.
- **Branch letterhead** on reports and letters.

---

## 2. HR

### Brainstorm

What a clinic's HR person does today, usually in spreadsheets:

- Staff files: contract, ID, certificates, **professional registration** (RCI in India, HCPC in the UK) and when it **expires**
- Joining: documents to collect, probation end date
- Leave: **entitlement and balance** per person per year (annual, sick, study)
- Attendance: hours per month for **payroll**, missing time-outs
- **CPD hours** and annual **appraisals**
- Private notes (performance or disciplinary matters)
- Leaving: exit date, account closed

### What's built

- A new role, **HR**. HR sees staff, never patients. The server enforces this: HR gets no patient records at all.
- The **HR** page (HR and the director):
  - **Staff**: everyone with their branch, department, employment type, start date and alerts
  - **Leave balances**: entitlement, taken, booked and left, per type, for the year
  - **Attendance & payroll**: hours per person for a month, with days, leave and missing time-outs, and **Copy as CSV** for payroll
  - **Alerts**: registrations expired or expiring within 60 days, documents missing, probation ending, appraisals due
- **Staff file** per person: job details, contact and emergency contact, registrations and qualifications, a document checklist, leave entitlement, CPD log, appraisals and private notes.
- **Who sees a staff file**: HR and the director edit it. The person sees their own file (under Settings → *My staff file*), except the private notes.
- Leave approval is unchanged: the department head approves leave, and HR sees the balances. HR's own leave goes to the director.

### Later

- Payroll calculation and payslips
- Recruitment: openings, candidates and interviews
- Onboarding and exit task lists (e.g. *close their TJS account on the last day*)
- Mandatory training with renewal dates (CPR, child protection, fire safety)
- A holiday calendar per branch
- A shift rota across branches

Salary amounts are deliberately **not** stored yet. They need a decision on who may see them and encryption beyond the rest of the record.

---

## 3. Customisable tabs

### Brainstorm: three layers

| Layer | Who | Example |
|---|---|---|
| **Clinic modules** | Director | *We don't bill through TJS, don't lend materials, have no students*: switch those off for everyone |
| **My menu** | Each person | Hide *Goals* and *Team calendar*, move *Patients* to the top, start on *Schedule* |
| **My tabs** | Each person | On the patient page, hide *Diary* and *Pre-visit history* and put *Evaluations* first; on the Department page, hide *Reschedules* |

### What's built

- **Settings → Modules** (director): turn off Billing, Registers, Materials, Family reports, Goals page, Team calendar, Online requests, Time in / out, HR, Symptom diary, Pre-visit history, Students & coursework. Their menu items and tabs disappear for everyone.
- **Customise menu** (a link under the sidebar, and in Settings): tick what to show, move items up and down, choose the start page, and reset. *Home* and *Settings* always stay, so nobody can lock themselves out.
- **Customise tabs** (⚙ at the end of the patient page and Department page tab bars): show or hide tabs and reorder them. The first visible tab opens by default.
- Choices are saved **per person**, so they follow them to any device on the clinic server.
- Hiding is about tidiness, not access: a hidden page still opens from a link (such as one in a message), and access rules are unchanged.

### Later

- **Role defaults** set by the director (e.g. every student starts without *Materials*)
- Renaming menu items
- Choosing which cards appear on Home
- A module switch per branch
