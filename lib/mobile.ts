/**
 * lib/mobile.ts
 *
 * Phone number helpers backed by libphonenumber-js (Google's reference
 * library for E.164 parsing + per-country validation).
 *
 * Why libphonenumber instead of a regex:
 *   - India numbers are exactly 10 digits, UK ~10, UAE ~9. A "6–15 digits"
 *     regex accepts garbage like '+91 123' that the DB then has to live with.
 *   - libphonenumber knows the right rules per country (length, prefixes,
 *     leading-zero conventions) and formats consistently into E.164.
 *
 * We use the /min build (~150KB) — covers all countries with less metadata
 * than /max but still does the validation we need.
 */

import {
  parsePhoneNumber,
  isValidPhoneNumber,
  type CountryCode,
} from 'libphonenumber-js/min';

export type Country = {
  code: CountryCode;  // ISO 3166-1 alpha-2 — passed to libphonenumber + shown as a badge
  name: string;
  dialCode: string;   // includes the '+', display only
};

// No flag emoji (per the no-emoji rule) — the ISO `code` is rendered as a
// crafted 2-letter badge via components/CountryBadge.
export const COUNTRIES: Country[] = [
  { code: 'IN', name: 'India',          dialCode: '+91'  },
  { code: 'US', name: 'United States',  dialCode: '+1'   },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44'  },
  { code: 'CA', name: 'Canada',         dialCode: '+1'   },
  { code: 'AU', name: 'Australia',      dialCode: '+61'  },
  { code: 'AE', name: 'UAE',            dialCode: '+971' },
  { code: 'SG', name: 'Singapore',      dialCode: '+65'  },
];

export const DEFAULT_COUNTRY: Country = COUNTRIES[0];

export function stripDigits(input: string): string {
  return input.replace(/\D/g, '');
}

/**
 * Parse user input for a given country into canonical E.164.
 * Returns null when the input isn't a valid mobile number for that country.
 *
 * Examples (country = IN):
 *   '9876543210'     → '+919876543210'
 *   '98765 43210'    → '+919876543210'
 *   '123'            → null  (too short)
 *   '+91 98765 43210' → '+919876543210' (libphonenumber handles the prefix)
 */
export function toE164(country: Country, input: string): string | null {
  try {
    const parsed = parsePhoneNumber(input, country.code);
    if (parsed && parsed.isValid()) return parsed.format('E.164');
  } catch {
    // libphonenumber throws on malformed input — treat as invalid.
  }
  return null;
}

/**
 * Validate a string that's already supposed to be in E.164 form
 * (e.g. one we read back from Supabase or accepted from another source).
 */
export function isValidE164(value: string): boolean {
  try {
    return isValidPhoneNumber(value);
  } catch {
    return false;
  }
}

/** Reverse: given an E.164 string, pick out the country + local digits. */
export function parseE164(e164: string): { country: Country; local: string } | null {
  try {
    const parsed = parsePhoneNumber(e164);
    if (!parsed) return null;
    const country = COUNTRIES.find((c) => c.code === parsed.country);
    if (!country) return null;
    return { country, local: parsed.nationalNumber };
  } catch {
    return null;
  }
}
