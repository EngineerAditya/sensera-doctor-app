/**
 * lib/offlineCache.ts
 *
 * Per-user, offline-first read cache backed by AsyncStorage. The app caches the
 * signed-in user's OWN data (profile, meds, today's doses/vitals) so it can cold-
 * start and render with no internet, then revalidate in the background.
 *
 * Privacy rules (load-bearing):
 *   - Keys are namespaced per user: `sensera.cache.v1.<userId>.<key>`.
 *   - Only the SIGNED-IN user's own data is cached here — never a family
 *     member's data (that stays online-only).
 *   - clearUserCache() runs on sign-out / account deletion so nothing leaks to
 *     the next user on a shared device.
 *   - This is plaintext storage: cache only non-secret synced data. Supabase
 *     session tokens stay in expo-secure-store (see lib/supabase.ts).
 *
 * All operations are best-effort: a storage failure never throws into the UI —
 * it just behaves as a cache miss.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'sensera.cache.v1';
const CACHE_VERSION = 1;

/** Stable key names. Date-scoped entries are functions of the local date key. */
export const CACHE_KEYS = {
  profile: 'profile',
  medications: 'medications',
  doses: (dateKey: string) => `doses.${dateKey}`,
  vitals: (dateKey: string) => `vitals.${dateKey}`,
  range: (endKey: string) => `range.${endKey}`,
  activeMeds: 'active-meds-summary',
} as const;

type Envelope<T> = { version: number; ts: number; data: T };

function storageKey(userId: string, key: string): string {
  return `${PREFIX}.${userId}.${key}`;
}

/** Read a cached value for a user. Returns null on miss, version drift, or error. */
export async function getCache<T>(userId: string, key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId, key));
    if (!raw) return null;
    const env = JSON.parse(raw) as Envelope<T>;
    if (env.version !== CACHE_VERSION) return null;
    return env.data;
  } catch {
    return null;
  }
}

/** Write a cached value for a user. Silently no-ops on failure. */
export async function setCache<T>(userId: string, key: string, data: T): Promise<void> {
  try {
    const env: Envelope<T> = { version: CACHE_VERSION, ts: Date.now(), data };
    await AsyncStorage.setItem(storageKey(userId, key), JSON.stringify(env));
  } catch {
    // best-effort cache; ignore
  }
}

/** Remove every cached entry for a user (sign-out / delete). */
export async function clearUserCache(userId: string): Promise<void> {
  try {
    const all = await AsyncStorage.getAllKeys();
    const mine = all.filter((k) => k.startsWith(`${PREFIX}.${userId}.`));
    if (mine.length) await AsyncStorage.multiRemove(mine);
  } catch {
    // best-effort; ignore
  }
}
