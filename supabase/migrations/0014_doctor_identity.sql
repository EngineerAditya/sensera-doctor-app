-- ─────────────────────────────────────────────────────────────────────────────
-- Sensera doctor app — identity & clinics (migration 0014).
--
-- This is the FIRST doctor-side migration. It runs against the SAME Supabase
-- project as the patient app (patient migrations end at 0013). It is purely
-- additive — it touches none of the patient objects.
--
-- HOW TO APPLY:
--   1. Open the Supabase Dashboard → SQL Editor.
--   2. Paste this entire file into a new query.
--   3. Click Run.
--
-- FULLY IDEMPOTENT — safe to re-run. Enums/tables/indexes use IF NOT EXISTS;
-- triggers + policies are dropped before re-create; functions use CREATE OR
-- REPLACE. Conventions mirror the patient schema (0001–0013) letter-for-letter.
--
-- Role model: a uid is a DOCTOR iff it has a public.doctor_profiles row, and a
-- PATIENT iff it has a public.profiles row (one email = one role).
--
-- Reuses public.set_updated_at() (defined in patient migration 0001) and
-- public.delete_my_account() (0001) — the latter deletes the caller's
-- auth.users row, which cascades doctor_profiles + doctor_clinics below.
-- ─────────────────────────────────────────────────────────────────────────────

-- ─── Enums ───────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_type where typname = 'doctor_verification_status_enum') then
    create type public.doctor_verification_status_enum as enum
      ('pending', 'verified', 'rejected', 'suspended');
  end if;
end$$;

-- ─── doctor_profiles table ───────────────────────────────────────────────────
-- Keyed on auth.users.id (one profile per user, same shape as patient profiles).
-- verification_status is the gate Phase 1's has_doctor_access() will require —
-- collected now, enforced later. It can ONLY be flipped by the service role /
-- a future verify_doctor() RPC; a trigger pins it against client writes.
create table if not exists public.doctor_profiles (
  id uuid not null,
  full_name text not null,
  specialty text null,
  registration_number text null,   -- medical council / NMR registration ("license")
  council text null,               -- State Medical Council (India NMR seam; optional in MVP)
  mobile text null,                -- E.164
  verification_status public.doctor_verification_status_enum not null default 'pending',
  verified_at timestamp with time zone null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint doctor_profiles_pkey primary key (id),
  constraint doctor_profiles_id_fkey foreign key (id)
    references auth.users (id) on delete cascade
);

-- Lookup index for admin verification (NOT unique yet: self-entered numbers are
-- deduped during manual verification, which lands with Phase 1's verify_doctor).
create index if not exists doctor_profiles_registration_idx
  on public.doctor_profiles (registration_number)
  where registration_number is not null;

drop trigger if exists doctor_profiles_updated_at on public.doctor_profiles;
create trigger doctor_profiles_updated_at
  before update on public.doctor_profiles
  for each row execute function public.set_updated_at();

-- Pin verification_status (+ verified_at) against client writes. auth.uid() is
-- NULL under the service role, so the service role / verify_doctor() can still
-- flip it; an authenticated client can never self-verify.
create or replace function public.pin_doctor_verification()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null then
    new.verification_status := old.verification_status;
    new.verified_at := old.verified_at;
  end if;
  return new;
end;
$$;

drop trigger if exists doctor_profiles_pin_verification on public.doctor_profiles;
create trigger doctor_profiles_pin_verification
  before update on public.doctor_profiles
  for each row execute function public.pin_doctor_verification();

alter table public.doctor_profiles enable row level security;

drop policy if exists doctor_profiles_select_own on public.doctor_profiles;
create policy doctor_profiles_select_own
  on public.doctor_profiles for select
  using (auth.uid() = id);

-- Insert only your own row, and only as 'pending' — you cannot self-verify.
drop policy if exists doctor_profiles_insert_own on public.doctor_profiles;
create policy doctor_profiles_insert_own
  on public.doctor_profiles for insert
  with check (auth.uid() = id and verification_status = 'pending');

drop policy if exists doctor_profiles_update_own on public.doctor_profiles;
create policy doctor_profiles_update_own
  on public.doctor_profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- No DELETE policy: account deletion goes through delete_my_account() (0001),
-- which removes auth.users and cascades this row.

-- ─── doctor_clinics table ────────────────────────────────────────────────────
-- A doctor registers one or more clinics; exactly one is the default. The
-- default is the clinic a prescription is issued from unless the doctor picks
-- another at write time.
create table if not exists public.doctor_clinics (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  address text null,
  phone text null,
  is_default boolean not null default false,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

create index if not exists doctor_clinics_doctor_id_idx
  on public.doctor_clinics (doctor_id, created_at);

-- At most one default clinic per doctor (partial unique index).
create unique index if not exists doctor_clinics_one_default
  on public.doctor_clinics (doctor_id)
  where is_default;

drop trigger if exists doctor_clinics_updated_at on public.doctor_clinics;
create trigger doctor_clinics_updated_at
  before update on public.doctor_clinics
  for each row execute function public.set_updated_at();

alter table public.doctor_clinics enable row level security;

drop policy if exists doctor_clinics_select_own on public.doctor_clinics;
create policy doctor_clinics_select_own
  on public.doctor_clinics for select
  using (auth.uid() = doctor_id);

drop policy if exists doctor_clinics_insert_own on public.doctor_clinics;
create policy doctor_clinics_insert_own
  on public.doctor_clinics for insert
  with check (auth.uid() = doctor_id);

drop policy if exists doctor_clinics_update_own on public.doctor_clinics;
create policy doctor_clinics_update_own
  on public.doctor_clinics for update
  using (auth.uid() = doctor_id)
  with check (auth.uid() = doctor_id);

drop policy if exists doctor_clinics_delete_own on public.doctor_clinics;
create policy doctor_clinics_delete_own
  on public.doctor_clinics for delete
  using (auth.uid() = doctor_id);
