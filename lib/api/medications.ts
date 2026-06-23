/**
 * lib/api/medications.ts
 *
 * Medications + dose adherence. Reads/writes the Supabase `medications` and
 * `medication_doses` tables. Scheduling rules (turning a medication into the
 * day's dose slots) live in lib/meds.ts — this module is pure I/O.
 *
 * A dose is "taken" iff a `medication_doses` row exists for
 * (medication_id, scheduled_date, slot). Marking is an idempotent upsert;
 * un-marking is a delete. PRN doses use slot = null and may repeat.
 */

import { supabase } from '../supabase';
import { requireUserId } from './session';
import type { MedicationForm, ScheduleType } from '../meds';

// ─── Types ────────────────────────────────────────────────────────────────────

export type Medication = {
  id: string;
  userId: string;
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
  notes: string | null;
  remindersEnabled: boolean;
  reminderLeadMinutes: number;
  snoozeMinutes: number;
  missedNudgeMinutes: number | null;
  active: boolean;
  createdAt: string;
};

export type NewMedication = {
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
  notes: string | null;
  remindersEnabled: boolean;
  reminderLeadMinutes: number;
};

export type DoseLog = {
  id: string;
  medicationId: string;
  scheduledDate: string;
  slot: string | null;
};

// ─── Medications ───────────────────────────────────────────────────────────────

/**
 * Active medications, oldest first (stable ordering).
 *
 * Pass `ownerId` to read a linked family member's medications instead of your
 * own — RLS (`medications_select_shared`) permits the read only when an accepted
 * family link exists. Omit it for the signed-in user (the common case).
 */
export async function listMedications(ownerId?: string): Promise<Medication[]> {
  // ALWAYS filter by an explicit user_id. Without this, a caregiver's own read
  // would also match the shared-RLS policy (permissive OR) and pull in a linked
  // patient's rows. The shared path is reachable ONLY via an explicit ownerId.
  const targetId = ownerId ?? (await requireUserId());
  const { data, error } = await supabase
    .from('medications')
    .select('*')
    .eq('user_id', targetId)
    .eq('active', true)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data ?? []).map(rowToMedication);
}

export async function addMedication(input: NewMedication): Promise<Medication> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('medications')
    .insert({
      user_id: userId,
      name: input.name,
      dosage_amount: input.dosageAmount,
      dosage_unit: input.dosageUnit,
      form: input.form,
      schedule_type: input.scheduleType,
      times: input.times,
      days_of_week: input.daysOfWeek,
      interval_hours: input.intervalHours,
      window_start: input.windowStart,
      window_end: input.windowEnd,
      notes: input.notes,
      reminders_enabled: input.remindersEnabled,
      reminder_lead_minutes: input.reminderLeadMinutes,
    })
    .select()
    .single();

  if (error) throw error;
  return rowToMedication(data);
}

/** Fetch a single medication by id (for the edit form). */
export async function getMedication(id: string): Promise<Medication | null> {
  const { data, error } = await supabase
    .from('medications')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? rowToMedication(data) : null;
}

/** Update an existing medication's schedule/details (mirrors addMedication). */
export async function updateMedication(id: string, input: NewMedication): Promise<Medication> {
  const { data, error } = await supabase
    .from('medications')
    .update({
      name: input.name,
      dosage_amount: input.dosageAmount,
      dosage_unit: input.dosageUnit,
      form: input.form,
      schedule_type: input.scheduleType,
      times: input.times,
      days_of_week: input.daysOfWeek,
      interval_hours: input.intervalHours,
      window_start: input.windowStart,
      window_end: input.windowEnd,
      notes: input.notes,
      reminders_enabled: input.remindersEnabled,
      reminder_lead_minutes: input.reminderLeadMinutes,
    })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return rowToMedication(data);
}

/** Soft-delete: keep dose history intact, just drop it from the active list. */
export async function archiveMedication(id: string): Promise<void> {
  const { error } = await supabase
    .from('medications')
    .update({ active: false })
    .eq('id', id);
  if (error) throw error;
}

// ─── Dose adherence ────────────────────────────────────────────────────────────

/**
 * Taken doses recorded on a given local date (YYYY-MM-DD).
 * Pass `ownerId` to read a linked family member's doses (view-only via RLS).
 */
export async function listDosesForDate(dateKey: string, ownerId?: string): Promise<DoseLog[]> {
  const targetId = ownerId ?? (await requireUserId());
  const { data, error } = await supabase
    .from('medication_doses')
    .select('id, medication_id, scheduled_date, slot')
    .eq('user_id', targetId)
    .eq('scheduled_date', dateKey);

  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    medicationId: r.medication_id,
    scheduledDate: r.scheduled_date,
    slot: r.slot,
  }));
}

/**
 * Taken doses across an inclusive local-date range (YYYY-MM-DD) — for the
 * adherence window. Pass `ownerId` for a linked family member (view-only).
 */
export async function listDosesForRange(
  startKey: string,
  endKey: string,
  ownerId?: string,
): Promise<DoseLog[]> {
  const targetId = ownerId ?? (await requireUserId());
  const { data, error } = await supabase
    .from('medication_doses')
    .select('id, medication_id, scheduled_date, slot')
    .eq('user_id', targetId)
    .gte('scheduled_date', startKey)
    .lte('scheduled_date', endKey);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    medicationId: r.medication_id,
    scheduledDate: r.scheduled_date,
    slot: r.slot,
  }));
}

/** Mark a scheduled dose slot taken. Idempotent on (med, date, slot). */
export async function markDose(
  medicationId: string,
  dateKey: string,
  slot: string,
): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase
    .from('medication_doses')
    .upsert(
      {
        user_id: userId,
        medication_id: medicationId,
        scheduled_date: dateKey,
        slot,
        status: 'taken',
      },
      { onConflict: 'medication_id,scheduled_date,slot', ignoreDuplicates: true },
    );
  if (error) throw error;
}

/** Undo a scheduled dose. */
export async function unmarkDose(
  medicationId: string,
  dateKey: string,
  slot: string,
): Promise<void> {
  const { error } = await supabase
    .from('medication_doses')
    .delete()
    .eq('medication_id', medicationId)
    .eq('scheduled_date', dateKey)
    .eq('slot', slot);
  if (error) throw error;
}

/** Log a PRN ("as needed") dose. Multiple per day are allowed. */
export async function logPrnDose(medicationId: string, dateKey: string): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase
    .from('medication_doses')
    .insert({
      user_id: userId,
      medication_id: medicationId,
      scheduled_date: dateKey,
      slot: null,
      status: 'taken',
    });
  if (error) throw error;
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

function rowToMedication(row: {
  id: string;
  user_id: string;
  name: string;
  dosage_amount: number | null;
  dosage_unit: string | null;
  form: MedicationForm;
  schedule_type: ScheduleType;
  times: string[];
  days_of_week: number[];
  interval_hours: number | null;
  window_start: string | null;
  window_end: string | null;
  notes: string | null;
  reminders_enabled: boolean;
  reminder_lead_minutes: number;
  snooze_minutes: number;
  missed_nudge_minutes: number | null;
  active: boolean;
  created_at: string;
}): Medication {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    dosageAmount: row.dosage_amount,
    dosageUnit: row.dosage_unit,
    form: row.form,
    scheduleType: row.schedule_type,
    times: row.times ?? [],
    daysOfWeek: row.days_of_week ?? [],
    intervalHours: row.interval_hours,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    notes: row.notes,
    remindersEnabled: row.reminders_enabled,
    reminderLeadMinutes: row.reminder_lead_minutes ?? 0,
    snoozeMinutes: row.snooze_minutes ?? 10,
    missedNudgeMinutes: row.missed_nudge_minutes,
    active: row.active,
    createdAt: row.created_at,
  };
}
