/**
 * lib/missed.ts
 *
 * Deriving MISSED doses. There is no stored "missed" row — a dose is missed when
 * a scheduled, non-PRN slot's time has passed (plus an optional grace window) and
 * no medication_doses row exists for it. Two callers, two grace values:
 *
 *   - Today (patient): grace 0 — highlight a slot the moment it's overdue.
 *   - Caregiver alert: grace = the escalation window (so family is only told once
 *     the patient's own re-reminders have had their chance).
 *
 * Pure + side-effect free so it's trivially testable and reusable on either side
 * of a family link (the dose list is already ownerId-scoped by the API layer).
 */

import { computeSlotsForDate, localDateKey, timeToMinutes } from './meds';
import type { DoseLog, Medication } from './api/medications';

export type MissedDose = {
  med: Medication;
  slot: string;            // HH:MM
  scheduledMinutes: number; // minutes since local midnight, for sorting
};

/**
 * Missed slots for `date`, evaluated against `now`. Past days count every slot;
 * today counts slots whose time + grace is before now; future days count none.
 */
export function computeMissedDoses(
  meds: Medication[],
  doses: DoseLog[],
  date: Date,
  now: Date,
  graceMinutes = 0,
): MissedDose[] {
  const dateKey = localDateKey(date);
  const todayKey = localDateKey(now);
  if (dateKey > todayKey) return []; // future day — nothing missed yet

  const isToday = dateKey === todayKey;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  // Taken/skipped slots for this date (PRN doses have slot null and don't count).
  const recorded = new Set(
    doses.filter((d) => d.slot != null).map((d) => `${d.medicationId}|${d.slot}`),
  );

  const missed: MissedDose[] = [];
  for (const med of meds) {
    if (!med.active || med.scheduleType === 'prn') continue;
    for (const slot of computeSlotsForDate(med, date)) {
      if (recorded.has(`${med.id}|${slot}`)) continue;
      const slotMinutes = timeToMinutes(slot);
      // Whole past day is overdue; today only once the slot+grace has elapsed.
      if (!isToday || slotMinutes + graceMinutes < nowMinutes) {
        missed.push({ med, slot, scheduledMinutes: slotMinutes });
      }
    }
  }
  return missed.sort((a, b) => a.scheduledMinutes - b.scheduledMinutes);
}

/** Stable per-slot key for dedupe / "already notified" tracking. */
export function missedKey(dateKey: string, medicationId: string, slot: string): string {
  return `${dateKey}|${medicationId}|${slot}`;
}
