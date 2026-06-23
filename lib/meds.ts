/**
 * lib/meds.ts
 *
 * Medication domain constants + pure scheduling helpers shared by the Today
 * screen and the Add-medicine form. No I/O here — just the rules that turn a
 * stored medication schedule into the concrete dose slots for a given day.
 *
 * Schedule model (see project_ui_roadmap):
 *   • fixed    — explicit times[] on selected daysOfWeek
 *   • interval — every intervalHours within a daily window
 *   • prn      — as-needed; no scheduled slots, logged when taken
 */

// ─── Schedule + form vocabulary ───────────────────────────────────────────────

export const SCHEDULE_TYPES = ['fixed', 'interval', 'prn'] as const;
export type ScheduleType = (typeof SCHEDULE_TYPES)[number];

export const SCHEDULE_LABELS: Record<ScheduleType, string> = {
  fixed: 'Fixed times',
  interval: 'Every few hours',
  prn: 'As needed',
};

export const MEDICATION_FORMS = [
  'tablet',
  'capsule',
  'syrup',
  'injection',
  'drops',
  'other',
] as const;
export type MedicationForm = (typeof MEDICATION_FORMS)[number];

export const FORM_LABELS: Record<MedicationForm, string> = {
  tablet: 'Tablet',
  capsule: 'Capsule',
  syrup: 'Syrup',
  injection: 'Injection',
  drops: 'Drops',
  other: 'Other',
};

export const DOSAGE_UNITS = ['mg', 'g', 'mcg', 'IU', 'ml', 'drops', 'units'] as const;

// Day-of-week uses JS Date.getDay() convention: 0 = Sunday … 6 = Saturday.
// The toggle row renders Monday-first for familiarity.
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const WEEKDAY_SHORT: Record<number, string> = {
  0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat',
};
export const WEEKDAY_INITIAL: Record<number, string> = {
  0: 'S', 1: 'M', 2: 'T', 3: 'W', 4: 'T', 5: 'F', 6: 'S',
};

// ─── Dose periods ─────────────────────────────────────────────────────────────

export type Period = 'Morning' | 'Afternoon' | 'Evening';
export const PERIOD_ORDER: Period[] = ['Morning', 'Afternoon', 'Evening'];

export function periodOf(slot: string): Period {
  const mins = timeToMinutes(slot);
  if (mins < 12 * 60) return 'Morning';
  if (mins < 17 * 60) return 'Afternoon';
  return 'Evening';
}

// ─── Date + time helpers ──────────────────────────────────────────────────────

/** Local YYYY-MM-DD key — avoids UTC drift by using the device's calendar day. */
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Parse a date-only key (YYYY-MM-DD) as LOCAL midnight. `new Date('2000-01-01')`
 * parses the string as UTC midnight, which renders as the previous calendar day
 * for negative-offset zones; this keeps the day the user actually picked. Inverse
 * of localDateKey. Returns an Invalid Date if any component is missing/NaN.
 */
export function parseLocalDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function timeToMinutes(slot: string): number {
  const [h, m] = slot.split(':').map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(mins: number): string {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** '08:00' → '8:00 AM' for display. Storage stays 24h. */
export function formatSlot(slot: string): string {
  const mins = timeToMinutes(slot);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

// ─── Slot computation ─────────────────────────────────────────────────────────

type Scheduleable = {
  active: boolean;
  scheduleType: ScheduleType;
  times: string[];
  daysOfWeek: number[];        // [] = every day
  intervalHours: number | null;
  windowStart: string | null;
  windowEnd: string | null;
};

/** Does this schedule run on the given date's weekday? Empty list = every day. */
function runsOn(med: Scheduleable, date: Date): boolean {
  if (med.daysOfWeek.length === 0) return true;
  return med.daysOfWeek.includes(date.getDay());
}

/**
 * The concrete dose times (sorted, de-duped) a medication has on `date`.
 * PRN medications return [] — they have no scheduled slots and are surfaced
 * separately as "take now" actions.
 */
export function computeSlotsForDate(med: Scheduleable, date: Date): string[] {
  if (!med.active || med.scheduleType === 'prn') return [];
  if (!runsOn(med, date)) return [];

  if (med.scheduleType === 'fixed') {
    return [...new Set(med.times)].sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
  }

  // interval
  if (!med.intervalHours || med.intervalHours <= 0) return [];
  const start = timeToMinutes(med.windowStart ?? '08:00');
  const end = timeToMinutes(med.windowEnd ?? '22:00');
  const step = med.intervalHours * 60;
  const slots: string[] = [];
  for (let t = start; t <= end; t += step) slots.push(minutesToTime(t));
  return slots;
}

/** Monday-first array of the 7 dates in the calendar week containing `ref`. */
export function weekDays(ref: Date): Date[] {
  const day = ref.getDay();                 // 0 = Sun
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(ref);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() + mondayOffset);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}

/** Generates a continuous window of dates centered around `centerDate`. */
export function generateDateWindow(centerDate: Date, daysBefore: number, daysAfter: number): Date[] {
  const result: Date[] = [];
  const start = new Date(centerDate);
  start.setHours(0, 0, 0, 0);
  for (let i = -daysBefore; i <= daysAfter; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    result.push(d);
  }
  return result;
}

