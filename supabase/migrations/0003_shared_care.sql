-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
--
-- Shared care record (migration 0003), the same rule as js/logic.js recordDept / canEditRecord and js/sync.js:
-- everyone who may open a patient reads every department's clinical records for them; only the department that
-- owns a record (or the organisation lead) adds or changes it. The front desk still books and checks in sessions.

-- ---------------------------------------------------------------- who may open a record: care team or whole clinic

alter table public.clinics add column record_sharing text not null default 'team' check (record_sharing in ('team', 'clinic'));

-- Need-to-know as in 0002, plus "whole clinic": every department's clinicians and heads (students: only their cases).
create or replace function app.can_see_patient(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.patients p join public.staff s on s.user_id = auth.uid() and s.active and s.clinic_id = p.clinic_id
      join public.clinics c on c.id = p.clinic_id
    where p.id = pid and app.mfa_ok() and (
      (s.role = 'supervisor' and s.dept_id is null)
      or s.role = 'admin'
      or (c.record_sharing = 'clinic' and s.dept_id is not null and s.role <> 'student')
      or (s.role = 'supervisor' and exists (select 1 from public.episodes e where e.patient_id = p.id and e.dept_id = s.dept_id and e.status <> 'declined'))
      or (s.role = 'diagnostician' and (p.status = 'waiting' or p.assessed_by = s.user_id
          or exists (select 1 from public.episodes e where e.patient_id = p.id and e.dept_id = s.dept_id and e.status not in ('declined', 'discharged'))))
      or (s.role in ('therapist', 'student') and (p.assigned_to = s.user_id
          or exists (select 1 from public.episodes e where e.patient_id = p.id and e.dept_id = s.dept_id and e.assigned_to = s.user_id and e.status <> 'declined')))
      or exists (select 1 from public.appointments a where a.patient_id = p.id and a.cover_by = s.user_id)
      or exists (select 1 from public.appointments a join public.appointment_observers o on o.appointment_id = a.id
                 where a.patient_id = p.id and o.user_id = s.user_id and o.status <> 'declined')
    )
  )
$$;

-- ---------------------------------------------------------------- which department owns a record

alter table public.goals add column dept_id uuid references public.departments(id);
alter table public.session_logs add column dept_id uuid references public.departments(id);
alter table public.assessments add column dept_id uuid references public.departments(id);
alter table public.documents add column dept_id uuid references public.departments(id);

-- The clinic's department for a discipline (records from before departments belong to speech therapy or diagnostics).
create or replace function app.dept_for(cid uuid, disc text) returns uuid language sql stable security definer set search_path = public as $$
  select id from public.departments where clinic_id = cid and discipline = disc order by name limit 1
$$;

-- May the signed-in person add or change a record owned by this department?
create or replace function app.can_edit_dept(d uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and exists (
    select 1 from public.staff s where s.user_id = auth.uid() and s.active and (
      (s.role = 'supervisor' and s.dept_id is null)          -- organisation lead
      or (s.role <> 'admin' and (s.dept_id is null or d is null or s.dept_id = d))))
$$;

-- Covering a session, or co-treating it after accepting an invitation, lets that person work on it.
create or replace function app.works_on(appt uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.appointments a where a.id = appt and a.cover_by = auth.uid())
      or exists (select 1 from public.appointment_observers o where o.appointment_id = appt and o.user_id = auth.uid() and o.status = 'accepted')
$$;

grant execute on function app.dept_for(uuid, text), app.can_edit_dept(uuid), app.works_on(uuid) to authenticated;

-- ---------------------------------------------------------------- policies: read as before, write only your department's

do $$ declare t text; owner text; begin
  foreach t in array array['goals', 'assessments', 'documents', 'evaluations', 'devices'] loop
    owner := case t when 'goals' then 'coalesce(dept_id, app.dept_for(clinic_id, ''slp''))'
                    when 'assessments' then 'coalesce(dept_id, app.dept_for(clinic_id, ''slp-dx''))'
                    when 'devices' then 'coalesce(dept_id, app.dept_for(clinic_id, ''audiology''))'
                    else 'dept_id' end;
    execute format('drop policy %I_add on public.%I', t, t);
    execute format('drop policy %I_edit on public.%I', t, t);
    execute format('create policy %I_add on public.%I for insert to authenticated with check (clinic_id = app.my_clinic() and app.can_read_clinical(patient_id) and app.can_edit_dept(%s))', t, t, owner);
    execute format('create policy %I_edit on public.%I for update to authenticated using (app.can_read_clinical(patient_id) and app.can_edit_dept(%s)) with check (clinic_id = app.my_clinic() and app.can_edit_dept(%s))', t, t, owner, owner);
  end loop;
end $$;

-- A session log belongs to its session's department.
drop policy session_logs_add on public.session_logs;
drop policy session_logs_edit on public.session_logs;
create policy session_logs_add on public.session_logs for insert to authenticated with check (
  clinic_id = app.my_clinic() and app.can_read_clinical(patient_id) and (app.works_on(appointment_id) or app.can_edit_dept(
    coalesce(dept_id, (select coalesce(a.dept_id, app.dept_for(a.clinic_id, 'slp')) from public.appointments a where a.id = appointment_id), app.dept_for(clinic_id, 'slp')))));
create policy session_logs_edit on public.session_logs for update to authenticated using (
  app.can_read_clinical(patient_id) and (app.works_on(appointment_id) or app.can_edit_dept(
    coalesce(dept_id, (select coalesce(a.dept_id, app.dept_for(a.clinic_id, 'slp')) from public.appointments a where a.id = appointment_id), app.dept_for(clinic_id, 'slp')))))
  with check (clinic_id = app.my_clinic());

-- A fitting belongs to its device's department.
drop policy fittings_add on public.fittings;
drop policy fittings_edit on public.fittings;
create policy fittings_add on public.fittings for insert to authenticated with check (
  clinic_id = app.my_clinic() and app.can_read_clinical(patient_id)
  and app.can_edit_dept((select coalesce(d.dept_id, app.dept_for(d.clinic_id, 'audiology')) from public.devices d where d.id = device_id)));
create policy fittings_edit on public.fittings for update to authenticated using (
  app.can_read_clinical(patient_id) and app.can_edit_dept((select coalesce(d.dept_id, app.dept_for(d.clinic_id, 'audiology')) from public.devices d where d.id = device_id)))
  with check (clinic_id = app.my_clinic());

-- Sessions: their own department, the front desk (booking, check-in, payment), or whoever covers or co-treats.
drop policy appts_add on public.appointments;
drop policy appts_edit on public.appointments;
create policy appts_add on public.appointments for insert to authenticated with check (
  clinic_id = app.my_clinic() and app.can_see_patient(patient_id)
  and (app.my_role() = 'admin' or app.can_edit_dept(coalesce(dept_id, app.dept_for(clinic_id, 'slp')))));
create policy appts_edit on public.appointments for update to authenticated using (
  app.can_see_patient(patient_id) and (app.my_role() = 'admin' or app.works_on(id) or app.can_edit_dept(coalesce(dept_id, app.dept_for(clinic_id, 'slp')))))
  with check (clinic_id = app.my_clinic());

-- Withdrawing consent to treatment cancels every upcoming session, whichever department booked it.
create or replace function public.cancel_for_withdrawn_consent(pid uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; cc text; cid uuid;
begin
  if not app.can_see_patient(pid) then raise exception 'No access to this patient' using errcode = 'insufficient_privilege'; end if;
  update public.appointments set status = 'cancelled' where patient_id = pid and status = 'scheduled' and date >= current_date;
  get diagnostics n = row_count;
  select case_code, clinic_id into cc, cid from public.patients where id = pid;
  perform app.log('update', cid, cc, 'appointments', pid, n || ' upcoming sessions cancelled: consent to treatment withdrawn');
  return n;
end $$;
grant execute on function public.cancel_for_withdrawn_consent(uuid) to authenticated;
