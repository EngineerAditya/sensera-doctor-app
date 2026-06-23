/**
 * lib/errors.ts
 *
 * One place that decides what to do with thrown errors.
 *
 * In dev: console.error, full stack.
 * In prod: forward to Sentry IF EXPO_PUBLIC_SENTRY_DSN is configured.
 *
 * Add `extra` context (e.g. which API call failed) — it lights up in the
 * Sentry sidebar. Avoid putting PII in there: no emails, mobile numbers,
 * raw user-supplied text.
 */

import * as Sentry from '@sentry/react-native';

const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

let inited = false;

/** Initialise Sentry once at app entry. No-op when DSN isn't set. */
export function initErrorReporting(): void {
  if (inited) return;
  inited = true;

  if (!SENTRY_DSN) return;

  Sentry.init({
    dsn: SENTRY_DSN,
    enabled: !__DEV__,
    tracesSampleRate: 0.05,
    // Don't sample replays for now — bandwidth-heavy on mobile.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
  });
}

/**
 * Log an error. Always writes to the console. Forwards to Sentry when
 * configured. `extra` is attached as event metadata.
 */
export function reportError(err: unknown, extra?: Record<string, unknown>): void {
  if (__DEV__) {
    console.error(err, extra);
  }
  if (SENTRY_DSN) {
    Sentry.captureException(err, extra ? { extra } : undefined);
  }
}

/**
 * Set the current user on Sentry events. Call after sign-in, pass null on sign-out.
 * Only the opaque user id is forwarded — health-app PII (email, etc.) must not
 * leak to a third-party logger.
 */
export function identifyUser(user: { id: string } | null): void {
  if (!SENTRY_DSN) return;
  if (user) {
    Sentry.setUser({ id: user.id });
  } else {
    Sentry.setUser(null);
  }
}

export const wrapApp = SENTRY_DSN ? Sentry.wrap : <T,>(c: T) => c;
