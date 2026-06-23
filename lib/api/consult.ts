/**
 * lib/api/consult.ts (doctor app)
 *
 * The consent/session layer: redeem a patient's OTP into a time-boxed, clinic-
 * tagged read session, read the consented patient profile, list the doctor's
 * sessions (optionally filtered by clinic), and revoke/extend.
 *
 * All mutation goes through the SECURITY DEFINER RPCs in migration 0015; reads
 * of consult_sessions are RLS-scoped to doctor_id = auth.uid().
 */

import { supabase } from '../supabase';
import { currentUserId } from './session';
import { listVitalsRange, type Vital } from './vitals';
import { localDateKey } from '../meds';
import type { BloodGroup, Gender, ConsultSessionStatus } from '../database.types';

export type ConsultSession = {
  id: string;
  patientId: string;
  doctorId: string | null;
  clinicId: string | null;
  status: ConsultSessionStatus;
  patientName: string | null;
  patientDob: string | null;
  patientGender: Gender | null;
  validFrom: string | null;
  validUntil: string | null;
  createdAt: string;
  redeemedAt: string | null;
};

export type ConsultPatientProfile = {
  name: string;
  gender: Gender | null;
  bloodGroup: BloodGroup | null;
  dateOfBirth: string | null;
  allergies: string[];
};

const SESSION_COLS =
  'id, patient_id, doctor_id, clinic_id, status, patient_name, patient_dob, patient_gender, valid_from, valid_until, created_at, redeemed_at';

type SessionRow = {
  id: string;
  patient_id: string;
  doctor_id: string | null;
  clinic_id: string | null;
  status: ConsultSessionStatus;
  patient_name: string | null;
  patient_dob: string | null;
  patient_gender: Gender | null;
  valid_from: string | null;
  valid_until: string | null;
  created_at: string;
  redeemed_at: string | null;
};

function rowToSession(r: SessionRow): ConsultSession {
  return {
    id: r.id,
    patientId: r.patient_id,
    doctorId: r.doctor_id,
    clinicId: r.clinic_id,
    status: r.status,
    patientName: r.patient_name,
    patientDob: r.patient_dob,
    patientGender: r.patient_gender,
    validFrom: r.valid_from,
    validUntil: r.valid_until,
    createdAt: r.created_at,
    redeemedAt: r.redeemed_at,
  };
}

/** True if the session is currently a live read window. */
export function isSessionLive(s: Pick<ConsultSession, 'status' | 'validUntil'>): boolean {
  return s.status === 'active' && !!s.validUntil && new Date(s.validUntil).getTime() > Date.now();
}

function firstRow<T>(data: T[] | T | null): T | null {
  if (data == null) return null;
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

/** DOCTOR: redeem a patient's 6-digit code for a clinic → an active session. */
export async function redeemSession(
  otp: string,
  clinicId: string | null,
): Promise<{ sessionId: string; patientId: string; validUntil: string }> {
  const { data, error } = await supabase.rpc('redeem_consult_session', {
    p_otp: otp.trim(),
    p_clinic_id: clinicId,
  });
  if (error) throw new Error(error.message);
  const row = firstRow(data);
  if (!row) throw new Error('Could not start the session.');
  return { sessionId: row.session_id, patientId: row.patient_id, validUntil: row.valid_until };
}

/** Either party ends the session immediately. */
export async function revokeSession(sessionId: string): Promise<void> {
  const { error } = await supabase.rpc('revoke_consult_session', { p_session_id: sessionId });
  if (error) throw new Error(error.message);
}

/** Extend the live window (minutes clamped server-side to 5–120). */
export async function extendSession(sessionId: string, minutes = 60): Promise<string> {
  const { data, error } = await supabase.rpc('extend_consult_session', {
    p_session_id: sessionId,
    p_minutes: minutes,
  });
  if (error) throw new Error(error.message);
  return data as unknown as string;
}

/** DOCTOR: my sessions, newest first, optionally filtered to one clinic. */
export async function listMySessions(opts?: { clinicId?: string | null }): Promise<ConsultSession[]> {
  const uid = await currentUserId();
  if (!uid) return [];
  let q = supabase
    .from('consult_sessions')
    .select(SESSION_COLS)
    .eq('doctor_id', uid)
    .order('created_at', { ascending: false });
  if (opts?.clinicId) q = q.eq('clinic_id', opts.clinicId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => rowToSession(r as SessionRow));
}

/** A single session by id (RLS-scoped to the doctor). */
export async function getSession(sessionId: string): Promise<ConsultSession | null> {
  const { data, error } = await supabase
    .from('consult_sessions')
    .select(SESSION_COLS)
    .eq('id', sessionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToSession(data as SessionRow) : null;
}

/** Consented patient profile (column-whitelisted; null once access expires). */
export async function getConsultProfile(patientId: string): Promise<ConsultPatientProfile | null> {
  const { data, error } = await supabase.rpc('get_consult_profile', { p_patient: patientId });
  if (error) throw new Error(error.message);
  const row = firstRow(data);
  if (!row) return null;
  return {
    name: row.name,
    gender: row.gender,
    bloodGroup: row.blood_group,
    dateOfBirth: row.date_of_birth,
    allergies: row.allergies ?? [],
  };
}

/** Latest reading per vital kind over the trailing window (newest wins). */
export async function getLatestVitals(ownerId: string, days = 120): Promise<Vital[]> {
  const to = new Date();
  const from = new Date();
  from.setDate(to.getDate() - days);
  const all = await listVitalsRange(localDateKey(from), localDateKey(to), ownerId); // oldest→newest
  const latest = new Map<string, Vital>();
  for (const v of all) {
    const key = v.kind === 'custom' ? `custom:${v.customDefinitionId}` : v.kind;
    latest.set(key, v); // ascending order → last write is newest
  }
  return [...latest.values()];
}

/** Age in years from a YYYY-MM-DD DOB, or null. */
export function ageFromDob(dob: string | null): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 200 ? age : null;
}
