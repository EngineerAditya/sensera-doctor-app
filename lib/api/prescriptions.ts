/**
 * lib/api/prescriptions.ts (doctor app)
 *
 * Issue and read immutable prescriptions (migration 0017). Issuance is the only
 * write a doctor makes into the patient's world, and it goes through the
 * SECURITY DEFINER issue_prescription() RPC (gated on a verified doctor + a live
 * consult session). Reads are RLS-scoped to the patient OR the issuing doctor.
 *
 * Each prescribed line mirrors the patient `medications` schema so the patient
 * app can later copy it 1:1 into their med list ("Add to my meds").
 */

import { supabase } from '../supabase';
import { currentUserId } from './session';
import type { Gender } from '../database.types';
import type { MedicationForm, ScheduleType } from '../meds';

// ─── Types ─────────────────────────────────────────────────────────────────

/** A prescribed line as produced by the form (camelCase keys match the RPC). */
export type PrescriptionItemInput = {
  name: string;
  dosageAmount: number | null;
  dosageUnit: string | null;
  form: MedicationForm;
  scheduleType: ScheduleType;
  times: string[];
  daysOfWeek: number[];
  intervalHours: number | null;
  windowStart: string | null;
  windowEnd: string | null;
  durationDays: number | null;
  instructions: string | null;
};

export type PrescriptionItem = PrescriptionItemInput & {
  id: string;
  position: number;
};

export type Prescription = {
  id: string;
  consultSessionId: string | null;
  patientId: string;
  doctorId: string | null;
  clinicId: string | null;
  doctorName: string;
  doctorRegistrationNumber: string | null;
  doctorCouncil: string | null;
  doctorSpecialty: string | null;
  clinicName: string | null;
  clinicAddress: string | null;
  clinicPhone: string | null;
  patientName: string | null;
  patientDob: string | null;
  patientGender: Gender | null;
  diagnosis: string | null;
  advice: string | null;
  followUpOn: string | null;
  contentHash: string;
  issuedAt: string;
};

/** Header + a short item-name summary, for the Prescriptions list. */
export type PrescriptionListItem = Prescription & { itemNames: string[] };

/** Full prescription with its ordered lines, for the detail screen + PDF. */
export type PrescriptionWithItems = Prescription & { items: PrescriptionItem[] };

export type IssuePrescriptionInput = {
  sessionId: string;
  items: PrescriptionItemInput[];
  diagnosis?: string | null;
  advice?: string | null;
  followUpOn?: string | null;
};

// ─── Column lists + mappers ──────────────────────────────────────────────────

const PRESCRIPTION_COLS =
  'id, consult_session_id, patient_id, doctor_id, clinic_id, doctor_name, doctor_registration_number, doctor_council, doctor_specialty, clinic_name, clinic_address, clinic_phone, patient_name, patient_dob, patient_gender, diagnosis, advice, follow_up_on, content_hash, issued_at';

const ITEM_COLS =
  'id, position, name, dosage_amount, dosage_unit, form, schedule_type, times, days_of_week, interval_hours, window_start, window_end, duration_days, instructions';

type PrescriptionRow = {
  id: string;
  consult_session_id: string | null;
  patient_id: string;
  doctor_id: string | null;
  clinic_id: string | null;
  doctor_name: string;
  doctor_registration_number: string | null;
  doctor_council: string | null;
  doctor_specialty: string | null;
  clinic_name: string | null;
  clinic_address: string | null;
  clinic_phone: string | null;
  patient_name: string | null;
  patient_dob: string | null;
  patient_gender: Gender | null;
  diagnosis: string | null;
  advice: string | null;
  follow_up_on: string | null;
  content_hash: string;
  issued_at: string;
};

type ItemRow = {
  id: string;
  position: number;
  name: string;
  dosage_amount: number | null;
  dosage_unit: string | null;
  form: MedicationForm;
  schedule_type: ScheduleType;
  times: string[] | null;
  days_of_week: number[] | null;
  interval_hours: number | null;
  window_start: string | null;
  window_end: string | null;
  duration_days: number | null;
  instructions: string | null;
};

function rowToPrescription(r: PrescriptionRow): Prescription {
  return {
    id: r.id,
    consultSessionId: r.consult_session_id,
    patientId: r.patient_id,
    doctorId: r.doctor_id,
    clinicId: r.clinic_id,
    doctorName: r.doctor_name,
    doctorRegistrationNumber: r.doctor_registration_number,
    doctorCouncil: r.doctor_council,
    doctorSpecialty: r.doctor_specialty,
    clinicName: r.clinic_name,
    clinicAddress: r.clinic_address,
    clinicPhone: r.clinic_phone,
    patientName: r.patient_name,
    patientDob: r.patient_dob,
    patientGender: r.patient_gender,
    diagnosis: r.diagnosis,
    advice: r.advice,
    followUpOn: r.follow_up_on,
    contentHash: r.content_hash,
    issuedAt: r.issued_at,
  };
}

function rowToItem(r: ItemRow): PrescriptionItem {
  return {
    id: r.id,
    position: r.position,
    name: r.name,
    dosageAmount: r.dosage_amount,
    dosageUnit: r.dosage_unit,
    form: r.form,
    scheduleType: r.schedule_type,
    times: r.times ?? [],
    daysOfWeek: r.days_of_week ?? [],
    intervalHours: r.interval_hours,
    windowStart: r.window_start,
    windowEnd: r.window_end,
    durationDays: r.duration_days,
    instructions: r.instructions,
  };
}

function firstRow<T>(data: T[] | T | null): T | null {
  if (data == null) return null;
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

// ─── API ─────────────────────────────────────────────────────────────────────

/** Issue an immutable prescription within an active session. Returns its id. */
export async function issuePrescription(
  input: IssuePrescriptionInput,
): Promise<{ prescriptionId: string; issuedAt: string }> {
  const { data, error } = await supabase.rpc('issue_prescription', {
    p_session_id: input.sessionId,
    p_items: input.items,
    p_diagnosis: input.diagnosis ?? null,
    p_advice: input.advice ?? null,
    p_follow_up_on: input.followUpOn ?? null,
  });
  if (error) throw new Error(error.message);
  const row = firstRow(data);
  if (!row) throw new Error('Could not issue the prescription.');
  return { prescriptionId: row.prescription_id, issuedAt: row.issued_at };
}

/** Every prescription the signed-in doctor has issued, newest first. */
export async function listMyPrescriptions(): Promise<PrescriptionListItem[]> {
  const uid = await currentUserId();
  if (!uid) return [];

  const { data, error } = await supabase
    .from('prescriptions')
    .select(PRESCRIPTION_COLS)
    .eq('doctor_id', uid)
    .order('issued_at', { ascending: false });
  if (error) throw new Error(error.message);

  const headers = (data ?? []).map((r) => rowToPrescription(r as PrescriptionRow));
  if (headers.length === 0) return [];

  // One extra query for item-name summaries (ordered), grouped by prescription.
  const { data: itemRows, error: itemErr } = await supabase
    .from('prescription_items')
    .select('prescription_id, name, position')
    .in(
      'prescription_id',
      headers.map((h) => h.id),
    )
    .order('position', { ascending: true });
  if (itemErr) throw new Error(itemErr.message);

  const names = new Map<string, string[]>();
  for (const it of (itemRows ?? []) as { prescription_id: string; name: string }[]) {
    const arr = names.get(it.prescription_id) ?? [];
    arr.push(it.name);
    names.set(it.prescription_id, arr);
  }
  return headers.map((h) => ({ ...h, itemNames: names.get(h.id) ?? [] }));
}

/** A single prescription with its ordered lines (RLS-scoped). */
export async function getPrescription(id: string): Promise<PrescriptionWithItems | null> {
  const { data, error } = await supabase
    .from('prescriptions')
    .select(PRESCRIPTION_COLS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  const { data: itemRows, error: itemErr } = await supabase
    .from('prescription_items')
    .select(ITEM_COLS)
    .eq('prescription_id', id)
    .order('position', { ascending: true });
  if (itemErr) throw new Error(itemErr.message);

  return {
    ...rowToPrescription(data as PrescriptionRow),
    items: ((itemRows ?? []) as ItemRow[]).map(rowToItem),
  };
}
