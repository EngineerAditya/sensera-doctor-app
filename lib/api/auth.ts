/**
 * lib/api/auth.ts
 *
 * Native Google Sign-In + Supabase session exchange + account lifecycle for the
 * DOCTOR app.
 *
 * Difference from the patient app: the doctor app does NOT touch Google Drive,
 * so it requests NO Drive scope and stores no Google access token. We only need
 * the idToken to mint a Supabase session.
 *
 * Flow (sign-in):
 *   1. GoogleSignin.signIn() opens the native Android bottom sheet.
 *   2. We get back an idToken.
 *   3. Supabase exchanges the idToken for a session, persisted via SecureStore.
 *
 * Google Cloud Console needs BOTH a Web OAuth client (its ID is used here, via
 * EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) AND an Android OAuth client registered for
 * package `com.sensera.doctor` with the EAS keystore SHA-1. Without the Android
 * client, sign-in errors out with DEVELOPER_ERROR (statusCode 10).
 */

import {
  GoogleSignin,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { supabase } from '../supabase';

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

let configured = false;

/** One-time configuration. Safe to call multiple times. */
export function configureGoogleSignIn(): void {
  if (configured) return;
  if (!WEB_CLIENT_ID) {
    throw new Error(
      'Missing EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID. Set it in .env / EAS env.',
    );
  }
  GoogleSignin.configure({
    webClientId: WEB_CLIENT_ID,
    // No Drive scope — the doctor app never writes the patient's Drive files.
    offlineAccess: false,
  });
  configured = true;
}

export class GoogleSignInCancelledError extends Error {
  constructor() {
    super('Sign-in cancelled');
    this.name = 'GoogleSignInCancelledError';
  }
}

/**
 * Open the native Google sign-in sheet, then create a Supabase session from the
 * returned idToken. Throws GoogleSignInCancelledError if the user dismisses it.
 */
export async function signInWithGoogle(): Promise<void> {
  configureGoogleSignIn();

  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

  const response = await GoogleSignin.signIn();

  if (response.type !== 'success' || !response.data) {
    throw new GoogleSignInCancelledError();
  }

  const idToken = response.data.idToken;
  if (!idToken) throw new Error('Google did not return an ID token');

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error) throw error;
}

/** Sign out of Google + Supabase. */
export async function signOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // best-effort
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * Permanently delete the doctor's account.
 *
 * `delete_my_account()` (shared SECURITY DEFINER RPC, patient migration 0001)
 * deletes the caller's auth.users row; the doctor_profiles + doctor_clinics rows
 * cascade via their `on delete cascade` FK to auth.users. Throws if the RPC
 * fails so the caller can surface an error; local cleanup is best-effort.
 */
export async function deleteAccountAndSignOut(): Promise<void> {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw error;

  try {
    await GoogleSignin.signOut();
  } catch {
    // best-effort
  }
  try {
    await GoogleSignin.revokeAccess();
  } catch {
    // best-effort
  }
  await supabase.auth.signOut();
}

// Re-export for callers that want to introspect Google error codes.
export { statusCodes as googleStatusCodes };
