-- Shared care record (migration 0003): read every department's work for a shared patient; write only your own.
\set ON_ERROR_STOP on
begin;

create function public.tjs_assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED: %', what; end if;
  raise notice 'ok - %', what;
end $$;
grant execute on function public.tjs_assert(boolean, text) to authenticated;
create function public.tjs_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2')::text, true)
$$;
grant execute on function public.tjs_as(text) to authenticated;

-- Noah: speech therapy (Sam) and paediatrics (Dr. Shah). Leo: only with OT.
insert into public.clinics (id, name) values ('c1000000-0000-0000-0000-000000000001', 'Bright Steps');
insert into public.departments (id, clinic_id, name, discipline) values
  ('d5100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Speech therapy', 'slp'),
  ('d5200000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'Paediatrics', 'medical'),
  ('d5300000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'Occupational therapy', 'ot');
insert into public.staff (user_id, clinic_id, name, email, role, dept_id) values
  ('a0000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Lead', 'l@x', 'supervisor', null),
  ('a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Desk', 'd@x', 'admin', null),
  ('a2000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Sam', 's@x', 'therapist', 'd5100000-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Dr. Shah', 'v@x', 'therapist', 'd5200000-0000-0000-0000-000000000002'),
  ('a4000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'OT', 'o@x', 'therapist', 'd5300000-0000-0000-0000-000000000003');
insert into public.patients (id, clinic_id, case_code, status, assigned_to) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-006', 'active', 'a2000000-0000-0000-0000-00000000000a'),
  ('e2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-011', 'registered', null);
insert into public.episodes (clinic_id, patient_id, dept_id, status, assigned_to, source) values
  ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5100000-0000-0000-0000-000000000001', 'active', 'a2000000-0000-0000-0000-00000000000a', 'direct'),
  ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5200000-0000-0000-0000-000000000002', 'active', 'a3000000-0000-0000-0000-00000000000a', 'referral'),
  ('c1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002', 'd5300000-0000-0000-0000-000000000003', 'active', 'a4000000-0000-0000-0000-00000000000a', 'intake');
insert into public.evaluations (id, clinic_id, patient_id, dept_id, template, assessor_id, status) values
  ('ee100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5200000-0000-0000-0000-000000000002', 'med-consult', 'a3000000-0000-0000-0000-00000000000a', 'completed');
insert into public.goals (id, clinic_id, patient_id, status, dept_id) values
  ('9a100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'active', null),   -- older speech goal
  ('9a200000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'active', 'd5200000-0000-0000-0000-000000000002');
insert into public.appointments (id, clinic_id, patient_id, date, start_time, dept_id) values
  ('ab100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', current_date + 7, '09:00', null),
  ('ab200000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', current_date + 21, '11:00', 'd5200000-0000-0000-0000-000000000002');

set local role authenticated;

-- Sam (speech therapy) reads the paediatrician's report, goals and session; changes only speech therapy's.
select public.tjs_as('a2000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.evaluations) = 1, 'speech therapist reads the paediatrician''s report');
select public.tjs_assert((select count(*) from public.goals) = 2 and (select count(*) from public.appointments) = 2, 'speech therapist reads every department''s goals and sessions');
update public.evaluations set status = 'draft' where id = 'ee100000-0000-0000-0000-000000000001';
update public.goals set status = 'met' where id = '9a200000-0000-0000-0000-000000000002';
update public.appointments set room = 'Room 9' where id = 'ab200000-0000-0000-0000-000000000002';
select public.tjs_assert((select status from public.evaluations) = 'completed' and (select status from public.goals where id = '9a200000-0000-0000-0000-000000000002') = 'active'
  and (select room from public.appointments where id = 'ab200000-0000-0000-0000-000000000002') = '', 'speech therapist cannot change paediatrics'' records');
update public.goals set status = 'met' where id = '9a100000-0000-0000-0000-000000000001';
select public.tjs_assert((select status from public.goals where id = '9a100000-0000-0000-0000-000000000001') = 'met', 'speech therapist changes their own (older) goal');
do $$ begin
  insert into public.evaluations (clinic_id, patient_id, dept_id, template) values ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5200000-0000-0000-0000-000000000002', 'med-consult');
  raise exception 'FAILED: wrote a report for another department';
exception when insufficient_privilege then raise notice 'ok - cannot add a report for another department';
end $$;
do $$ begin
  insert into public.session_logs (clinic_id, patient_id, appointment_id, date) values ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000002', current_date);
  raise exception 'FAILED: logged another department''s session';
exception when insufficient_privilege then raise notice 'ok - cannot log another department''s session';
end $$;
insert into public.session_logs (clinic_id, patient_id, appointment_id, date) values ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', current_date);
select public.tjs_assert(true, 'logs their own session');

-- Dr. Shah (paediatrics) reads speech therapy's work and keeps their own.
select public.tjs_as('a3000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.goals) = 2 and (select count(*) from public.session_logs) = 1, 'paediatrician reads speech therapy''s goals and logs');
update public.goals set status = 'paused' where id = '9a100000-0000-0000-0000-000000000001';
select public.tjs_assert((select status from public.goals where id = '9a100000-0000-0000-0000-000000000001') = 'met', 'paediatrician cannot change speech therapy''s goal');
update public.evaluations set status = 'draft' where id = 'ee100000-0000-0000-0000-000000000001';
select public.tjs_assert((select status from public.evaluations) = 'draft', 'paediatrician amends their own report');
-- OT is not on Noah's case: no access with care-team sharing.
select public.tjs_as('a4000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 1 and (select count(*) from public.goals) = 0, 'OT, not on the case, cannot open Noah');

-- Front desk still books and checks in any department's session.
select public.tjs_as('a1000000-0000-0000-0000-00000000000a');
update public.appointments set status = 'attended' where id = 'ab200000-0000-0000-0000-000000000002';
select public.tjs_assert((select status from public.appointments where id = 'ab200000-0000-0000-0000-000000000002') = 'attended', 'front desk checks in a department session');
reset role;
update public.appointments set status = 'scheduled';
set local role authenticated;

-- Withdrawing consent cancels every department's upcoming sessions.
select public.tjs_as('a2000000-0000-0000-0000-00000000000a');
select public.tjs_assert(public.cancel_for_withdrawn_consent('e1000000-0000-0000-0000-000000000001') = 2, 'consent withdrawal cancels sessions in every department');

-- Whole-clinic sharing: OT can open Noah, still read only.
reset role;
update public.clinics set record_sharing = 'clinic';
set local role authenticated;
select public.tjs_as('a4000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 2 and (select count(*) from public.evaluations) = 1, 'whole clinic: OT opens every patient');
update public.goals set status = 'paused';
select public.tjs_assert(not exists (select 1 from public.goals where status = 'paused'), 'whole clinic: still read only for other departments');

rollback;
\echo ALL SHARED CARE TESTS PASSED
