/**
 * lib/api/session.ts
 *
 * The single place that resolves the current user's id from the locally
 * persisted Supabase session. getSession() reads from secure storage (no
 * network round-trip), which is what we want — RLS revalidates the JWT
 * server-side anyway, and it keeps these helpers usable offline.
 *
 * Extracted here so medications.ts / vitals.ts / profile.ts share one
 * implementation instead of each copying it.
 */

import { supabase } from '../supabase';

/** Current user's id, or null when there is no session (signed out / offline-no-session). */
export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/** Current user's id, throwing when unauthenticated. Use for writes. */
export async function requireUserId(): Promise<string> {
  const userId = await currentUserId();
  if (!userId) throw new Error('Not authenticated');
  return userId;
}
