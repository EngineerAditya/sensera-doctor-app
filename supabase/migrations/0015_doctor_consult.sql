-- ─────────────────────────────────────────────────────────────────────────────
-- Sensera doctor app — consent/session spine + doctor read access (migration 0015).
--
-- Phase 1. Additive against the shared project (patient 0001–0013, doctor 0014
-- untouched). Implements the PATIENT-INITIATED OTP session model:
--   1. Patient calls create_consult_session() → gets a 6-digit code (10-min TTL).
--   2. Patient reads the code to the doctor.
--   3. Doctor calls redeem_consult_session(code, clinic) → a 1-hour, revocable,
--      clinic-tagged read session (consult_sessions row, status='active').
--   4. has_doctor_access() gates additive *_select_doctor RLS policies, so the
--      doctor can read that one patient's PHR only while the session is live.
--
-- Clinic segregation: every session carries clinic_id (the doctor's clinic at
-- redeem time), so the doctor app can filter "patients seen at clinic X".
--
-- FULLY IDEMPOTENT. Conventions mirror 0003 (has_family_access) + 0014.
-- ─────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto;   -- digest() for OTP hashing (Supabase: schema extensions)

-- ─── Enum ────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_type where typname = 'consult_session_status_enum') then
    create type public.consult_session_status_enum as enum
      ('pending', 'active', 'revoked', 'expired', 'completed');
  end if;
end$$;

-- ─── consult_sessions table ──────────────────────────────────────────────────
-- One row per consent handshake. The OTP is stored only as a salted-free sha256
-- hash with a short TTL and is cleared on redeem (single-use). The 1-hour read
-- window is valid_from..valid_until; expiry/revocation take effect immediately
-- because has_doctor_access() checks status + window on every query.
create table if not exists public.consult_sessions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users (id) on delete cascade,
  doctor_id uuid null references auth.users (id) on delete cascade,        -- set at redeem
  clinic_id uuid null references public.doctor_clinics (id) on delete set null, -- doctor's clinic context
  status public.consult_session_status_enum not null default 'pending',
  otp_hash text null,                       -- sha256 hex of the 6-digit code; cleared on redeem
  otp_expires_at timestamptz null,          -- short TTL for the code itself
  data_categories text[] not null default array['profile','medications','vitals','documents'],
  -- Patient identity snapshot captured at redeem time so the doctor's per-clinic
  -- consultation LOG stays meaningful after the read window closes (the live
  -- profile RPC is gated by has_doctor_access, which is false once expired).
  patient_name text null,
  patient_dob date null,
  patient_gender public.gender_enum null,
  valid_from timestamptz null,              -- set at redeem
  valid_until timestamptz null,             -- set at redeem (now()+1h); extendable
  created_at timestamptz not null default now(),
  redeemed_at timestamptz null,
  revoked_at timestamptz null,
  ended_at timestamptz null
);

create index if not exists consult_sessions_patient_idx
  on public.consult_sessions (patient_id, created_at desc);
create index if not exists consult_sessions_doctor_idx
  on public.consult_sessions (doctor_id, created_at desc);
create index if not exists consult_sessions_clinic_idx
  on public.consult_sessions (clinic_id, created_at desc);
create index if not exists consult_sessions_otp_idx
  on public.consult_sessions (otp_hash) where status = 'pending';

alter table public.consult_sessions enable row level security;

-- Each party reads their OWN sessions. Pending sessions have doctor_id NULL, so a
-- doctor can't enumerate them — redeem happens through a SECURITY DEFINER RPC by
-- OTP, never a select. No client insert/update/delete: all mutation via RPCs.
drop policy if exists consult_sessions_select_patient on public.consult_sessions;
create policy consult_sessions_select_patient on public.consult_sessions for select
  using (auth.uid() = patient_id);

drop policy if exists consult_sessions_select_doctor on public.consult_sessions;
create policy consult_sessions_select_doctor on public.consult_sessions for select
  using (auth.uid() = doctor_id);

-- ─── has_doctor_access(): the gate (time-boxed analog of has_family_access) ───
create or replace function public.has_doctor_access(p_patient uuid, p_category text default 'documents')
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.consult_sessions s
    where s.patient_id = p_patient
      and s.doctor_id  = auth.uid()
      and s.status = 'active'
      and now() >= s.valid_from
      and now() <  s.valid_until
      and p_category = any(s.data_categories)
  );
$$;
revoke all on function public.has_doctor_access(uuid, text) from public;
grant execute on function public.has_doctor_access(uuid, text) to authenticated;

-- ─── create_consult_session(): PATIENT generates a share code ────────────────
create or replace function public.create_consult_session(
  p_data_categories text[] default array['profile','medications','vitals','documents'])
returns table (session_id uuid, otp text, otp_expires_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  v_otp text;
  v_id uuid;
  v_exp timestamptz := now() + interval '10 minutes';
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.profiles where id = uid) then
    raise exception 'Only patients can share records';
  end if;
  -- One live code at a time: expire any prior pending codes for this patient.
  update public.consult_sessions set status = 'expired'
    where patient_id = uid and status = 'pending';
  v_otp := lpad((floor(random() * 1000000))::int::text, 6, '0');
  insert into public.consult_sessions
    (patient_id, status, otp_hash, otp_expires_at, data_categories)
  values
    (uid, 'pending', encode(digest(v_otp, 'sha256'), 'hex'), v_exp,
     coalesce(p_data_categories, array['profile','medications','vitals','documents']))
  returning id into v_id;
  return query select v_id, v_otp, v_exp;
end; $$;
revoke all on function public.create_consult_session(text[]) from public;
grant execute on function public.create_consult_session(text[]) to authenticated;

-- ─── redeem_consult_session(): DOCTOR enters the code (+ picks a clinic) ──────
create or replace function public.redeem_consult_session(p_otp text, p_clinic_id uuid)
returns table (session_id uuid, patient_id uuid, valid_until timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  v_session public.consult_sessions%rowtype;
  v_until timestamptz := now() + interval '60 minutes';
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  -- Must be a registered doctor. (verification_status gate is added in a later
  -- migration — collect-now-gate-later; for now any doctor_profiles row passes.)
  if not exists (select 1 from public.doctor_profiles where id = uid) then
    raise exception 'Only doctors can redeem a code';
  end if;
  if p_clinic_id is not null and not exists (
       select 1 from public.doctor_clinics where id = p_clinic_id and doctor_id = uid) then
    raise exception 'That clinic is not yours';
  end if;

  select * into v_session from public.consult_sessions
    where otp_hash = encode(digest(p_otp, 'sha256'), 'hex')
      and status = 'pending'
      and otp_expires_at > now()
    limit 1;
  if not found then raise exception 'Invalid or expired code'; end if;
  if v_session.patient_id = uid then raise exception 'You cannot consult yourself'; end if;

  update public.consult_sessions s set
    doctor_id      = uid,
    clinic_id      = p_clinic_id,
    status         = 'active',
    otp_hash       = null,
    otp_expires_at = null,
    valid_from     = now(),
    valid_until    = v_until,
    redeemed_at    = now(),
    patient_name   = p.name,
    patient_dob    = p.date_of_birth,
    patient_gender = p.gender
  from public.profiles p
  where s.id = v_session.id and p.id = v_session.patient_id;

  return query select v_session.id, v_session.patient_id, v_until;
end; $$;
revoke all on function public.redeem_consult_session(text, uuid) from public;
grant execute on function public.redeem_consult_session(text, uuid) to authenticated;

-- ─── revoke_consult_session(): either party ends it immediately ──────────────
create or replace function public.revoke_consult_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); affected int;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  update public.consult_sessions
     set status = 'revoked', revoked_at = now(), ended_at = now()
   where id = p_session_id
     and status in ('active', 'pending')
     and (patient_id = uid or doctor_id = uid);
  get diagnostics affected = row_count;
  if affected = 0 then raise exception 'Session not found or not yours'; end if;
end; $$;
revoke all on function public.revoke_consult_session(uuid) from public;
grant execute on function public.revoke_consult_session(uuid) to authenticated;

-- ─── extend_consult_session(): either party extends the live window ──────────
create or replace function public.extend_consult_session(p_session_id uuid, p_minutes int default 60)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_until timestamptz;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  -- Only a still-LIVE window may be extended; a lapsed window must be re-initiated
  -- with a fresh OTP rather than silently revived (status never auto-flips to
  -- 'expired', so the time check is load-bearing here).
  update public.consult_sessions
     set valid_until = now() + make_interval(mins => greatest(5, least(p_minutes, 120)))
   where id = p_session_id and status = 'active'
     and valid_until is not null and now() < valid_until
     and (patient_id = uid or doctor_id = uid)
  returning valid_until into v_until;
  if v_until is null then raise exception 'Session not found or no longer active'; end if;
  return v_until;
end; $$;
revoke all on function public.extend_consult_session(uuid, int) from public;
grant execute on function public.extend_consult_session(uuid, int) to authenticated;

-- ─── get_consult_profile(): column-whitelisted patient profile for the doctor ─
-- Mobile is intentionally withheld (patient is in front of the doctor); allergies
-- + gender ARE included (clinically needed; the family RPC omits them).
create or replace function public.get_consult_profile(p_patient uuid)
returns table (
  name text,
  gender public.gender_enum,
  blood_group public.blood_group_enum,
  date_of_birth date,
  allergies text[]
)
language sql stable security definer set search_path = public as $$
  select p.name, p.gender, p.blood_group, p.date_of_birth, coalesce(p.allergies, '{}')
  from public.profiles p
  where p.id = p_patient and public.has_doctor_access(p_patient, 'profile');
$$;
revoke all on function public.get_consult_profile(uuid) from public;
grant execute on function public.get_consult_profile(uuid) to authenticated;

-- ─── get_consult_session_view(): PATIENT sees who is viewing their records ────
-- The patient owns the session row (RLS) but cannot read doctor_profiles /
-- doctor_clinics directly; this whitelisted view returns the doctor's display
-- name + clinic for their own session so the patient app can show
-- "Dr. X at Clinic Y is viewing your records".
create or replace function public.get_consult_session_view(p_session_id uuid)
returns table (
  status public.consult_session_status_enum,
  valid_until timestamptz,
  doctor_name text,
  clinic_name text
)
language sql stable security definer set search_path = public as $$
  select s.status, s.valid_until, d.full_name, c.name
  from public.consult_sessions s
  left join public.doctor_profiles d on d.id = s.doctor_id
  left join public.doctor_clinics c on c.id = s.clinic_id
  where s.id = p_session_id and s.patient_id = auth.uid();
$$;
revoke all on function public.get_consult_session_view(uuid) from public;
grant execute on function public.get_consult_session_view(uuid) to authenticated;

-- ─── match_patient_chunks(): consent-gated, patient-scoped semantic search ────
-- The cross-patient-leak fix: a hard `d.user_id = p_patient` filter inside a
-- SECURITY DEFINER fn. The patient app's match_document_chunks (INVOKER, no
-- patient filter) is left untouched and is NOT reused for doctors.
create or replace function public.match_patient_chunks(
  p_patient uuid, query_embedding vector(1024), match_count int default 20)
returns table (
  document_id uuid, content text, page int, similarity double precision,
  doc_label text, doc_created_at timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public.has_doctor_access(p_patient, 'documents') then
    raise exception 'No active consent for documents';
  end if;
  return query
    select dc.document_id, dc.content, dc.page,
           1 - (dc.embedding <=> query_embedding) as similarity,
           d.label, d.created_at
    from public.document_chunks dc
    join public.documents d on d.id = dc.document_id
    where d.user_id = p_patient
      and dc.embedding is not null
    order by dc.embedding <=> query_embedding
    limit greatest(1, least(match_count, 50));
end; $$;
revoke all on function public.match_patient_chunks(uuid, vector, int) from public;
grant execute on function public.match_patient_chunks(uuid, vector, int) to authenticated;

-- ─── Additive *_select_doctor RLS policies (OR-ed onto own/shared) ───────────
-- These never weaken patient or family access; they only add a consent-gated
-- read path for the doctor. document_chunks gets NO broad policy (semantic
-- search is the patient-scoped RPC above).
drop policy if exists meds_select_doctor on public.medications;
create policy meds_select_doctor on public.medications for select
  using (public.has_doctor_access(user_id, 'medications'));

drop policy if exists doses_select_doctor on public.medication_doses;
create policy doses_select_doctor on public.medication_doses for select
  using (public.has_doctor_access(user_id, 'medications'));

drop policy if exists vitals_select_doctor on public.vitals;
create policy vitals_select_doctor on public.vitals for select
  using (public.has_doctor_access(user_id, 'vitals'));

drop policy if exists custom_vitals_select_doctor on public.custom_vitals_definitions;
create policy custom_vitals_select_doctor on public.custom_vitals_definitions for select
  using (public.has_doctor_access(patient_id, 'vitals'));

drop policy if exists docs_select_doctor on public.documents;
create policy docs_select_doctor on public.documents for select
  using (public.has_doctor_access(user_id, 'documents'));

drop policy if exists extractions_select_doctor on public.document_extractions;
create policy extractions_select_doctor on public.document_extractions for select
  using (exists (
    select 1 from public.documents d
    where d.id = document_id and public.has_doctor_access(d.user_id, 'documents')));

drop policy if exists summaries_select_doctor on public.document_summaries;
create policy summaries_select_doctor on public.document_summaries for select
  using (exists (
    select 1 from public.documents d
    where d.id = document_id and public.has_doctor_access(d.user_id, 'documents')));
