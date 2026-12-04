# Plan: roles that fit small and mid-sized clinics

Status: **proposed**, not built.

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

## 3. Clinic size presets

At setup the first person chooses the clinic's size. This sets defaults. Everything can be changed later in Settings.

| | Small | Small to mid | Mid |
|---|---|---|---|
| First account | Director + Administrator + Clinician | Director + Administrator + Clinician | Director |
| Director's clinical access | Practising | Practising | Overseeing |
| Approvals | Off: changes take effect directly | New staff and erasures | Everything in the current plan |
| Modules on | Patients, sessions, billing, time in / out | + HR, team calendar, registers | All |
| Branches | Hidden | Shown when a second branch is added | Shown |
| Registers patients | Director and clinicians too | Front desk (others if no front desk) | Front desk |

## 4. Approvals, reshaped

- **Approve the hire, not the login.** HR (or whoever keeps staff files) records a joiner; in clinics with approvals on, the Director approves that. The account is created from the staff file and can sign in from the start date.
- **Leavers close themselves.** The account is closed automatically at the end of the leaving date in the staff file. This moves up from *Later*: it matters for security at every size.
- **Deputy approver** while the Director is on leave, so nothing waits.
- **Approving and paying in one step** stays allowed for a Director who is also the Administrator. It is marked in the access log and in TJS Pay as *approved and paid by the same person*.

## 5. Fixes to what is built

- **Rename internal role keys** to match what people are called: `admin` → `front_desk`, `manager` → `administrator`, `supervisor` without a department → `director`, `supervisor` with one → `dept_head`, `therapist` and `diagnostician` → `clinician` (the department's discipline already gives the title). A one-time migration converts existing clinics and clinic-server data, and TJS Pay keeps understanding the old names.
- **Who edits staff files**: HR, and the Administrator when there is no HR person. The Director reads. Fix the branches plan to say so (it says the Director edits).
- **Heads see leave balances** of their own team when approving leave.
- **Front desk alerts**: a separate non-clinical alerts field (access needs, interpreter, who may collect a child) that the front desk sees. Clinical alerts stay hidden from them.
- **Supabase migrations** get the same roles, combinations and approvals before the hosted backend is used.

## 6. Not needed for these clinics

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
3. Clinic size presets at setup.
4. Approvals reshaped: hire approval, automatic leavers, deputy approver.
5. Smaller fixes (staff files, leave balances, front desk alerts).
6. Supabase migrations brought in line.
