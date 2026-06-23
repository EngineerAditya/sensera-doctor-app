/**
 * lib/storage.ts
 *
 * Enum-shaped constants used by the onboarding UI.
 * (These mirror the matching Postgres enums in Supabase.)
 */

export const BLOOD_GROUPS = [
  'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-',
] as const;

export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const GENDERS = [
  'male', 'female', 'other', 'prefer_not_to_say',
] as const;

export type Gender = (typeof GENDERS)[number];

export const GENDER_LABELS: Record<Gender, string> = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
  prefer_not_to_say: 'Prefer not to say',
};
