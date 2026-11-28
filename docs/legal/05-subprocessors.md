# Sub-processors (5.5) – DRAFT 👩 🏢 ⚖️

For the **hosted** version. (A clinic running its own clinic server has no sub-processors from TJS, except any VPN coordination service it chooses.) Before each one goes live: sign its data processing terms, record where it processes data, and list it here and in the clinic's privacy notice.

| Provider | What for | Data | Where | Agreement | Status |
|---|---|---|---|---|---|
| Supabase Inc. (USA) | Database, auth, storage, functions | All service data (identifying fields as ciphertext) | AWS ap-south-1, Mumbai, for Indian clinics; an EU region (Stockholm or Frankfurt) for Swedish and other EU clinics, one project per region (BACKEND-PLAN). Check support access, logs and function regions | Supabase DPA | To sign |
| Amazon Web Services (via Supabase; and directly for KMS / key store) | Infrastructure; key management | Wrapped keys, ciphertext | The project's region (ap-south-1 for India) | AWS DPA (GDPR addendum) | To decide (key store, see BACKEND-PLAN condition 2) |
| Cloudflare, Inc. | Hosting the app's code (a Worker serving static files today; Pages later is the same) | No patient data; visitors' IP addresses and request logs | Global edge network | Cloudflare DPA | In use for the public site (demo only); DPA to sign before the hosted version |
| [SMS provider, e.g. MSG91 / Gupshup] | OTP and reminders | Phone numbers, neutral text | India | Provider DPA + DLT registration | After DLT |
| [WhatsApp Business provider (BSP), e.g. Gupshup / Interakt / AiSensy] and Meta | Reminders | Phone numbers, template text; Meta processes metadata | India / Meta | BSP DPA; WhatsApp Business terms | To decide |
| The clinic's email provider (Google Workspace / Microsoft 365 / Zoho) | Sending reports, thank-you letters, reminders from the clinic's own account | Recipients' addresses, report text and attachments | Provider's regions (check data residency options) | The clinic's own agreement with the provider (the clinic's processor, not yours) | In use from the clinic server |
| [Email provider for the hosted version] | Sign-in emails, alerts | Staff emails | [ ] | [ ] | To decide |
| GitHub, Inc. | Source code | No patient data | USA | – | In use |
| Tailscale Inc. (only if you use it for support access) | VPN coordination | Device names, IPs, staff emails | Canada/USA | Tailscale DPA | Optional |

## TJS Pay (`pay/`, billing)

TJS Pay is a separate app with its own providers. Today it runs only as a public demo with made-up patients. A clinic that runs its own copy is the controller / Data Fiduciary, and these providers are the **clinic's** processors under the clinic's own accounts (each copy uses its own PayPal, Cloudflare and Anthropic keys).

| Provider | What for | Data | Where | Agreement | Status |
|---|---|---|---|---|---|
| Cloudflare, Inc. | The Worker (code, cron jobs) and its D1 database | All billing data: patient and caregiver names and emails, payers (family, school, council, insurer), services with department codes, sessions, invoices, payments, the sliding-scale band chosen | D1 database: one location chosen by Cloudflare when it is created (location hints or jurisdiction settings can pin it); the Worker runs worldwide | Cloudflare DPA | Demo only |
| PayPal (the PayPal company for the account's country) | Invoices, reminders, Checkout payments, deposit holds, Payouts | Payer name and email, invoice lines (service name and department code, e.g. `SLT-01 · Therapy session`), amounts, invoice notes and reminder text; Payouts: recipients' PayPal emails and notes | PayPal's regions | PayPal user agreement and data protection terms. PayPal is largely a controller for payment data in its own right: confirm with the lawyer | Sandbox only (demo) |
| Anthropic PBC (USA) | Billing and finance assistants; writing invoice notes; reading payments typed in plain words | Billing facts: patient names (`known_as`, and full names when reading a payment), caregivers' names and relationships, payers, invoice periods, amounts, dates, reminders sent, budgets; the staff member's typed request. No clinical notes, goals or diagnoses | USA | Anthropic commercial terms and DPA; check retention and zero-data-retention options | Optional (`ANTHROPIC_API_KEY`); demo only |

⚖️ Service names and department codes on invoices (for example a hearing aid fitting or an EEG) can reveal health information, so "billing data only" still means health-related data for PayPal and Anthropic. Decide whether invoice lines should carry generic wording for families who ask, and whether a transfer assessment is needed for Anthropic (USA).

