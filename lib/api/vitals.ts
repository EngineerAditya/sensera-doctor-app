/**
 * lib/api/vitals.ts
 *
 * Check-in readings (blood sugar, blood pressure, …) — Supabase `vitals`.
 *
 * value1/value2 are kind-specific:
 *   blood_sugar    → value1 = glucose (mg/dL)   (+ optional context: fasting/after-food/…)
 *   blood_pressure → value1 = systolic, value2 = diastolic (mmHg)
 *   custom         → value1 = reading; unit + name come from custom_definition_id
 *
 * On insert we also stamp `is_abnormal` by comparing the reading against the
 * patient's rolling baseline + hard safe thresholds (see lib/vitals-stats.ts).
 */

import { supabase } from '../supabase';
import { requireUserId } from './session';
import { VITALS, VITAL_LABELS, VITAL_UNITS } from '../vitals-config';
import { evaluateAnomaly } from '../vitals-stats';
import { localDateKey, parseLocalDate } from '../meds';
import type { VitalKind, VitalContext } from '../database.types';

// Re-exported for back-compat: the source of truth is lib/vitals-config.ts.
export { VITAL_LABELS, VITAL_UNITS };

/** Trailing window (days) used to build the rolling baseline for anomaly checks. */
const ANOMALY_WINDOW_DAYS = 30;

export type Vital = {
  id: string;
  kind: VitalKind;
  value1: number;
  value2: number | null;
  unit: string;
  measuredOn: string;
  measuredAt: string;
  context: VitalContext | null;
  contextNote: string | null;
  isAbnormal: boolean;
  customDefinitionId: string | null;
};

const SELECT =
  'id, kind, value1, value2, unit, measured_on, measured_at, context, context_note, is_abnormal, custom_definition_id';

function rowToVital(r: {
  id: string;
  kind: VitalKind;
  value1: number;
  value2: number | null;
  unit: string;
  measured_on: string;
  measured_at: string;
  context: VitalContext | null;
  context_note: string | null;
  is_abnormal: boolean | null;
  custom_definition_id: string | null;
}): Vital {
  return {
    id: r.id,
    kind: r.kind,
    value1: r.value1,
    value2: r.value2,
    unit: r.unit,
    measuredOn: r.measured_on,
    measuredAt: r.measured_at,
    context: r.context,
    contextNote: r.context_note,
    isAbnormal: !!r.is_abnormal,
    customDefinitionId: r.custom_definition_id,
  };
}

/**
 * All readings on a given local date (YYYY-MM-DD), newest first.
 * Pass `ownerId` to read a linked family member's vitals (view-only via RLS).
 */
export async function listVitalsForDate(dateKey: string, ownerId?: string): Promise<Vital[]> {
  const targetId = ownerId ?? (await requireUserId());
  const { data, error } = await supabase
    .from('vitals')
    .select(SELECT)
    .eq('user_id', targetId)
    .eq('measured_on', dateKey)
    .order('measured_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map(rowToVital);
}

/**
 * All readings between two local dates (inclusive), oldest first — the time
 * series the analytics dashboard charts. Pass `ownerId` for a family member.
 */
export async function listVitalsRange(
  fromKey: string,
  toKey: string,
  ownerId?: string,
): Promise<Vital[]> {
  const targetId = ownerId ?? (await requireUserId());
  const { data, error } = await supabase
    .from('vitals')
    .select(SELECT)
    .eq('user_id', targetId)
    .gte('measured_on', fromKey)
    .lte('measured_on', toKey)
    .order('measured_at', { ascending: true });

  if (error) throw error;
  return (data ?? []).map(rowToVital);
}

export async function logVital(input: {
  kind: VitalKind;
  value1: number;
  value2?: number | null;
  dateKey: string;
  context?: VitalContext | null;
  contextNote?: string | null;
  customDefinitionId?: string | null;
  /** Unit override — required for custom metrics (definition's unit_of_measurement). */
  unit?: string;
}): Promise<Vital> {
  const userId = await requireUserId();
  const unit = input.unit ?? VITAL_UNITS[input.kind];
  const isAbnormal = await computeIsAbnormal(userId, input);

  const { data, error } = await supabase
    .from('vitals')
    .insert({
      user_id: userId,
      kind: input.kind,
      value1: input.value1,
      value2: input.value2 ?? null,
      unit,
      measured_on: input.dateKey,
      context: input.context ?? null,
      context_note: input.contextNote ?? null,
      custom_definition_id: input.customDefinitionId ?? null,
      is_abnormal: isAbnormal,
    })
    .select(SELECT)
    .single();

  if (error) throw error;
  return rowToVital(data);
}

/**
 * Stamp is_abnormal by comparing the new reading to the patient's trailing
 * baseline + hard safe thresholds. Never throws — anomaly detection must not be
 * able to block a reading from being saved.
 */
async function computeIsAbnormal(
  userId: string,
  input: { kind: VitalKind; value1: number; value2?: number | null; dateKey: string; customDefinitionId?: string | null },
): Promise<boolean> {
  try {
    const cfg = VITALS[input.kind];
    const since = localDateKey(addDays(parseLocalDate(input.dateKey), -ANOMALY_WINDOW_DAYS));

    let q = supabase
      .from('vitals')
      .select('value1, value2')
      .eq('user_id', userId)
      .gte('measured_on', since)
      .order('measured_at', { ascending: false })
      .limit(200);
    // Custom metrics share kind='custom' → scope by definition; built-ins by kind.
    q = input.customDefinitionId
      ? q.eq('custom_definition_id', input.customDefinitionId)
      : q.eq('kind', input.kind);

    const { data, error } = await q;
    if (error || !data) return false;

    const history1 = data
      .map((r) => r.value1)
      .filter((n): n is number => typeof n === 'number');
    const history2 = data
      .map((r) => r.value2)
      .filter((n): n is number => typeof n === 'number');

    return evaluateAnomaly({
      value1: input.value1,
      value2: input.value2 ?? null,
      history1,
      history2,
      safeRange: cfg?.safeRange,
      value2Range: cfg?.value2Range,
    });
  } catch {
    return false;
  }
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}
