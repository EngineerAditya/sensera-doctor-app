/**
 * lib/vitals-config.ts
 *
 * Single source of truth for vital kinds. Adding a new vital is a config entry
 * here + one `ALTER TYPE ... ADD VALUE` in a migration + widening the VitalKind
 * union — no per-kind code in the modal, Today tiles, or history.
 *
 * value1/value2/unit on the `vitals` row are generic; a config tells the UI how
 * to label, input, and display each kind. Two newer seams:
 *   • contexts  — optional physiological-context selector (blood sugar) surfaced
 *                 by VitalEntryModal and stored in vitals.context/context_note.
 *   • safeRange — hard medical thresholds used by the anomaly detector
 *                 (lib/vitals-stats.ts) alongside the patient's rolling baseline.
 */

import type { Feather } from '@expo/vector-icons';
import type { VitalKind, VitalContext } from './database.types';

type FeatherName = React.ComponentProps<typeof Feather>['name'];

export type VitalField = {
  slot: 'value1' | 'value2';
  label: string;
  placeholder: string;
  maxLength: number;
  /** Allow a decimal point (e.g. temperature, weight, custom metrics). */
  decimal?: boolean;
};

/** A hard "safe" range. A reading outside [min, max] is always abnormal. */
export type SafeRange = { min?: number; max?: number };

export type VitalContextOption = { value: VitalContext; label: string };

export type VitalConfig = {
  kind: VitalKind;
  label: string;
  unit: string;
  icon: FeatherName;
  /** One field for single-value vitals, two for paired (e.g. blood pressure). */
  fields: VitalField[];
  /** Compact display of a stored reading (e.g. "120/80"). */
  display: (value1: number, value2: number | null) => string;
  /** Optional physiological-context selector (e.g. blood sugar fasting/after-food). */
  contexts?: VitalContextOption[];
  /** Hard safe range for value1 (anomaly detection). */
  safeRange?: SafeRange;
  /** Hard safe range for value2, when present (e.g. diastolic). */
  value2Range?: SafeRange;
};

/** Context options for blood sugar (shared so other call sites can label them). */
export const BLOOD_SUGAR_CONTEXTS: VitalContextOption[] = [
  { value: 'fasting', label: 'Fasting' },
  { value: 'post_prandial', label: 'After food' },
  { value: 'random', label: 'Random' },
  { value: 'other', label: 'Other' },
];

export const VITALS: Record<VitalKind, VitalConfig> = {
  blood_sugar: {
    kind: 'blood_sugar',
    label: 'Blood sugar',
    unit: 'mg/dL',
    icon: 'droplet',
    fields: [{ slot: 'value1', label: 'Reading', placeholder: '0', maxLength: 4 }],
    display: (v1) => `${v1}`,
    contexts: BLOOD_SUGAR_CONTEXTS,
    safeRange: { min: 54, max: 250 }, // hypo/hyper alarm thresholds
  },
  blood_pressure: {
    kind: 'blood_pressure',
    label: 'Blood pressure',
    unit: 'mmHg',
    icon: 'activity',
    fields: [
      { slot: 'value1', label: 'Systolic', placeholder: '120', maxLength: 3 },
      { slot: 'value2', label: 'Diastolic', placeholder: '80', maxLength: 3 },
    ],
    display: (v1, v2) => `${v1}/${v2}`,
    safeRange: { min: 90, max: 180 }, // systolic
    value2Range: { min: 60, max: 120 }, // diastolic
  },
  weight: {
    kind: 'weight',
    label: 'Weight',
    unit: 'kg',
    icon: 'bar-chart-2',
    fields: [{ slot: 'value1', label: 'Weight', placeholder: '70', maxLength: 5, decimal: true }],
    display: (v1) => `${v1}`,
  },
  heart_rate: {
    kind: 'heart_rate',
    label: 'Heart rate',
    unit: 'bpm',
    icon: 'heart',
    fields: [{ slot: 'value1', label: 'Heart rate', placeholder: '72', maxLength: 3 }],
    display: (v1) => `${v1}`,
    safeRange: { min: 40, max: 130 },
  },
  spo2: {
    kind: 'spo2',
    label: 'Oxygen (SpO2)',
    unit: '%',
    icon: 'wind',
    fields: [{ slot: 'value1', label: 'SpO2', placeholder: '98', maxLength: 3 }],
    display: (v1) => `${v1}`,
    safeRange: { min: 90, max: 100 },
  },
  temperature: {
    kind: 'temperature',
    label: 'Temperature',
    unit: '°C',
    icon: 'thermometer',
    fields: [{ slot: 'value1', label: 'Temperature', placeholder: '37', maxLength: 4, decimal: true }],
    display: (v1) => `${v1}`,
    safeRange: { min: 35, max: 38.5 },
  },
  height: {
    kind: 'height',
    label: 'Height',
    unit: 'cm',
    icon: 'maximize-2',
    fields: [{ slot: 'value1', label: 'Height', placeholder: '170', maxLength: 3 }],
    display: (v1) => `${v1}`,
  },
  // Placeholder so VITALS[kind] stays total for VitalKind. Custom readings carry a
  // custom_definition_id and render their definition's name/unit (see customVitalConfig).
  custom: {
    kind: 'custom',
    label: 'Custom',
    unit: '',
    icon: 'plus-circle',
    fields: [{ slot: 'value1', label: 'Reading', placeholder: '0', maxLength: 7, decimal: true }],
    display: (v1) => `${v1}`,
  },
};

/** Human label for a stored context value. */
export function contextLabel(context: VitalContext | null | undefined): string | null {
  if (!context) return null;
  return BLOOD_SUGAR_CONTEXTS.find((c) => c.value === context)?.label ?? context;
}

/**
 * Build a VitalConfig for a user-defined custom metric from its definition, so the
 * generic UI (entry modal, tiles, trends) can render it exactly like a built-in.
 */
export function customVitalConfig(def: {
  vitalName: string;
  unitOfMeasurement: string;
}): VitalConfig {
  return {
    ...VITALS.custom,
    label: def.vitalName,
    unit: def.unitOfMeasurement,
    fields: [
      {
        slot: 'value1',
        label: def.vitalName,
        placeholder: '0',
        maxLength: 7,
        decimal: true,
      },
    ],
  };
}

/** The two vitals always shown on Today. */
export const DEFAULT_TODAY_VITALS: VitalKind[] = ['blood_sugar', 'blood_pressure'];

/** Extra vitals offered via the "Add another vital" picker. */
export const ADDITIONAL_VITALS: VitalKind[] = [
  'weight',
  'heart_rate',
  'spo2',
  'temperature',
  'height',
];

// Derived maps (kept for the existing VITAL_LABELS / VITAL_UNITS call sites).
export const VITAL_LABELS = Object.fromEntries(
  (Object.keys(VITALS) as VitalKind[]).map((k) => [k, VITALS[k].label]),
) as Record<VitalKind, string>;

export const VITAL_UNITS = Object.fromEntries(
  (Object.keys(VITALS) as VitalKind[]).map((k) => [k, VITALS[k].unit]),
) as Record<VitalKind, string>;
