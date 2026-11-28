-- Row-level security tests. Run with `npm run test:db` (supabase/tests/run-local.sh: plain PostgreSQL, uses local-stubs.sql).
-- Everything happens in one transaction that is rolled back at the end.
\set ON_ERROR_STOP on
begin;

create function public.tjs_assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED: %', what; end if;
  raise notice 'ok - %', what;
end $$;
grant execute on function public.tjs_assert(boolean, text) to authenticated;

-- Sign in as someone (sub = user id; aal2 = passed MFA).
create function public.tjs_as(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', aal)::text, true)
$$;
grant execute on function public.tjs_as(text, text) to authenticated;

-- Expect a statement to be refused: an error with one of the given SQLSTATEs, or no rows changed.
-- 42501 = no privilege / row-level security; 23503 = foreign key (e.g. a person in another clinic).
create function public.tjs_refused(stmt text, what text, codes text[] default array['42501']) returns void language plpgsql as $$
declare n bigint;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
  exception when others then
    if sqlstate = any (codes) then raise notice 'ok - %', what; return; end if;
    raise exception 'FAILED: % (unexpected error %: %)', what, sqlstate, sqlerrm;
  end;
  if n > 0 then raise exception 'FAILED: % (% rows changed)', what, n; end if;
  raise notice 'ok - %', what;
end $$;
grant execute on function public.tjs_refused(text, text, text[]) to authenticated, anon;

insert into public.clinics (id, name) values ('c1000000-0000-0000-0000-000000000001', 'Bright Steps'), ('c2000000-0000-0000-0000-000000000002', 'Other Clinic');
insert into public.staff (user_id, clinic_id, name, email, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Priya', 'p@x', 'supervisor'),
  ('b0000000-0000-0000-0000-00000000000b', 'c1000000-0000-0000-0000-000000000001', 'Sam', 's@x', 'therapist'),
  ('c0000000-0000-0000-0000-00000000000c', 'c1000000-0000-0000-0000-000000000001', 'Asha', 'a@x', 'student'),
  ('d0000000-0000-0000-0000-00000000000d', 'c2000000-0000-0000-0000-000000000002', 'Outsider', 'o@x', 'supervisor');
insert into public.patients (id, clinic_id, case_code, status, assigned_to, discharged_at) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-001', 'active', 'b0000000-0000-0000-0000-00000000000b', null),
  ('e2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-002', 'active', 'c0000000-0000-0000-0000-00000000000c', null),
  ('e3000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-003', 'discharged', 'b0000000-0000-0000-0000-00000000000b', '2010-01-01');
insert into public.appointments (id, clinic_id, patient_id, date, start_time) values
  ('f1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', current_date, '09:00'),
  ('f2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002', current_date, '10:00');
insert into keys.patient_keys values ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', '\x00', 'kms-test');
insert into public.leave (clinic_id, user_id, from_date, to_date, reason) values ('c1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', current_date, current_date, 'Sick leave');

-- Signed out (anon): nothing at all, and above all no erasure
set local role anon;
select public.tjs_refused($q$select count(*) from public.patients$q$, 'signed out: cannot read patients');
select public.tjs_refused($q$select public.erase_patient('e3000000-0000-0000-0000-000000000003', 'x')$q$, 'signed out: cannot erase a patient');
select public.tjs_refused($q$select public.run_retention()$q$, 'signed out: cannot run the retention job');
reset role;

set local role authenticated;

-- Therapist: own patients only
select public.tjs_as('b0000000-0000-0000-0000-00000000000b');
select public.tjs_assert((select count(*) from public.patients) = 2, 'therapist sees only own patients (2 of 3)');
select public.tjs_assert((select count(*) from public.appointments) = 1, 'therapist sees only own sessions');
select public.tjs_assert((select count(*) from public.team_busy(current_date, current_date) where kind = 'session') = 2, 'team calendar shows all busy times');
select public.tjs_assert((select count(*) from public.team_busy(current_date, current_date) where kind = 'away') = 1, 'team calendar shows leave as away, without a reason');
select public.tjs_assert((select count(*) from public.audit_log) = 0, 'therapist cannot read the audit log');

-- Without MFA: nothing
select public.tjs_as('b0000000-0000-0000-0000-00000000000b', 'aal1');
select public.tjs_assert((select count(*) from public.patients) = 0, 'no patient data without MFA (aal1)');

-- Student: only the allotted case, can't take consent
select public.tjs_as('c0000000-0000-0000-0000-00000000000c');
select public.tjs_assert((select count(*) from public.patients) = 1, 'student sees only the allotted case');
select public.tjs_assert((select count(*) from public.leave) = 0, 'student cannot read a colleague''s leave reason');
do $$ begin
  insert into public.consent_entries (clinic_id, patient_id, seq, decisions, relationship, recorded_by, notice_version, language, method, receipt_id, hash)
  values ('c1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002', 1, '[]', 'parent', 'c0000000-0000-0000-0000-00000000000c', '1.0', 'en', 'signature', 'CR-1', 'h');
  raise exception 'FAILED: student recorded consent';
exception when insufficient_privilege then raise notice 'ok - student cannot record consent';
end $$;
do $$ begin
  update public.patients set status = 'discharged' where id = 'e1000000-0000-0000-0000-000000000001';
  if found then raise exception 'FAILED: student changed another clinician''s patient'; end if;
  raise notice 'ok - student cannot change another clinician''s patient';
end $$;

-- Observers: a therapist invites a colleague; the observer can answer but not move the invitation to another patient
select public.tjs_as('b0000000-0000-0000-0000-00000000000b');
insert into public.appointment_observers (appointment_id, user_id, invited_by)
values ('f1000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000b');
select public.tjs_refused($q$insert into public.appointment_observers (appointment_id, user_id, invited_by)
  values ('f1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000b')$q$,
  'cannot invite someone from another clinic to observe');
select public.tjs_refused($q$insert into public.appointment_observers (appointment_id, user_id, invited_by)
  values ('f2000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b')$q$,
  'cannot invite observers to a session of a patient you cannot see');
select public.tjs_as('c0000000-0000-0000-0000-00000000000c');
select public.tjs_assert((select count(*) from public.patients) = 2, 'an invited observer sees that session''s patient too');
update public.appointment_observers set status = 'accepted' where user_id = 'c0000000-0000-0000-0000-00000000000c';
select public.tjs_assert((select status from public.appointment_observers where user_id = 'c0000000-0000-0000-0000-00000000000c') = 'accepted', 'observer accepts the invitation');
select public.tjs_refused($q$update public.appointment_observers set appointment_id = 'f2000000-0000-0000-0000-000000000002'$q$,
  'observer cannot move the invitation to another session');

-- Clinical records stay on their patient
select public.tjs_as('b0000000-0000-0000-0000-00000000000b');
insert into public.session_logs (id, clinic_id, patient_id, appointment_id, date)
values ('91000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date);
select public.tjs_refused($q$update public.session_logs set patient_id = 'e2000000-0000-0000-0000-000000000002', appointment_id = null
  where id = '91000000-0000-0000-0000-000000000001'$q$, 'cannot move a session log onto a patient you cannot see');
select public.tjs_refused($q$insert into public.session_logs (clinic_id, patient_id, appointment_id, date)
  values ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002', current_date)$q$,
  'a session log cannot point at another patient''s session', array['42501', '23503']);
select public.tjs_refused($q$insert into public.goals (clinic_id, patient_id) values ('c2000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001')$q$,
  'cannot file a record under another clinic', array['42501', '23503']);

-- Messages: colleagues only; the recipient can only mark them read
insert into public.messages (id, clinic_id, to_id, from_id) values
  ('92000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b');
select public.tjs_refused($q$insert into public.messages (clinic_id, to_id, from_id) values
  ('c1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000b')$q$,
  'cannot message someone in another clinic', array['42501', '23503']);
select public.tjs_refused($q$insert into public.messages (clinic_id, to_id, from_id) values
  ('c1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-00000000000a')$q$,
  'cannot send a message as someone else');
select public.tjs_refused($q$insert into public.messages (clinic_id, to_id, from_id, patient_id) values
  ('c1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b', 'e2000000-0000-0000-0000-000000000002')$q$,
  'cannot link a message to a patient you cannot see');

-- Events and the audit trail
insert into public.events (id, clinic_id, title, date, start_time, created_by)
values ('93000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Team meeting', current_date, '13:00', 'b0000000-0000-0000-0000-00000000000b');
select public.tjs_refused($q$update public.events set clinic_id = 'c2000000-0000-0000-0000-000000000002' where id = '93000000-0000-0000-0000-000000000001'$q$,
  'cannot move an event into another clinic', array['42501', '23503']);
select public.tjs_refused($q$select app.log('erase', 'c2000000-0000-0000-0000-000000000002', 'SLT-26-001', 'patients', null)$q$,
  'cannot forge audit entries');
select public.tjs_refused($q$insert into public.audit_log (clinic_id, action) values ('c1000000-0000-0000-0000-000000000001', 'open')$q$,
  'cannot write to the audit log directly');

-- Other clinic's supervisor: nothing from this clinic
select public.tjs_as('d0000000-0000-0000-0000-00000000000d');
select public.tjs_assert((select count(*) from public.patients) = 0, 'another clinic sees nothing');
select public.tjs_assert((select count(*) from public.team_busy(current_date, current_date)) = 0, 'another clinic sees no busy times');
select public.tjs_assert((select count(*) from public.staff) = 1, 'another clinic sees only its own staff');
select public.tjs_assert((select count(*) from public.messages) = 0, 'another clinic sees no messages');
select public.tjs_refused($q$select public.erase_patient('e2000000-0000-0000-0000-000000000002', 'x')$q$, 'another clinic''s supervisor cannot erase');

-- Therapist records consent; nobody can change it
select public.tjs_as('b0000000-0000-0000-0000-00000000000b');
insert into public.consent_entries (clinic_id, patient_id, seq, decisions, relationship, recorded_by, notice_version, language, method, receipt_id, hash)
values ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 1, '[{"purpose":"treatment","action":"grant"}]', 'parent', 'b0000000-0000-0000-0000-00000000000b', '1.0', 'ta', 'signature', 'CR-2', 'h1');
select public.tjs_assert((select count(*) from public.consent_entries) = 1, 'therapist records consent for own patient');
do $$ begin
  update public.consent_entries set decisions = '[]';
  raise exception 'FAILED: consent entry changed';
exception when insufficient_privilege then raise notice 'ok - consent ledger cannot be changed';
end $$;
do $$ begin
  insert into public.patients (clinic_id, case_code, status, assigned_to) values ('c1000000-0000-0000-0000-000000000001', 'SLT-26-099', 'active', 'c0000000-0000-0000-0000-00000000000c');
  raise exception 'FAILED: therapist created a patient for someone else';
exception when insufficient_privilege then raise notice 'ok - therapist cannot register a patient assigned to someone else';
end $$;
do $$ begin
  perform public.erase_patient('e1000000-0000-0000-0000-000000000001', 'test');
  raise exception 'FAILED: therapist erased a patient';
exception when insufficient_privilege then raise notice 'ok - only a supervisor can erase';
end $$;

-- Supervisor erases: records, consent and key gone; receipt issued; audit keeps the case code only
select public.tjs_as('a0000000-0000-0000-0000-00000000000a', 'aal1');
select public.tjs_assert((select count(*) from public.staff) = 0 and (select count(*) from public.leave) = 0
  and (select count(*) from public.messages) = 0, 'supervisor without MFA sees no staff, leave or messages');
select public.tjs_refused($q$select public.erase_patient('e2000000-0000-0000-0000-000000000002', 'x')$q$, 'supervisor without MFA cannot erase');
select public.tjs_as('a0000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 3, 'supervisor sees every patient in the clinic');
select public.tjs_refused($q$update public.messages set content_enc = '\x01', from_id = null$q$, 'message recipient cannot rewrite a message');
update public.messages set read = true where id = '92000000-0000-0000-0000-000000000001';
select public.tjs_assert((select read from public.messages where id = '92000000-0000-0000-0000-000000000001'), 'message recipient marks it read');
select public.tjs_refused($q$update public.patients set assigned_to = 'd0000000-0000-0000-0000-00000000000d' where id = 'e2000000-0000-0000-0000-000000000002'$q$,
  'cannot assign a patient to someone in another clinic', array['23503']);
select public.tjs_assert((select count(*) from public.leave) = 1, 'supervisor sees leave reasons');
select public.tjs_assert((public.erase_patient('e1000000-0000-0000-0000-000000000001', 'Erasure request')).case_code = 'SLT-26-001', 'supervisor erases a patient');
select public.tjs_assert(not exists (select 1 from public.patients where id = 'e1000000-0000-0000-0000-000000000001'), 'patient gone');
select public.tjs_assert(not exists (select 1 from public.appointments where patient_id = 'e1000000-0000-0000-0000-000000000001'), 'linked sessions gone');
select public.tjs_assert((select count(*) from public.consent_entries) = 0, 'consent entries gone with the patient');
select public.tjs_assert((select count(*) from public.deletion_receipts where case_code = 'SLT-26-001') = 1, 'deletion receipt issued');
select public.tjs_assert(exists (select 1 from public.audit_log where case_code = 'SLT-26-001' and action = 'erase'), 'audit trail keeps the case code after erasure');
select public.tjs_refused($q$update public.deletion_receipts set reason = 'x'$q$, 'deletion receipts cannot be changed');
do $$ begin
  delete from public.audit_log;
  if found then raise exception 'FAILED: audit log deleted'; end if;
  raise notice 'ok - audit log cannot be deleted';
exception when insufficient_privilege then raise notice 'ok - audit log cannot be deleted';
end $$;

reset role;
select public.tjs_assert(not exists (select 1 from keys.patient_keys where patient_id = 'e1000000-0000-0000-0000-000000000001'), 'patient key destroyed (crypto-shredding)');
select public.tjs_assert(public.run_retention() = 1, 'retention job erases the record discharged in 2010');
select public.tjs_refused($q$delete from public.deletion_receipts$q$, 'deletion receipts cannot be deleted, even by the database owner');
select public.tjs_refused($q$delete from public.audit_log$q$, 'audit log cannot be deleted, even by the database owner');
select public.tjs_refused($q$do $d$ begin perform set_config('tjs.erasing', 'on', true); delete from public.audit_log; end $d$$q$,
  'the erasure switch does not open the audit log');

rollback;
\echo ALL RLS TESTS PASSED
