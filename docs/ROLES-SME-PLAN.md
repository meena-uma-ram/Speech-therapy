# Plan: roles that fit small and mid-sized clinics

Status: **built (version 2026.12.05)**, except:

- *Later:* renaming the internal role keys (`admin` → `front_desk`, `manager` → `administrator`…). The labels people see are already right; the rename touches every stored record and the server, so it gets its own release with a migration.
- *Later:* approving the hire in the staff file instead of the account. Today a new account still waits for approval (when approvals are on).
- *Later:* the *Branch in charge* switch.
- *Later:* the Supabase migrations.

Built: the Director's clinical access, extra jobs (HR, Registers patients, Bills) under People → Jobs, approvals on or off,
a deputy approver (staff and departments, never erasures), accounts closing after the leaving date, accepted referrals
going straight to the waiting list when nobody does the front desk's work, the setup step *Your team*, Settings →
*Clinic structure*, and suggestions on the director's Home as the clinic grows. The clinic server enforces all of it.

TJS is for small, small-to-mid and mid-sized clinics. The role plan built so far (`ROLES-ADMIN-DIRECTOR-PLAN.md`) is shaped like a hospital: a Director who only oversees, a separate Administrator, a separate HR person, approvals for every account. Most of our clinics are not like that. This plan reshapes the roles around how these clinics really run: **few people, each wearing several hats**.

---

## 1. What clinics of each size look like

| | Small | Small to mid | Mid |
|---|---|---|---|
| Staff | 1–10 | 10–30 | 30–150 |
| Branches | 1 | 1–2 | 2–5 |
| Departments | 1–2 | 2–4 | 4–10 |
| Director | Founder, **sees patients most of the day** | Founder, still sees some patients | Often part-time clinical or not clinical |
| Running the clinic | The Director | An office manager (also does HR and accounts) | An Administrator or operations manager |
| Front desk | None, or 1 receptionist who also bills | 1–2, also billing | One or more per branch |
| HR | The Director, in a spreadsheet | The office manager | 1 HR person |
| Department heads | None (the Director is the head) | Senior therapists, while still treating | Heads with a team |
| Accounts | Outside accountant | Office manager or front desk | Sometimes an accounts person |
| Approvals | None: the Director decides directly | A few (new staff, erasures) | Budgets, money requests, new staff, erasures |

What this means for TJS:

- **One person, several jobs** is normal at every size. A role system that allows one role per person does not fit.
- The **Director nearly always practises** in small and small-to-mid clinics, so they must be able to write notes and book sessions.
- **Approvals are a mid-sized need.** In a small clinic the person approving and the person asking are the same.
- A **branch manager** only appears in mid-sized clinics with several branches, and is usually a senior person in another role.

## 2. The roles

Seven roles. Each person has **one or more**.

| Role | Who | Patients | Runs the clinic |
|---|---|---|---|
| **Director** | The owner or founder | Approves and reads reports. Clinical records: see *Director's clinical access* below | Approves (mid), or decides directly (small) |
| **Administrator** | Office or operations manager | **Never** (name, case code and status only, for erasure requests) | Accounts, departments, branches, settings, finance, security |
| **Head of department** | Senior clinician | Their department | Their department's staff, services, budget, leave |
| **Clinician** | Therapist, audiologist, doctor… (title from the department) | Their patients | – |
| **Student** | Student clinician | Their supervised cases | – |
| **Front desk** | Receptionist | Registration, booking, check-in, billing. No clinical detail | – |
| **HR** | HR person | Never | Staff files, leave balances, attendance, payroll export |

Common combinations, all allowed:

- Director + Clinician (or Director + Head of department): the founder who treats patients.
- Director + Administrator: small clinic, no office manager (replaces today's `alsoAdmin`).
- Administrator + HR: small-to-mid office manager.
- Front desk + HR, or Front desk + Administrator in a very small clinic.

**Not allowed:** Administrator or HR combined with Clinician. Someone who runs the clinic around the patients and also treats them should be Director + Clinician, or a Clinician with extra permissions. Otherwise the Administrator's "never sees patients" promise means nothing.

### Extra permissions (switches on a person, not roles)

| Switch | Default holders | Can give to |
|---|---|---|
| Registers patients | Front desk | Director, clinicians, heads (clinics with no front desk) |
| Bills | Front desk | Administrator, Director |
| Branch in charge of *branch* | – | A head, senior front desk or the Administrator (mid, several branches) |
| Deputy approver | – | One named person: approvals go to them while the Director is on leave |

### Director's clinical access

A clinic setting, chosen when the clinic is set up:

- **Practising director** (default for small and small-to-mid): reads and writes like a head of every department.
- **Overseeing director** (default for mid): reads everything, changes nothing (today's behaviour).
- **Business director**: reports and approvals only, **no clinical records**. For an owner who is not a clinician.

## 3. How a clinic chooses: setup questions

The person setting up is never asked "small or mid". People don't think in those labels, and staff numbers alone mislead: a 12-person clinic may or may not have a receptionist. They are asked **who does each job**, and TJS works out the rest.

Today's setup screen (clinic, country, your name, email, password, passphrase) stays as step 1. Step 2, **Your team**, is new. It is one screen and can be skipped: *Set up later* keeps the small-clinic defaults.

### Step 2: Your team

**1. Do you see patients yourself?**
- Yes, most days → *Practising director*, and they also get a Clinician role in the department chosen next
- Sometimes → *Practising director*
- No, I run the clinic → *Overseeing director*
- No, and I'm not a clinician → *Business director* (no clinical records)

**2. Which departments do you have?** Tick from the list (speech therapy, audiology, OT…). If they see patients: *which one is yours?*

**3. How many people work here, including you?** 1–5 · 6–15 · 16–40 · more than 40. This only sets the default for approvals and which modules are on.

**4. Who does these jobs?** For each job, one of three answers:

| Job | Me | Someone else | Nobody / not needed |
|---|---|---|---|
| Reception: registering, booking, check-in | Director gets *Registers patients* | A Front desk account (name, email) | Clinicians get *Registers patients* |
| Billing and payments | Director gets *Bills* | That person gets *Bills*, or Front desk does it | Billing module off |
| Running the office: accounts, settings, finance | Director + Administrator | An Administrator account | (not offered: someone must) |
| HR: staff files, leave, attendance | Director keeps HR | An HR account, or *the same person as the office* (Administrator + HR) | HR module off |
| Heading departments | Director heads them | A head per department (name, email) | Director heads them |

Typing a name and email creates the account straight away, with a one-time sign-in link or temporary password. People can also be added later.

**5. Branches:** One place · More than one (names). With one, branches stay hidden.

**6. Approvals.** Asked only when *someone else* runs the office or heads a department: *Should their changes (new staff, departments, budgets, money requests) need your approval?* The default is **yes** for 16 or more people and **no** below that.

### The summary

Before finishing, TJS shows the result in plain words, for example:

> **Priya Nair**: Director, speech therapist, heads Speech therapy, runs the office.
> **Rina Desai**: Front desk and billing.
> No HR module. One branch. No approvals.

### Later, as the clinic grows

- The same questions are available any time under **Settings → Clinic structure**. Changing an answer changes the roles and switches, and the summary shows what will change before it is saved.
- TJS suggests a change at natural moments, and never makes one without asking:
  - **The first Administrator account is added:** *Hand over running the office?*
  - **More than 15 active staff:** *Turn on approvals?*
  - **A second branch is added:** *Put someone in charge of it?*
  - **A Front desk account is added:** *Stop clinicians registering patients?*

## 4. Defaults by clinic size

The setup answers above decide the defaults. This table shows what they typically come to. Everything can be changed later in Settings.

| | Small | Small to mid | Mid |
|---|---|---|---|
| First account | Director + Administrator + Clinician | Director + Administrator + Clinician | Director |
| Director's clinical access | Practising | Practising | Overseeing |
| Approvals | Off: changes take effect directly | New staff and erasures | Everything in the current plan |
| Modules on | Patients, sessions, billing, time in / out | + HR, team calendar, registers | All |
| Branches | Hidden | Shown when a second branch is added | Shown |
| Registers patients | Director and clinicians too | Front desk (others if no front desk) | Front desk |

## 5. Approvals, reshaped

- **Approve the hire, not the login.** HR (or whoever keeps staff files) records a joiner; in clinics with approvals on, the Director approves that. The account is created from the staff file and can sign in from the start date.
- **Leavers close themselves.** The account is closed automatically at the end of the leaving date in the staff file. This moves up from *Later*: it matters for security at every size.
- **Deputy approver** while the Director is on leave, so nothing waits.
- **Approving and paying in one step** stays allowed for a Director who is also the Administrator. It is marked in the access log and in TJS Pay as *approved and paid by the same person*.

## 6. Fixes to what is built

- **Rename internal role keys** to match what people are called: `admin` → `front_desk`, `manager` → `administrator`, `supervisor` without a department → `director`, `supervisor` with one → `dept_head`, `therapist` and `diagnostician` → `clinician` (the department's discipline already gives the title). A one-time migration converts existing clinics and clinic-server data, and TJS Pay keeps understanding the old names.
- **Who edits staff files**: HR, and the Administrator when there is no HR person. The Director reads. Fix the branches plan to say so (it says the Director edits).
- **Heads see leave balances** of their own team when approving leave.
- **Front desk alerts**: a separate non-clinical alerts field (access needs, interpreter, who may collect a child) that the front desk sees. Clinical alerts stay hidden from them.
- **Supabase migrations** get the same roles, combinations and approvals before the hosted backend is used.

## 7. Not needed for these clinics

| Left out | Why |
|---|---|
| Separate IT role | The Administrator covers it |
| Data protection officer role | A label on the Administrator (or Director) is enough |
| Separate accounts role | Front desk bills, Administrator does finance. Revisit if mid-sized clinics ask |
| Branch manager as a role | A *Branch in charge* switch on an existing person |
| External auditor access | Rare at this size. *Later*: time-limited read-only access |
| Approval for every change | Only where a mid-sized clinic turns it on |

## Build order

1. Role keys renamed, with migration (no visible change).
2. Several roles per person, the four switches, Director's clinical access setting.
3. Setup step "Your team", Settings → Clinic structure, and the growth suggestions.
4. Approvals reshaped: hire approval, automatic leavers, deputy approver.
5. Smaller fixes (staff files, leave balances, front desk alerts).
6. Supabase migrations brought in line.
