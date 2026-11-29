-- Departments, front desk, episodes, evaluations and devices (migration 0002). Rolled back at the end.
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

insert into public.clinics (id, name) values ('c1000000-0000-0000-0000-000000000001', 'Bright Steps');
insert into public.departments (id, clinic_id, name, discipline) values
  ('d5100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Speech therapy', 'slp'),
  ('d5200000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'Audiology', 'audiology'),
  ('d5300000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'Occupational therapy', 'ot');
insert into public.staff (user_id, clinic_id, name, email, role, dept_id) values
  ('a0000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Lead', 'l@x', 'supervisor', null),
  ('a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Desk', 'd@x', 'admin', null),
  ('a2000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Aud head', 'h@x', 'supervisor', 'd5200000-0000-0000-0000-000000000002'),
  ('a3000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'Audiologist', 'a@x', 'therapist', 'd5200000-0000-0000-0000-000000000002'),
  ('a4000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'OT', 'o@x', 'therapist', 'd5300000-0000-0000-0000-000000000003');
insert into public.patients (id, clinic_id, case_code, status) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-010', 'registered'),
  ('e2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'SLT-26-011', 'registered');
insert into public.episodes (id, clinic_id, patient_id, dept_id, status, assigned_to, source) values
  ('ee100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5200000-0000-0000-0000-000000000002', 'active', 'a3000000-0000-0000-0000-00000000000a', 'intake');
insert into public.evaluations (clinic_id, patient_id, dept_id, template, assessor_id, status) values
  ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5200000-0000-0000-0000-000000000002', 'aud-pta', 'a3000000-0000-0000-0000-00000000000a', 'completed');
insert into public.devices (id, clinic_id, patient_id, type, side, maker, model) values
  ('de100000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'hearing-aid', 'Right', 'Phonak', 'Sky L90');
insert into public.fittings (clinic_id, patient_id, device_id, kind, source, bridge_ref) values
  ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'de100000-0000-0000-0000-000000000001', 'fine-tune', 'bridge', 'brg_1');

set local role authenticated;

-- Front desk: every patient's registration and episodes, no clinical records, cannot erase.
select public.tjs_as('a1000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 2, 'front desk sees every patient');
select public.tjs_assert((select count(*) from public.episodes) = 1, 'front desk sees where patients are');
select public.tjs_assert((select count(*) from public.evaluations) = 0, 'front desk sees no evaluations');
select public.tjs_assert((select count(*) from public.devices) = 0, 'front desk sees no devices');
insert into public.patients (clinic_id, case_code, status) values ('c1000000-0000-0000-0000-000000000001', 'SLT-26-012', 'registered');
select public.tjs_assert(true, 'front desk can register a patient');
insert into public.episodes (clinic_id, patient_id, dept_id, status, source) values
  ('c1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002', 'd5300000-0000-0000-0000-000000000003', 'waiting', 'intake');
select public.tjs_assert(true, 'front desk can send a patient to a department');
do $$ begin
  insert into public.evaluations (clinic_id, patient_id, dept_id, template) values ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'd5200000-0000-0000-0000-000000000002', 'aud-pta');
  raise exception 'FAILED: front desk wrote an evaluation';
exception when insufficient_privilege then raise notice 'ok - front desk cannot write clinical records';
end $$;
do $$ begin
  perform public.erase_patient('e2000000-0000-0000-0000-000000000002', 'test');
  raise exception 'FAILED: front desk erased a record';
exception when insufficient_privilege then raise notice 'ok - front desk cannot erase';
end $$;

-- Head of audiology: their department's patients only; cannot manage accounts or departments.
select public.tjs_as('a2000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 1, 'department head sees only their department''s patients');
select public.tjs_assert((select count(*) from public.devices) = 1 and (select count(*) from public.fittings) = 1, 'department head sees devices and fittings');
update public.staff set name = 'Renamed' where user_id = 'a4000000-0000-0000-0000-00000000000a';
select public.tjs_assert((select name from public.staff where user_id = 'a4000000-0000-0000-0000-00000000000a') = 'OT', 'department head cannot change accounts');
do $$ begin
  insert into public.departments (clinic_id, name, discipline) values ('c1000000-0000-0000-0000-000000000001', 'PT', 'pt');
  raise exception 'FAILED: department head added a department';
exception when insufficient_privilege then raise notice 'ok - only the organisation lead adds departments';
end $$;
do $$ begin
  perform public.erase_patient('e1000000-0000-0000-0000-000000000001', 'test');
  raise exception 'FAILED: department head erased a record';
exception when insufficient_privilege then raise notice 'ok - department head cannot erase';
end $$;

-- Clinicians: the audiologist sees their own patient; OT sees the one sent to OT only once allotted.
select public.tjs_as('a3000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 1 and (select count(*) from public.evaluations) = 1, 'audiologist sees their patient and evaluation');
select public.tjs_as('a4000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 0, 'OT sees no patient before allotment');
reset role;
update public.episodes set status = 'active', assigned_to = 'a4000000-0000-0000-0000-00000000000a' where patient_id = 'e2000000-0000-0000-0000-000000000002';
set local role authenticated;
select public.tjs_as('a4000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 1, 'OT sees the patient once allotted');

-- One open episode per patient per department.
reset role;
do $$ begin
  insert into public.episodes (clinic_id, patient_id, dept_id, status, source) values ('c1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002', 'd5300000-0000-0000-0000-000000000003', 'waiting', 'referral');
  raise exception 'FAILED: two open episodes in one department';
exception when unique_violation then raise notice 'ok - one open episode per department';
end $$;

-- Organisation lead: everything; erasure removes evaluations, devices, fittings and episodes.
set local role authenticated;
select public.tjs_as('a0000000-0000-0000-0000-00000000000a');
select public.tjs_assert((select count(*) from public.patients) = 3, 'organisation lead sees every patient');
select (public.erase_patient('e1000000-0000-0000-0000-000000000001', 'Erasure request')).id;
reset role;
select public.tjs_assert(not exists (select 1 from public.evaluations where patient_id = 'e1000000-0000-0000-0000-000000000001')
  and not exists (select 1 from public.fittings where patient_id = 'e1000000-0000-0000-0000-000000000001')
  and not exists (select 1 from public.episodes where patient_id = 'e1000000-0000-0000-0000-000000000001'), 'erasure removes department records too');

rollback;
\echo ALL DEPARTMENT TESTS PASSED
