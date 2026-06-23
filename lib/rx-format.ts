/**
 * lib/rx-format.ts
 *
 * Pure presentation helpers that turn a prescription line into human strings.
 * Shared by the PDF template (lib/rx-pdf.ts), the prescription detail screen,
 * and the prescribe-review step so they never drift. No I/O, no JSX.
 */

import {
  FORM_LABELS,
  WEEKDAY_SHORT,
  formatSlot,
  type MedicationForm,
  type ScheduleType,
} from './meds';

export type RxLine = {
  name: string;
  dosageAmount: number | null;
  dosageUnit: string | null;
  form: MedicationForm;
  scheduleType: ScheduleType;
  times: string[];
  daysOfWeek: number[];
  intervalHours: number | null;
  durationDays: number | null;
  instructions: string | null;
};

/** "500 mg" (strength), or '' when no dosage is recorded. */
export function strengthText(item: Pick<RxLine, 'dosageAmount' | 'dosageUnit'>): string {
  if (item.dosageAmount == null) return '';
  return `${item.dosageAmount}${item.dosageUnit ? ` ${item.dosageUnit}` : ''}`.trim();
}

/** Days suffix like " (Mon, Wed)" — empty when the line runs every day. */
function daysSuffix(days: number[]): string {
  if (!days.length) return '';
  const labels = [...days].sort((a, b) => a - b).map((d) => WEEKDAY_SHORT[d] ?? '');
  return ` (${labels.filter(Boolean).join(', ')})`;
}

/** How often: "8:00 AM, 8:00 PM", "Every 6h", or "As needed". */
export function frequencyText(
  item: Pick<RxLine, 'scheduleType' | 'times' | 'intervalHours' | 'daysOfWeek'>,
): string {
  if (item.scheduleType === 'prn') return 'As needed';
  if (item.scheduleType === 'interval') {
    return item.intervalHours ? `Every ${item.intervalHours}h${daysSuffix(item.daysOfWeek)}` : 'At intervals';
  }
  const times = item.times.length
    ? item.times.map(formatSlot).join(', ')
    : 'As directed';
  return `${times}${daysSuffix(item.daysOfWeek)}`;
}

/** "for 5 days", or '' when ongoing. */
export function durationText(item: Pick<RxLine, 'durationDays'>): string {
  if (!item.durationDays || item.durationDays <= 0) return '';
  return `for ${item.durationDays} ${item.durationDays === 1 ? 'day' : 'days'}`;
}

/** The dose column: "500 mg · Tablet" (strength and/or form). */
export function doseColumnText(item: Pick<RxLine, 'dosageAmount' | 'dosageUnit' | 'form'>): string {
  return [strengthText(item), FORM_LABELS[item.form]].filter(Boolean).join('  ·  ');
}

/** The directions column: frequency + duration + instructions, joined. */
export function directionsText(item: RxLine): string {
  return [frequencyText(item), durationText(item), item.instructions?.trim() || null]
    .filter(Boolean)
    .join('  ·  ');
}
