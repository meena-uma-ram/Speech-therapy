# Plan: an Administrator, a Director who oversees, and approvals

Status: **built**, except the items marked *Later*.

The request: the Director was doing everything, and it was getting messy.

- An **Administrator** looks after accounts and the running of the clinic: departments, branches, settings, finance, security and privacy. They do not handle patients, so they never see clinical records or reports.
- The **Director** only oversees. They read everything, including complete clinical notes, and change nothing. They can refer patients, and they approve.
- Security and privacy settings are not for therapists and clinicians. Department heads get the few they need.

---

## Who does what

| | Director | Administrator | Department head | Clinician, student | Front desk | HR |
|---|---|---|---|---|---|---|
| Patients' records and notes | Reads everything, changes nothing | **Never sees them** (only name, case code and status, for erasure requests) | Their department | Their patients | Registration, booking, check-in | No |
| Refer a patient | Yes | No | Yes | Yes | Outside referrals | No |
| Accounts | Approves new ones | Adds and edits (a new account waits for approval) | Adds staff to their department (waits for approval) | My account | My account | My account |
| Departments | Approves new ones | Adds and edits (a new one waits for approval) | Their own services | – | – | – |
| Branches, clinic settings, mail | Read | Yes | Reminders only | – | – | – |
| Security and privacy | Reads, makes whole-clinic backups | Yes, and keeps the key file | Backup of their department | – | – | – |
| Erasing a patient's data | Approves; the erasure then runs | Asks | – | – | – | – |
| Discharges | – | – | **Yes, no approval needed** | Supervisors | – | – |
| Finance (TJS Pay) | Approves budgets and money requests | Sets budgets, pays approved requests | Their department's budget and requests | – | Billing | – |
| HR | Reads | Yes | – | – | – | Yes |

Internally the Administrator's role is `manager`, because `admin` is already the front desk's.

## Approvals

The Director has an **Approvals** page (also a card on Home). Each approval says what it is, who asked and why, and can be approved or declined. Declining needs a reason, which goes back to whoever asked.

| What | Asked by | While waiting | When approved |
|---|---|---|---|
| A new staff account | Administrator or department head | The account exists but **cannot sign in** | They can sign in |
| A new department | Administrator | Saved but **inactive** | Becomes active |
| Erasing a patient's data | Administrator (or the retention check) | Nothing is erased | The Director's TJS erases the whole record and keeps a deletion receipt |
| A new budget | Administrator, in TJS Pay | The old budget stays | The new budget applies |
| A money request | A department, in TJS Pay | Nothing is paid | The Administrator pays it with PayPal |

Leave stays with the department's supervisor, and discharges stay with heads and supervisors. Neither goes to the Director.

The clinic server checks every rule, not only the screens. An account stays pending until the Director clears it. An erasure is refused unless an approved erasure request exists. Only the Director can decide an approval.

## Small clinics

In a three-person clinic one person can be both Director and Administrator. The choice is under **Approvals → Who runs administration**:

- **Run administration yourself:** the Director also manages accounts, settings, finance and security. Their own changes need no approval.
- **Hand over:** possible only once there is an Administrator account.

Existing clinics keep working. When a clinic has no Administrator yet, its Director is set to run administration as well, so nothing gets stuck after the update. The first account of a new clinic also starts this way.

## TJS Pay

TJS tells TJS Pay who is using it:

| Person | TJS Pay role | Can do |
|---|---|---|
| Front desk | `billing` | Invoices, payments, check-in, insurance, reminders |
| Administrator | `finance` | Budgets, payouts, expenses, outside providers. New budgets go to the Director; money requests are paid only after the Director approves them |
| Director | `approve` | Sees everything; approves or declines budgets and money requests |
| Director who runs administration | `finance+approve` | Both; can **approve and pay** in one step |
| Department head | `dep_…` | Their department's budget, spending and requests |

A money request now goes **Waiting for the director → Approved · to pay → Sent with PayPal**. A request that would go over budget can be approved only by the Director choosing *Approve over budget*. In TJS mode, the finance assistant proposes paying approved requests only.

Used on its own, without TJS, TJS Pay works as before: approving a request pays it. Older role names from TJS (`billing+finance`, `finance+view`, `oversee`) are still understood.

## Settings pages

- **Director:** "Security & privacy". Everything is visible; backups are allowed; other settings are read-only.
- **Administrator, or a Director who runs administration:** "Security & settings", with everything.
- **Department head:** the menu, messaging, reminder timing, display, a backup of their own department, their services, and the licence.
- **Everyone else:** "My account" (password, sign-in, display).

## Limits

- On the clinic server, backups are made in the browser from the data the person can see. The Administrator sees no patient data, so they cannot make a whole-clinic backup. The Director makes whole-clinic backups, department heads make their own department's, and the Administrator keeps the key file. Restoring a backup is for whoever runs administration.
- *Later:* the Supabase migrations (the planned hosted backend, not yet in use) do not have the Administrator role or approvals yet.
- *Later:* approving several items at once on the Approvals page.
