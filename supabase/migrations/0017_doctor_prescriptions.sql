-- ─────────────────────────────────────────────────────────────────────────────
-- Sensera doctor app — prescriptions (migration 0017).
--
-- Phase 2. The doctor's one WRITE into a patient's world: an immutable,
-- append-only prescription issued DURING an active consult session ("Rx-in-
-- session"). Two tables:
--   • prescriptions       — one issued Rx (the header + clinical free text +
--                           denormalised doctor/clinic/patient snapshot so the
--                           PDF stays valid forever, even after the session
--                           expires, the clinic is renamed, or the doctor
--                           deletes their account).
--   • prescription_items  — the prescribed lines, schema mirroring the patient
--                           `medications` table so the patient app can later
--                           "Add to my meds" as a 1:1 copy (opt-in).
--
-- Immutability: clients get SELECT only (no INSERT/UPDATE/DELETE policies); the
-- single writer is issue_prescription() (SECURITY DEFINER). A BEFORE UPDATE
-- trigger hard-blocks edits even by privileged roles. DELETE is left to RLS
-- (denied for clients) + FK cascade (so a patient deleting their account still
-- removes their copies). A content_hash pins the issued payload for integrity.
--
-- Reads are NOT consent-gated: an issued Rx is a permanent record that BOTH the
-- patient and the issuing doctor own forever, so SELECT is by patient_id OR
-- doctor_id = auth.uid() (not has_doctor_access, which expires with the session).
-- Only ISSUANCE is gated — on a verified doctor + a live session + a reg number.
--
-- FULLY IDEMPOTENT — safe to re-run. Conventions mirror 0014–0016.
-- ─────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto;   -- digest() for the content hash

-- ─── prescriptions table ─────────────────────────────────────────────────────
create table if not exists public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  -- The consult the Rx was written in (authorship anchor). SET NULL rather than
  -- cascade so the Rx survives if a session row is ever cleaned up.
  consult_session_id uuid null references public.consult_sessions (id) on delete set null,
  -- Patient OWNS their copy → cascade on patient account deletion.
  patient_id uuid not null references auth.users (id) on delete cascade,
  -- Doctor keeps theirs, but it survives doctor-account deletion (the snapshot
  -- below carries the legally-needed prescriber identity).
  doctor_id uuid null references auth.users (id) on delete set null,
  clinic_id uuid null references public.doctor_clinics (id) on delete set null,

  -- Prescriber snapshot (frozen at issue; what the PDF prints).
  doctor_name text not null,
  doctor_registration_number text null,
  doctor_council text null,
  doctor_specialty text null,
  clinic_name text null,
  clinic_address text null,
  clinic_phone text null,

  -- Patient snapshot (frozen at issue).
  patient_name text null,
  patient_dob date null,
  patient_gender public.gender_enum null,

  -- Clinical free text.
  diagnosis text null,
  advice text null,
  follow_up_on date null,

  -- Integrity + provenance.
  content_hash text not null,           -- sha256 hex of the canonical payload
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists prescriptions_doctor_idx
  on public.prescriptions (doctor_id, issued_at desc);
create index if not exists prescriptions_patient_idx
  on public.prescriptions (patient_id, issued_at desc);
create index if not exists prescriptions_session_idx
  on public.prescriptions (consult_session_id);

-- ─── prescription_items table ────────────────────────────────────────────────
-- Columns mirror public.medications so the patient app can copy an item straight
-- into a medication row (opt-in "Add to my meds"). form/schedule_type are text +
-- CHECK (not a shared enum) to keep this migration decoupled from the patient
-- schema; the allowed values match MedicationForm / ScheduleType exactly.
create table if not exists public.prescription_items (
  id uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions (id) on delete cascade,
  position int not null default 0,
  name text not null,
  dosage_amount numeric null,
  dosage_unit text null,
  form text not null default 'tablet'
    check (form in ('tablet', 'capsule', 'syrup', 'injection', 'drops', 'other')),
  schedule_type text not null default 'fixed'
    check (schedule_type in ('fixed', 'interval', 'prn')),
  times text[] not null default '{}',          -- 'HH:MM' 24h, for schedule_type='fixed'
  days_of_week int[] not null default '{}',    -- JS getDay(); [] = every day
  interval_hours int null,                     -- for schedule_type='interval'
  window_start text null,
  window_end text null,
  duration_days int null,                      -- course length; null = ongoing
  instructions text null                       -- sig / "after food" etc.
);

create index if not exists prescription_items_rx_idx
  on public.prescription_items (prescription_id, position);

-- ─── Immutability: block UPDATE on both tables (append-only) ──────────────────
create or replace function public.block_prescription_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Prescriptions are immutable and cannot be edited';
end;
$$;

drop trigger if exists prescriptions_no_update on public.prescriptions;
create trigger prescriptions_no_update
  before update on public.prescriptions
  for each row execute function public.block_prescription_mutation();

drop trigger if exists prescription_items_no_update on public.prescription_items;
create trigger prescription_items_no_update
  before update on public.prescription_items
  for each row execute function public.block_prescription_mutation();

-- ─── RLS: SELECT only, for the patient OR the issuing doctor ──────────────────
alter table public.prescriptions enable row level security;
alter table public.prescription_items enable row level security;

drop policy if exists prescriptions_select_own on public.prescriptions;
create policy prescriptions_select_own on public.prescriptions for select
  using (auth.uid() = patient_id or auth.uid() = doctor_id);

drop policy if exists prescription_items_select_own on public.prescription_items;
create policy prescription_items_select_own on public.prescription_items for select
  using (exists (
    select 1 from public.prescriptions p
    where p.id = prescription_id
      and (auth.uid() = p.patient_id or auth.uid() = p.doctor_id)));

-- No INSERT/UPDATE/DELETE policies: all writes go through issue_prescription();
-- the UPDATE trigger above is belt-and-suspenders against privileged edits.

-- ─── issue_prescription(): the gated write ───────────────────────────────────
-- Gate: caller is a VERIFIED doctor with a registration number, the session is
-- the caller's and currently LIVE, and at least one named item is supplied. The
-- prescriber/patient snapshot is taken from doctor_profiles + doctor_clinics +
-- the session's identity snapshot. p_items is a JSON array of item objects shaped
-- like the medications model (name, dosageAmount, dosageUnit, form, scheduleType,
-- times[], daysOfWeek[], intervalHours, windowStart, windowEnd, durationDays,
-- instructions).
create or replace function public.issue_prescription(
  p_session_id uuid,
  p_items jsonb,
  p_diagnosis text default null,
  p_advice text default null,
  p_follow_up_on date default null)
returns table (prescription_id uuid, issued_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  v_doc public.doctor_profiles%rowtype;
  v_session public.consult_sessions%rowtype;
  v_clinic public.doctor_clinics%rowtype;
  v_rx_id uuid;
  v_issued timestamptz := now();
  v_hash text;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  -- Caller must be a verified doctor. We read the verified_* SNAPSHOT (frozen by
  -- verify_doctor at approve time), never the live, client-editable columns, so a
  -- doctor cannot prescribe under a license/name that was never reviewed.
  select * into v_doc from public.doctor_profiles where id = uid;
  if not found then raise exception 'Only doctors can issue prescriptions'; end if;
  if v_doc.verification_status <> 'verified' then
    raise exception 'Your account must be verified to issue prescriptions';
  end if;
  if coalesce(trim(v_doc.verified_registration_number), '') = '' then
    raise exception 'Your verified registration number is missing — please re-verify';
  end if;

  -- Session must be the caller's and currently live.
  select * into v_session from public.consult_sessions
    where id = p_session_id and doctor_id = uid;
  if not found then raise exception 'Session not found or not yours'; end if;
  if v_session.status <> 'active'
     or v_session.valid_from is null or v_session.valid_until is null
     or now() < v_session.valid_from or now() >= v_session.valid_until then
    raise exception 'The consultation session is not active';
  end if;

  -- At least one named item.
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one medicine';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where coalesce(trim(e->>'name'), '') = '') then
    raise exception 'Every medicine needs a name';
  end if;
  -- An interval-scheduled line is meaningless without a positive interval, and
  -- the record is immutable — reject it rather than freezing an un-actionable line.
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where coalesce(nullif(e->>'scheduleType', ''), 'fixed') = 'interval'
      and coalesce(nullif(e->>'intervalHours', '')::int, 0) <= 0) then
    raise exception 'Interval medicines need a positive interval (hours)';
  end if;

  -- Clinic snapshot (the session's clinic, if any).
  if v_session.clinic_id is not null then
    select * into v_clinic from public.doctor_clinics where id = v_session.clinic_id;
  end if;

  v_hash := encode(digest(
    concat_ws('|',
      uid::text, v_session.patient_id::text, p_session_id::text,
      coalesce(v_doc.verified_registration_number, ''),
      coalesce(p_diagnosis, ''), coalesce(p_advice, ''),
      coalesce(p_follow_up_on::text, ''), p_items::text, v_issued::text),
    'sha256'), 'hex');

  insert into public.prescriptions (
    consult_session_id, patient_id, doctor_id, clinic_id,
    doctor_name, doctor_registration_number, doctor_council, doctor_specialty,
    clinic_name, clinic_address, clinic_phone,
    patient_name, patient_dob, patient_gender,
    diagnosis, advice, follow_up_on,
    content_hash, issued_at)
  values (
    p_session_id, v_session.patient_id, uid, v_session.clinic_id,
    v_doc.verified_full_name, v_doc.verified_registration_number, v_doc.verified_council, v_doc.specialty,
    v_clinic.name, v_clinic.address, v_clinic.phone,
    v_session.patient_name, v_session.patient_dob, v_session.patient_gender,
    nullif(trim(coalesce(p_diagnosis, '')), ''),
    nullif(trim(coalesce(p_advice, '')), ''),
    p_follow_up_on,
    v_hash, v_issued)
  returning id into v_rx_id;

  insert into public.prescription_items (
    prescription_id, position, name, dosage_amount, dosage_unit, form,
    schedule_type, times, days_of_week, interval_hours, window_start,
    window_end, duration_days, instructions)
  select
    v_rx_id,
    (ord - 1)::int,
    trim(e->>'name'),
    nullif(e->>'dosageAmount', '')::numeric,
    nullif(trim(coalesce(e->>'dosageUnit', '')), ''),
    coalesce(nullif(e->>'form', ''), 'tablet'),
    coalesce(nullif(e->>'scheduleType', ''), 'fixed'),
    coalesce(array(select jsonb_array_elements_text(coalesce(e->'times', '[]'::jsonb))), '{}'),
    coalesce(array(select jsonb_array_elements_text(coalesce(e->'daysOfWeek', '[]'::jsonb))::int), '{}'),
    nullif(e->>'intervalHours', '')::int,
    nullif(trim(coalesce(e->>'windowStart', '')), ''),
    nullif(trim(coalesce(e->>'windowEnd', '')), ''),
    nullif(e->>'durationDays', '')::int,
    nullif(trim(coalesce(e->>'instructions', '')), '')
  from jsonb_array_elements(p_items) with ordinality as t(e, ord);

  return query select v_rx_id, v_issued;
end; $$;
revoke all on function public.issue_prescription(uuid, jsonb, text, text, date) from public;
grant execute on function public.issue_prescription(uuid, jsonb, text, text, date) to authenticated;
