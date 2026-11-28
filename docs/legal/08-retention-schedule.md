# Retention schedule per clinic type (5.8) – WORKSHEET for the lawyer ⚖️

The app holds one retention period per clinic (years after therapy ends), plus a legal-hold flag per patient. The lawyer fills in the periods for each setting and state; we then set the defaults.

| Record | Private clinic | Hospital department | University teaching clinic | Notes / source to confirm |
|---|---|---|---|---|
| Clinical record (assessment, goals, notes, reports) – adult | [ ] years after discharge | [ ] | [ ] | State clinical establishment rules; hospital policy; RCI guidance |
| Clinical record – child | [ ] years after discharge **or** after turning 18, whichever is later? | [ ] | [ ] | Common practice is longer for minors: confirm |
| Medico-legal cases | Until the case closes + [ ] | | | |
| Consent ledger entries and receipts | As long as the clinical record | | | Proof of the basis for processing |
| Student coursework (pseudonymised) | | | End of the course + [ ] | University regulations |
| Access log | At least 1 year | | | DPDP Rules (Rule 6); CERT-In: 180 days for ICT logs |
| Deletion receipts | [ ] years | | | No names or clinical content: case code (a pseudonym) and the staff member who erased it. Append-only in the hosted schema |
| Appointment reminders log | [ ] months | | | Short |
| Backups | [ ] days rolling | | | Sets how long erased data survives in backups |
| Key store backups (hosted) | [7–30] days | | | Sets the crypto-shredding window |
| Staff and student accounts | Until they leave + [ ] | | | Employment records rules |
| Billing records (TJS Pay: invoices, payments) | [ ] years | | | Tax and accounting law (e.g. GST records in India; HMRC in the UK). TJS Pay has no retention rule yet. Invoices also stay in PayPal under PayPal's own rules |
