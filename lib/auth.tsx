/**
 * lib/auth.tsx
 *
 * AuthContext for the DOCTOR app: a thin wrapper around Supabase auth + the
 * doctor_profiles row. Adapted from the patient app's AuthProvider.
 *
 * Two deliberate differences from the patient version:
 *   1. Loads the DOCTOR profile (doctor_profiles) instead of patient profiles.
 *      `profile === null && profileSettled` == "needs onboarding".
 *   2. FIXES the patient app's known cold-restart bug: the profile cache is now
 *      seeded from BOTH the getSession() restore path AND the
 *      onAuthStateChange(SIGNED_IN) path (the patient app seeded only the
 *      former, so a just-signed-in user on a cold, offline restart could land
 *      without their cached profile until the timed-out revalidate settled).
 *      Both paths funnel through bootstrapUser().
 *
 * Offline-first / cold-start contract (unchanged, and worth keeping):
 *   - `loading` clears as soon as we know the session state and have something
 *     to route on — it NEVER blocks on the network profile fetch.
 *   - We SEED the profile from the per-user cache, then revalidate in the
 *     background. A failed/timed-out fetch KEEPS the cached profile rather than
 *     nulling it (which would wrongly bounce an offline user to onboarding).
 *   - `profileSettled` tells AuthGate the profile state is authoritative.
 */

import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  fetchDoctorProfile,
  upsertDoctorProfile,
  type DoctorProfile,
  type DoctorProfilePayload,
} from './api/doctor';
import {
  configureGoogleSignIn,
  signInWithGoogle,
  signOut as apiSignOut,
  deleteAccountAndSignOut as apiDeleteAccount,
} from './api/auth';
import { identifyUser, reportError } from './errors';
import { CACHE_KEYS, clearUserCache, getCache, setCache } from './offlineCache';

export type UserProfile = DoctorProfile & { email: string };

// Cap how long we wait on the network profile fetch before declaring the
// profile state settled, so a black-hole network can't keep us in limbo.
const PROFILE_TIMEOUT_MS = 8000;

type AuthContextValue = {
  loading: boolean;
  /** True once the profile state is authoritative (fetch resolved or timed out). */
  profileSettled: boolean;
  /** True when the last profile fetch errored (cached value, if any, still shown). */
  profileError: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  email: string | null;

  signIn: () => Promise<void>;
  completeProfile: (data: DoctorProfilePayload) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Resolve to `undefined` if the promise doesn't settle within `ms`. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    p,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms)),
  ]);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [profileSettled, setProfileSettled] = useState(false);
  const [profileError, setProfileError] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  // Configure Google Sign-In once. Safe before the user signs in.
  useEffect(() => {
    try {
      configureGoogleSignIn();
    } catch (err) {
      console.warn('Google Sign-In not configured:', err);
    }
  }, []);

  // Bind Supabase's auto-refresh to AppState so backgrounded apps resume with a
  // valid JWT instead of waiting for the next failing request. Also revalidate
  // the profile on foreground so an out-of-band change (e.g. an admin running
  // verify_doctor while the app is backgrounded) is picked up without a relaunch.
  useEffect(() => {
    function handle(state: AppStateStatus) {
      if (state === 'active') {
        supabase.auth.startAutoRefresh();
        void refreshProfile();
      } else {
        supabase.auth.stopAutoRefresh();
      }
    }
    handle(AppState.currentState);
    const sub = AppState.addEventListener('change', handle);
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Restore session + listen for auth changes.
  useEffect(() => {
    let cancelled = false;

    /**
     * Fetch the profile and reconcile state + cache. On a successful null
     * response the doctor genuinely has no profile (→ onboarding). On error we
     * KEEP whatever we have (cached) so an offline user is never bounced.
     */
    async function loadProfile(u: User) {
      try {
        const p = await fetchDoctorProfile();
        if (cancelled) return;
        setProfileError(false);
        if (p) {
          setProfile({ ...p, email: u.email ?? '' });
          void setCache(u.id, CACHE_KEYS.profile, p);
        } else {
          setProfile(null);
        }
      } catch (err) {
        reportError(err, { stage: 'loadProfile' });
        if (!cancelled) setProfileError(true);
        // keep the cached/optimistic profile — do not null on transient failure
      }
    }

    function revalidateProfile(u: User) {
      void withTimeout(loadProfile(u), PROFILE_TIMEOUT_MS).finally(() => {
        if (cancelled) return;
        setProfileSettled(true);
        setLoading(false);
      });
    }

    // Seed from cache (so an onboarded doctor routes straight in / offline),
    // then revalidate. Used by BOTH the getSession and SIGNED_IN paths — this is
    // the fix for the patient app's cold-restart seed gap.
    async function bootstrapUser(u: User) {
      identifyUser({ id: u.id });
      const cached = await getCache<DoctorProfile>(u.id, CACHE_KEYS.profile);
      if (!cancelled && cached) {
        setProfile({ ...cached, email: u.email ?? '' });
        setLoading(false); // something authoritative-enough to route on
      }
      revalidateProfile(u);
    }

    supabase.auth.getSession().then(async ({ data: { session: s } }) => {
      if (cancelled) return;
      setSession(s);
      setUser(s?.user ?? null);

      if (!s?.user) {
        setProfileSettled(true);
        setLoading(false);
        return;
      }
      await bootstrapUser(s.user);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, s) => {
      if (cancelled) return;
      // INITIAL_SESSION duplicates the getSession() restore above — let that
      // path own the initial load to avoid a double bootstrap.
      if (event === 'INITIAL_SESSION') return;

      setSession(s);
      setUser(s?.user ?? null);

      if (s?.user) {
        void bootstrapUser(s.user);
      } else {
        identifyUser(null);
        setProfile(null);
        setProfileSettled(true);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function signIn() {
    await signInWithGoogle();
    // Auth listener picks up the new session and revalidates the profile.
  }

  async function completeProfile(data: DoctorProfilePayload) {
    await upsertDoctorProfile(data);
    await refreshProfile();
  }

  async function refreshProfile() {
    if (!user) return;
    try {
      const p = await fetchDoctorProfile();
      setProfileError(false);
      if (p) {
        setProfile({ ...p, email: user.email ?? '' });
        void setCache(user.id, CACHE_KEYS.profile, p);
      } else {
        setProfile(null);
      }
    } catch (err) {
      reportError(err, { stage: 'refreshProfile' });
      setProfileError(true);
    }
  }

  async function signOut() {
    const uid = user?.id;
    await apiSignOut();
    if (uid) await clearUserCache(uid);
    identifyUser(null);
    setSession(null);
    setUser(null);
    setProfile(null);
  }

  async function deleteAccount() {
    const uid = user?.id;
    await apiDeleteAccount();
    if (uid) await clearUserCache(uid);
    identifyUser(null);
    setSession(null);
    setUser(null);
    setProfile(null);
  }

  return (
    <AuthContext.Provider
      value={{
        loading,
        profileSettled,
        profileError,
        session,
        user,
        profile,
        email: user?.email ?? null,
        signIn,
        completeProfile,
        refreshProfile,
        signOut,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
