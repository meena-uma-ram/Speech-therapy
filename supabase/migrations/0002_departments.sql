-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Copyright (C) 2026 Meenakshi Ramesh. Additional terms under AGPL section 7 (author credit): see NOTICE.
--
-- Departments, the front desk, evaluations for every discipline, and hearing devices.
-- Mirrors the app's rules in js/logic.js (canSeePatient, pathways) and js/sync.js (canRead, checkWrite):
-- * A supervisor without a department leads the organisation; with one, they head that department.
-- * The front desk (role 'admin') sees every patient's registration, departments and consent, never clinical records.
--   Clinical detail that used to sit in patients.details_enc moves to patients.clinical_enc for that reason.
-- * A patient can be open in several departments at once (episodes); department staff see the patients their
--   department holds; clinicians see the episodes allotted to them.

-- ---------------------------------------------------------------- departments and staff

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  name text not null,
  code text not null default '',
  discipline text not null check (discipline in ('slp-dx', 'slp', 'audiology', 'ot', 'pt', 'avt', 'bt', 'medical')),
  specialty text not null default '',
  active boolean not null default true,
  unique (clinic_id, name)
);
create index on public.departments (clinic_id);

alter table public.staff drop constraint staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('supervisor', 'therapist', 'student', 'diagnostician', 'admin'));
alter table public.staff add column dept_id uuid references public.departments(id);

-- Registered with a department but not (yet) in the speech pathway.
alter table public.patients drop constraint patients_status_check;
alter table public.patients add constraint patients_status_check check (status in ('registered', 'waiting', 'referred', 'active', 'discharged'));
alter table public.patients add column clinical_enc bytea;          -- diagnosis and notes: clinical team only

-- ---------------------------------------------------------------- episodes and referrals between departments

create table public.episodes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  dept_id uuid not null references public.departments(id),
  status text not null check (status in ('referred', 'waiting', 'active', 'discharged', 'declined')),
  assigned_to uuid references public.staff(user_id),
  source text not null check (source in ('intake', 'referral', 'direct')),
  referral_id uuid,
  priority text not null default 'Routine' check (priority in ('Routine', 'Soon', 'Urgent')),
  opened_at date not null default current_date,
  closed_at date,
  reason_enc bytea
);
create index on public.episodes (patient_id);
create index on public.episodes (dept_id, status);
create index on public.episodes (assigned_to);
-- One open episode per patient per department.
create unique index episodes_one_open on public.episodes (patient_id, dept_id) where status in ('referred', 'waiting', 'active');

alter table public.referrals drop constraint referrals_status_check;
alter table public.referrals add constraint referrals_status_check check (status in ('pending', 'allotted', 'accepted', 'declined'));
alter table public.referrals add column from_dept_id uuid references public.departments(id);
alter table public.referrals add column to_dept_id uuid references public.departments(id);
alter table public.referrals add column source text check (source in ('intake', 'referral', 'direct'));
alter table public.referrals add column responded_by uuid references public.staff(user_id);
alter table public.referrals add column responded_at date;
alter table public.referrals add column response_enc bytea;          -- reason for declining

-- A department session belongs to its clinician, not the patient's speech therapist.
alter table public.appointments add column clinician_id uuid references public.staff(user_id);
alter table public.appointments add column dept_id uuid references public.departments(id);

-- ---------------------------------------------------------------- evaluations, devices, fittings

create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  dept_id uuid not null references public.departments(id),
  template text not null,                         -- js/logic.js TEMPLATES key, e.g. 'aud-pta'
  assessor_id uuid references public.staff(user_id),
  date date not null default current_date,
  status text not null default 'draft' check (status in ('draft', 'completed')),
  content_enc bytea                               -- the form's answers, audiogram included
);
create index on public.evaluations (patient_id);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  dept_id uuid references public.departments(id),
  type text not null check (type in ('hearing-aid', 'ci', 'abi', 'bone-anchored', 'remote-mic')),
  side text not null default '' check (side in ('', 'Right', 'Left', 'Both')),
  maker text not null default '',
  model text not null default '',
  serial_hash text,                               -- HMAC of the serial, so fitting-PC sessions can be matched
  fitted_at date,
  warranty_to date,
  status text not null default 'active' check (status in ('active', 'spare', 'repair', 'lost', 'returned', 'explanted')),
  details_enc bytea                               -- serial, firmware, programs, notes
);
create index on public.devices (patient_id);
create index on public.devices (clinic_id, serial_hash);

create table public.fittings (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  at date not null default current_date,
  kind text not null check (kind in ('fit', 'fine-tune', 'rem', 'activation', 'mapping', 'check', 'repair')),
  by_id uuid references public.staff(user_id),
  source text not null default 'manual' check (source in ('manual', 'bridge')),
  bridge_ref text,
  content_enc bytea,                              -- notes; electrode T/C levels and impedances
  unique (clinic_id, device_id, bridge_ref)
);
create index on public.fittings (device_id);

-- ---------------------------------------------------------------- helpers

create or replace function app.my_dept() returns uuid language sql stable security definer set search_path = public as $$
  select dept_id from public.staff where user_id = auth.uid() and active
$$;
create or replace function app.is_org_lead() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and active and role = 'supervisor' and dept_id is null)
$$;

-- Need-to-know, the same rule as js/logic.js canSeePatient (with episodes) and js/sync.js grants.
create or replace function app.can_see_patient(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.patients p join public.staff s on s.user_id = auth.uid() and s.active and s.clinic_id = p.clinic_id
    where p.id = pid and app.mfa_ok() and (
      (s.role = 'supervisor' and s.dept_id is null)
      or s.role = 'admin'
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

-- Clinical records: everyone who can see the patient except the front desk.
create or replace function app.can_read_clinical(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.can_see_patient(pid) and coalesce(app.my_role(), '') <> 'admin'
$$;

-- ---------------------------------------------------------------- erasure: organisation lead only

create or replace function public.erase_patient(pid uuid, why text, is_test boolean default false)
returns public.deletion_receipts language plpgsql security definer set search_path = public as $$
declare p public.patients; counts jsonb; rid text; rec public.deletion_receipts; had_key boolean; caller text;
begin
  select * into p from public.patients where id = pid;
  if p.id is null then raise exception 'No such patient'; end if;
  caller := coalesce((select name from public.staff where user_id = auth.uid()), 'Automatic retention rule');
  if auth.uid() is not null and not (app.is_org_lead() and app.my_clinic() = p.clinic_id and app.mfa_ok()) then
    raise exception 'Only the organisation lead can erase records' using errcode = 'insufficient_privilege';
  end if;
  counts := jsonb_build_object(
    'appointments', (select count(*) from public.appointments where patient_id = pid),
    'session_logs', (select count(*) from public.session_logs where patient_id = pid),
    'documents', (select count(*) from public.documents where patient_id = pid),
    'evaluations', (select count(*) from public.evaluations where patient_id = pid),
    'devices', (select count(*) from public.devices where patient_id = pid),
    'episodes', (select count(*) from public.episodes where patient_id = pid),
    'consent_entries', (select count(*) from public.consent_entries where patient_id = pid));
  perform set_config('tjs.erasing', 'on', true);
  delete from public.consent_entries where patient_id = pid;
  delete from public.patients where id = pid;                       -- cascades to linked records
  perform set_config('tjs.erasing', 'off', true);
  delete from keys.patient_keys where patient_id = pid returning true into had_key;
  rid := 'DR-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));
  insert into public.deletion_receipts (id, clinic_id, record_id, case_code, erased_by, reason, destroyed, key_destroyed, is_test)
  values (rid, p.clinic_id, pid, p.case_code, caller, why, counts,
          case when had_key then 'Key destroyed. Backups hold only ciphertext; key-table backups that held this key age out by the documented date'
               else 'No key existed' end, is_test)
  returning * into rec;
  perform app.log('erase', p.clinic_id, p.case_code, 'patients', pid, 'receipt ' || rid);
  return rec;
end $$;

-- ---------------------------------------------------------------- row-level security

alter table public.departments enable row level security;
alter table public.episodes enable row level security;
alter table public.evaluations enable row level security;
alter table public.devices enable row level security;
alter table public.fittings enable row level security;

create policy depts_read on public.departments for select to authenticated using (clinic_id = app.my_clinic());
create policy depts_lead_ins on public.departments for insert to authenticated with check (clinic_id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());
create policy depts_lead_upd on public.departments for update to authenticated using (clinic_id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());

-- Accounts and clinic settings belong to the organisation lead, not to department heads.
drop policy clinic_lead on public.clinics;
create policy clinic_lead on public.clinics for update to authenticated using (id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());
drop policy staff_lead_ins on public.staff;
drop policy staff_lead_upd on public.staff;
create policy staff_lead_ins on public.staff for insert to authenticated with check (clinic_id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());
create policy staff_lead_upd on public.staff for update to authenticated using (clinic_id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());
drop policy audit_lead on public.audit_log;
drop policy receipts_lead on public.deletion_receipts;
create policy audit_lead on public.audit_log for select to authenticated using (clinic_id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());
create policy receipts_lead on public.deletion_receipts for select to authenticated using (clinic_id = app.my_clinic() and app.is_org_lead() and app.mfa_ok());

-- Anyone at the clinic but a student may register a patient (front desk, or a clinician the patient comes to
-- directly); clinicians only for themselves or unassigned.
drop policy patients_add on public.patients;
create policy patients_add on public.patients for insert to authenticated with check (
  clinic_id = app.my_clinic() and app.mfa_ok() and coalesce(app.my_role(), '') <> 'student' and (
    app.my_role() in ('supervisor', 'diagnostician', 'admin') or assigned_to is null or assigned_to = auth.uid()));

-- Clinical tables: no front desk.
do $$ declare t text; begin
  foreach t in array array['assessments', 'goals', 'session_logs', 'documents', 'report_links', 'reminders_sent'] loop
    execute format('drop policy %I_read on public.%I', t, t);
    execute format('drop policy %I_add on public.%I', t, t);
    execute format('drop policy %I_edit on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (app.can_read_clinical(patient_id))', t, t);
    execute format('create policy %I_add on public.%I for insert to authenticated with check (clinic_id = app.my_clinic() and app.can_read_clinical(patient_id))', t, t);
    execute format('create policy %I_edit on public.%I for update to authenticated using (app.can_read_clinical(patient_id)) with check (clinic_id = app.my_clinic())', t, t);
  end loop;
  foreach t in array array['evaluations', 'devices', 'fittings'] loop
    execute format('create policy %I_read on public.%I for select to authenticated using (app.can_read_clinical(patient_id))', t, t);
    execute format('create policy %I_add on public.%I for insert to authenticated with check (clinic_id = app.my_clinic() and app.can_read_clinical(patient_id))', t, t);
    execute format('create policy %I_edit on public.%I for update to authenticated using (app.can_read_clinical(patient_id)) with check (clinic_id = app.my_clinic())', t, t);
  end loop;
end $$;

-- Episodes: where the patient is in the clinic. The front desk sees and opens them; a referral opens one in another
-- department, which its head (or the organisation lead) answers.
create policy episodes_read on public.episodes for select to authenticated using (app.can_see_patient(patient_id));
create policy episodes_add on public.episodes for insert to authenticated with check (clinic_id = app.my_clinic() and app.can_see_patient(patient_id));
create policy episodes_edit on public.episodes for update to authenticated using (app.can_see_patient(patient_id)) with check (clinic_id = app.my_clinic());

-- A department session can be read by its own clinician too.
drop policy appts_read on public.appointments;
create policy appts_read on public.appointments for select to authenticated using (
  app.can_see_patient(patient_id) or ((cover_by = auth.uid() or clinician_id = auth.uid()) and app.mfa_ok()));

grant execute on function app.my_dept(), app.is_org_lead(), app.can_read_clinical(uuid) to authenticated;
grant select, insert, update on public.departments, public.episodes, public.evaluations, public.devices, public.fittings to authenticated;
