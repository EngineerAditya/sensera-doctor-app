/**
 * lib/api/doctor.ts
 *
 * CRUD for the doctor's own identity (`public.doctor_profiles`) and their
 * clinics (`public.doctor_clinics`). RLS scopes every row to auth.uid(), so all
 * of these operate on the signed-in doctor only.
 *
 * Role model (shared project): a uid is a DOCTOR iff it has a doctor_profiles
 * row, and a PATIENT iff it has a profiles row. fetchDoctorProfile() returning
 * null == "this doctor has not completed onboarding yet".
 *
 * verification_status is read-only from the client — a DB trigger pins it; only
 * verify_doctor() / the service role can flip it (collect-now-gate-later). So
 * upsertDoctorProfile never writes that column.
 */

import { supabase } from '../supabase';
import { currentUserId, requireUserId } from './session';
import type { DoctorVerificationStatus } from '../database.types';

export type DoctorProfilePayload = {
  fullName: string;
  specialty?: string;
  registrationNumber?: string; // medical council / NMR registration ("license")
  council?: string;            // State Medical Council (optional; India NMR seam)
  mobile?: string;             // E.164
};

export type DoctorProfile = DoctorProfilePayload & {
  verificationStatus: DoctorVerificationStatus;
  /** Set when the doctor has submitted for review. status 'pending' + this set == "under review". */
  verificationSubmittedAt: string | null;
  /** Admin's reason when verificationStatus === 'rejected'. */
  rejectionReason: string | null;
};

export type ClinicInput = {
  name: string;
  address?: string;
  phone?: string;
  isDefault?: boolean;
};

export type Clinic = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isDefault: boolean;
};

const DOCTOR_COLUMNS =
  'full_name, specialty, registration_number, council, mobile, verification_status, verification_submitted_at, verification_rejection_reason';

type DoctorRow = {
  full_name: string;
  specialty: string | null;
  registration_number: string | null;
  council: string | null;
  mobile: string | null;
  verification_status: DoctorVerificationStatus;
  verification_submitted_at: string | null;
  verification_rejection_reason: string | null;
};

function rowToProfile(data: DoctorRow): DoctorProfile {
  return {
    fullName: data.full_name,
    specialty: data.specialty ?? undefined,
    registrationNumber: data.registration_number ?? undefined,
    council: data.council ?? undefined,
    mobile: data.mobile ?? undefined,
    verificationStatus: data.verification_status,
    verificationSubmittedAt: data.verification_submitted_at,
    rejectionReason: data.verification_rejection_reason,
  };
}

type ClinicRow = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  is_default: boolean;
};

function rowToClinic(r: ClinicRow): Clinic {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    phone: r.phone,
    isDefault: r.is_default,
  };
}

/** Fetch the current doctor's profile. Returns null when not yet onboarded. */
export async function fetchDoctorProfile(): Promise<DoctorProfile | null> {
  const userId = await currentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from('doctor_profiles')
    .select(DOCTOR_COLUMNS)
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return rowToProfile(data as DoctorRow);
}

/** Insert-or-update the current doctor's profile (never touches verification). */
export async function upsertDoctorProfile(
  payload: DoctorProfilePayload,
): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase.from('doctor_profiles').upsert({
    id: userId,
    full_name: payload.fullName.trim(),
    specialty: payload.specialty?.trim() || null,
    registration_number: payload.registrationNumber?.trim() || null,
    council: payload.council?.trim() || null,
    mobile: payload.mobile?.trim() || null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

/**
 * Submit the doctor's identity for admin verification (pending/rejected →
 * "under review"). A registration number is required server-side. Optionally
 * fills in a missing registration number / council at submit time. The status
 * itself is flipped to 'verified'/'rejected' later by an admin (verify_doctor).
 */
export async function submitVerification(input?: {
  registrationNumber?: string;
  council?: string;
}): Promise<void> {
  const { error } = await supabase.rpc('submit_doctor_verification', {
    p_registration_number: input?.registrationNumber?.trim() || null,
    p_council: input?.council?.trim() || null,
  });
  if (error) throw new Error(error.message);
}

/** True when a verification submission is awaiting admin review. */
export function isUnderReview(p: {
  verificationStatus: DoctorVerificationStatus;
  verificationSubmittedAt: string | null;
}): boolean {
  return p.verificationStatus === 'pending' && !!p.verificationSubmittedAt;
}

/** List the current doctor's clinics, default first. */
export async function listClinics(): Promise<Clinic[]> {
  const userId = await currentUserId();
  if (!userId) return [];

  const { data, error } = await supabase
    .from('doctor_clinics')
    .select('id, name, address, phone, is_default')
    .eq('doctor_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data ?? []).map((r) => rowToClinic(r as ClinicRow));
}

/** Add a single clinic. If it's the doctor's first, it becomes the default. */
export async function addClinic(input: ClinicInput): Promise<Clinic> {
  const userId = await requireUserId();
  const existing = await listClinics();
  const isDefault = input.isDefault ?? existing.length === 0;

  if (isDefault && existing.length > 0) {
    // Keep the single-default invariant before inserting a new default.
    await supabase
      .from('doctor_clinics')
      .update({ is_default: false, updated_at: new Date().toISOString() })
      .eq('doctor_id', userId);
  }

  const { data, error } = await supabase
    .from('doctor_clinics')
    .insert({
      doctor_id: userId,
      name: input.name.trim(),
      address: input.address?.trim() || null,
      phone: input.phone?.trim() || null,
      is_default: isDefault,
    })
    .select('id, name, address, phone, is_default')
    .single();

  if (error) throw error;
  return rowToClinic(data as ClinicRow);
}

/** Mark one clinic as the default, clearing any previous default first. */
export async function setDefaultClinic(clinicId: string): Promise<void> {
  const userId = await requireUserId();
  const now = new Date().toISOString();
  // Unset before set so the `one default per doctor` partial unique index holds.
  const { error: clearErr } = await supabase
    .from('doctor_clinics')
    .update({ is_default: false, updated_at: now })
    .eq('doctor_id', userId);
  if (clearErr) throw clearErr;

  const { error } = await supabase
    .from('doctor_clinics')
    .update({ is_default: true, updated_at: now })
    .eq('id', clinicId)
    .eq('doctor_id', userId);
  if (error) throw error;
}

/** Delete a clinic. */
export async function deleteClinic(clinicId: string): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase
    .from('doctor_clinics')
    .delete()
    .eq('id', clinicId)
    .eq('doctor_id', userId);
  if (error) throw error;
}

/**
 * Onboarding write: save the doctor profile + their initial clinics in one call.
 * Exactly one clinic is marked default (the chosen one, else the first).
 */
export async function completeDoctorOnboarding(
  profile: DoctorProfilePayload,
  clinics: ClinicInput[],
): Promise<void> {
  const userId = await requireUserId();
  await upsertDoctorProfile(profile);

  const named = clinics.filter((c) => c.name.trim().length > 0);
  if (named.length === 0) return;

  const defaultIdx = Math.max(
    0,
    named.findIndex((c) => c.isDefault),
  );

  const rows = named.map((c, i) => ({
    doctor_id: userId,
    name: c.name.trim(),
    address: c.address?.trim() || null,
    phone: c.phone?.trim() || null,
    is_default: i === defaultIdx,
  }));

  const { error } = await supabase.from('doctor_clinics').insert(rows);
  if (error) throw error;
}
