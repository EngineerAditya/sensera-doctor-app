/**
 * lib/adherence.ts
 *
 * Pure medication-adherence math — no I/O. Turns a set of medications + the
 * doses taken over a date range into "expected vs taken" so Today can show a
 * quiet streak / percentage without a separate analytics screen.
 *
 * Rules:
 *   - PRN meds are excluded (they have no expected slots).
 *   - "taken" is intersected with the expected slot set and capped, so editing a
 *     schedule can never push adherence above 100%.
 *   - Days where nothing is expected don't break a streak (they're skipped).
 */

import { computeSlotsForDate, localDateKey } from './meds';
import type { DoseLog, Medication } from './api/medications';

export type Adherence = {
  /** Expected scheduled doses across the window. */
  expected: number;
  /** Of those, how many were taken. */
  taken: number;
  /** 0–100, rounded. 0 when nothing was expected. */
  percent: number;
  /** Consecutive days (ending today) where every expected dose was taken. */
  streak: number;
};

/** Build the set of expected `${medId}|${slot}` keys for a medication on a date. */
function expectedKeysForDate(meds: Medication[], date: Date): string[] {
  const keys: string[] = [];
  for (const med of meds) {
    if (med.scheduleType === 'prn') continue;
    for (const slot of computeSlotsForDate(med, date)) {
      keys.push(`${med.id}|${slot}`);
    }
  }
  return keys;
}

/**
 * Compute adherence over the last `days` calendar days ending on `endDate`.
 * `dosesByDate` maps a YYYY-MM-DD key to the doses taken that day.
 */
export function computeAdherence(
  meds: Medication[],
  dosesByDate: Map<string, DoseLog[]>,
  endDate: Date,
  days: number,
): Adherence {
  let expected = 0;
  let taken = 0;
  let streak = 0;
  let streakBroken = false;

  for (let i = 0; i < days; i++) {
    const date = new Date(endDate);
    date.setDate(endDate.getDate() - i);
    const dateKey = localDateKey(date);

    const expectedKeys = expectedKeysForDate(meds, date);
    if (expectedKeys.length === 0) continue; // skip empty days for both totals + streak

    const taken_ = new Set(
      (dosesByDate.get(dateKey) ?? [])
        .filter((d) => d.slot !== null)
        .map((d) => `${d.medicationId}|${d.slot}`),
    );

    const expectedSet = new Set(expectedKeys);
    const dayTaken = [...expectedSet].filter((k) => taken_.has(k)).length;

    expected += expectedSet.size;
    taken += dayTaken;

    // Streak: walk back from today; a day with a missed expected dose ends it.
    if (!streakBroken) {
      if (dayTaken >= expectedSet.size) streak += 1;
      else streakBroken = true;
    }
  }

  const percent = expected === 0 ? 0 : Math.round((taken / expected) * 100);
  return { expected, taken, percent, streak };
}
