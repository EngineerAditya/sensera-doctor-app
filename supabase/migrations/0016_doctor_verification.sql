-- ─────────────────────────────────────────────────────────────────────────────
-- Sensera doctor app — doctor verification flow (migration 0016).
--
-- Phase 2 precondition. Prescriptions (0017) may only be ISSUED by a verified
-- doctor, so this migration adds the path by which a doctor becomes verified:
--   1. Doctor calls submit_doctor_verification() → status stays 'pending' but
--      verification_submitted_at is stamped == "submitted, awaiting review".
--   2. An admin (service role) calls verify_doctor(id, approve) → 'verified' or
--      'rejected' (with a reason the doctor can see and resubmit against).
--
-- We deliberately do NOT add an 'in_review' enum value: a new enum literal can't
-- be used in the same transaction it's created in (and this file is meant to be
-- pasted-and-run whole), so "under review" is modelled as
-- (verification_status = 'pending' AND verification_submitted_at IS NOT NULL).
--
-- verification_status was already pinned against client writes by 0014's trigger.
-- This migration REPLACES that trigger so the two SECURITY DEFINER RPCs below can
-- flip the verification columns via a transaction-local GUC, while a plain client
-- UPDATE still cannot. An end user can never self-verify.
--
-- FULLY IDEMPOTENT — safe to re-run. Conventions mirror 0014 + 0015.
-- ─────────────────────────────────────────────────────────────────────────────

-- ─── New verification columns on doctor_profiles ─────────────────────────────
-- verified_* snapshot the identity an admin actually REVIEWED, frozen at approve
-- time. issue_prescription() (0017) stamps prescriptions from these, NOT from the
-- live, client-editable registration_number/full_name/council — otherwise a
-- verified doctor could swap their license/name after approval and prescribe
-- under a never-reviewed identity.
alter table public.doctor_profiles
  add column if not exists verification_submitted_at timestamptz null,
  add column if not exists verification_rejection_reason text null,
  add column if not exists verified_registration_number text null,
  add column if not exists verified_full_name text null,
  add column if not exists verified_council text null;

-- ─── Pin trigger v2: pin ALL verification columns against client writes ───────
-- auth.uid() is NULL under the service role, so the service role / verify_doctor()
-- can always write. An authenticated client can write the verification columns
-- ONLY when the transaction-local GUC 'sensera.allow_verify_write' is 'on', which
-- only the two RPCs below set (set_config(..., true) = transaction-scoped). A
-- direct client UPDATE never sets it, so it stays pinned.
create or replace function public.pin_doctor_verification()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('sensera.allow_verify_write', true), '') <> 'on' then
    -- A client can never write any verification column directly.
    new.verification_status            := old.verification_status;
    new.verified_at                    := old.verified_at;
    new.verification_submitted_at      := old.verification_submitted_at;
    new.verification_rejection_reason  := old.verification_rejection_reason;
    new.verified_registration_number   := old.verified_registration_number;
    new.verified_full_name             := old.verified_full_name;
    new.verified_council               := old.verified_council;
    -- Defense in depth: if a VERIFIED doctor changes the reviewed identity
    -- (license / name / council), drop them back to 'pending' so they must
    -- re-verify. Prevents prescribing under a swapped identity even if some
    -- future path were to read the live columns.
    if old.verification_status = 'verified'
       and (new.registration_number is distinct from old.registration_number
            or new.full_name is distinct from old.full_name
            or new.council is distinct from old.council) then
      new.verification_status          := 'pending';
      new.verified_at                  := null;
      new.verified_registration_number := null;
      new.verified_full_name           := null;
      new.verified_council             := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists doctor_profiles_pin_verification on public.doctor_profiles;
create trigger doctor_profiles_pin_verification
  before update on public.doctor_profiles
  for each row execute function public.pin_doctor_verification();

-- ─── submit_doctor_verification(): DOCTOR submits for review ──────────────────
-- Stamps verification_submitted_at (→ "under review") and lets the doctor fill in
-- a missing registration number / council at submit time. A registration number
-- is mandatory to submit (a prescription is not legally valid without one). Allowed
-- from 'pending' or 'rejected' (resubmit) — never from 'verified'/'suspended'.
create or replace function public.submit_doctor_verification(
  p_registration_number text default null,
  p_council text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_reg text;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  select coalesce(nullif(trim(p_registration_number), ''), registration_number)
    into v_reg
  from public.doctor_profiles
  where id = uid;
  if not found then raise exception 'Complete your profile first'; end if;
  if v_reg is null then
    raise exception 'Add your medical registration number before submitting';
  end if;

  perform set_config('sensera.allow_verify_write', 'on', true);
  update public.doctor_profiles set
    registration_number           = v_reg,
    council                       = coalesce(nullif(trim(p_council), ''), council),
    verification_submitted_at     = now(),
    verification_rejection_reason = null,
    updated_at                    = now()
  where id = uid
    and verification_status in ('pending', 'rejected');
  if not found then
    raise exception 'Verification cannot be submitted from your current status';
  end if;
end; $$;
revoke all on function public.submit_doctor_verification(text, text) from public;
grant execute on function public.submit_doctor_verification(text, text) to authenticated;

-- ─── verify_doctor(): ADMIN (service role) approves or rejects ────────────────
-- Service-role only — auth.uid() is NULL for the service role / SQL editor; an
-- authenticated user can never reach it (execute is granted to service_role only,
-- and the guard rejects any call carrying a user identity).
create or replace function public.verify_doctor(
  p_doctor_id uuid,
  p_approve boolean default true,
  p_reason text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    raise exception 'Only the service role can verify doctors';
  end if;
  perform set_config('sensera.allow_verify_write', 'on', true);
  -- On approval, freeze the reviewed identity into the verified_* snapshot.
  update public.doctor_profiles set
    verification_status           = case when p_approve then 'verified'::public.doctor_verification_status_enum
                                         else 'rejected'::public.doctor_verification_status_enum end,
    verified_at                   = case when p_approve then now() else null end,
    verified_registration_number  = case when p_approve then registration_number else null end,
    verified_full_name            = case when p_approve then full_name else null end,
    verified_council              = case when p_approve then council else null end,
    verification_rejection_reason = case when p_approve then null else p_reason end,
    updated_at                    = now()
  where id = p_doctor_id;
  if not found then raise exception 'Doctor not found'; end if;
end; $$;
revoke all on function public.verify_doctor(uuid, boolean, text) from public;
revoke all on function public.verify_doctor(uuid, boolean, text) from authenticated;
grant execute on function public.verify_doctor(uuid, boolean, text) to service_role;
