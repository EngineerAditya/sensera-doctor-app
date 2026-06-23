# Sensera Doctor

A companion app for doctors that shares the **same Supabase project** and **same
Modal ML service** as the Sensera patient app. A doctor opens a patient's record
with the patient's **time-boxed, revocable consent**, reviews documents / vitals
/ medication history, and writes a **digital, immutable prescription**.

- **Stack:** Expo SDK 54, React Native 0.81, expo-router (typed routes), New
  Architecture, TypeScript strict — matched to the patient app.
- **Accent:** deep navy `#1A365D` (patient app uses sage `#4A8076`). Icons:
  Ionicons. Everything else is the patient app's warm, minimal design language.
- **Package:** `com.sensera.doctor`. Scheme: `senseradoctor`.

## What's built (Phase 0)

- Google sign-in → Supabase session (SecureStore), AppState-bound auto-refresh.
- AuthProvider + AuthGate (sign-in → onboarding → tabs), with the patient app's
  **cold-restart cache-seed bug fixed** (seeds from cache in both the
  `getSession` and `onAuthStateChange(SIGNED_IN)` paths).
- Onboarding: doctor identity (name, specialty, registration/license, mobile) +
  **multi-clinic** registration with a default.
- Tabs: Patients (Phase 1 entry point), Prescriptions (issued Rx list → detail →
  PDF), Account (profile, clinics, verification status + "Get verified", sign out,
  delete).
- Migration `0014_doctor_identity.sql` — `doctor_profiles` + `doctor_clinics`
  (RLS own-row; `verification_status` pinned by trigger; single-default clinic).

## Roadmap

- **Phase 1 — consented PHR read.** Patient-initiated OTP session → `has_doctor_access`
  gate + `*_select_doctor` policies → read meds/vitals/documents via `ownerId`
  readers + `get_consult_profile` + a patient-scoped `match_patient_chunks`
  (vector(1024)) RPC for semantic search + per-doc summaries. (migration 0015)
- **Phase 2 — prescriptions.** ✅ Built. In-app doctor **verification** (submit →
  admin `verify_doctor`) gates issuance (migration 0016). A verified doctor, during
  an active session, writes an auto-filled Rx (lines mirror the `medications`
  schema) → immutable, append-only `prescriptions` + `prescription_items`
  (migration 0017) → `expo-print` PDF, regenerated on demand from the frozen row →
  readable by the patient (patient-repo work pending; see `SHARED-FROM-PATIENT.md`).

See `../sensera/docs/doctor-app-handoff.md` for the full design.

## Setup

1. `npm install`
2. Copy `.env.example` → `.env`. Supabase + Modal values are the **same** as the
   patient app; create the doctor app's **own** Google Web OAuth client for
   `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
3. `eas init` (creates the doctor app's own EAS project id) and create its own
   Android OAuth client (package `com.sensera.doctor` + EAS keystore SHA-1).
4. Apply `supabase/migrations/0014`–`0017` in order in the **shared** Supabase
   project's SQL Editor (patient migrations 0001–0013 are untouched). To verify a
   doctor (admin), run as the **service role**:
   `select verify_doctor('<doctor-uuid>', true);` (or `false, '<reason>'` to reject).
5. `npm run android` (a dev build is required — native Google Sign-In can't run
   in Expo Go).

## Signing & SHA-1 (Google Sign-In)

**Build workflow: `eas build --local` for dev, EAS builds for prod** — we do NOT
use `expo run:android`. Both paths run the EAS pipeline with
`credentialsSource: local`, so both sign with the same keystore
(`credentials/sensera-doctor.jks`). Its SHA-1 must be registered as an **Android
OAuth client** (package `com.sensera.doctor`) in Google Cloud, or native sign-in
fails with `DEVELOPER_ERROR 10`. The app code only ever uses the **Web** client
ID (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`); the Android client ID just needs to exist.

| Build path | Command | Signing keystore | SHA-1 |
|---|---|---|---|
| **Local dev build** | `eas build --local -p android --profile development` | `credentials/sensera-doctor.jks` | `8C:23:2E:8D:93:EA:CF:87:99:92:72:F6:A5:B3:13:80:06:DF:D3:3C` ✅ registered |
| **Prod (direct APK)** | `eas build -p android --profile production` (or `--local`) | same `credentials/sensera-doctor.jks` | `8C:23…` (same — already registered) |
| **Prod (Play Store)** | `production` AAB + Google Play App Signing | Google-managed (re-signs) | add the **Play Console → Setup → App signing** SHA-1 at publish time |

- One keystore covers local-dev + prod, so **`8C:23…` is the only SHA-1 needed**
  (already registered). The Android debug keystore (`expo run:android`) is not
  used in this project.
- `credentials/sensera-doctor.jks` + `credentials.json` are git-ignored —
  **back them up**; losing them after publishing means you can't ship updates.
- `eas build --local` needs the Android SDK + JDK 17 on the build machine.
- **Local-build memory note:** on a memory-constrained machine, a default
  `eas build --local` compiles native code for all 4 ABIs in parallel and can be
  OOM-killed mid-build (silent death, no new APK). Build a single ABI + throttle
  Gradle:
  ```
  EAS_NO_VCS=1 \
  ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a \
  GRADLE_OPTS="-Dorg.gradle.parallel=false -Dorg.gradle.workers.max=2 -Dorg.gradle.jvmargs=-Xmx4g" \
  npx eas-cli build --local -p android --profile preview --non-interactive --output ./build-preview.apk
  ```
  `arm64-v8a` covers every real phone. Drop the ABI override only for a
  multi-ABI store build (do that as a cloud `eas build`, which has no local
  memory limit).

## Shared code

See `SHARED-FROM-PATIENT.md` for every file copied from the patient app and how
the doctor-specific files differ.
