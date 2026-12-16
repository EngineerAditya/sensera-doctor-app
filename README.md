# Sensera Doctor

A companion app for clinicians to review a patient's health record during a consult. The doctor selects a clinic and enters a patient-issued code. The consult grants access for a limited time, with the permitted categories set by the session. This gives the doctor one place to review context from the [Sensera Patient app](https://github.com/EngineerAditya/sensera-patient-app).

## What the app does

- **Doctor onboarding.** Native Google sign-in, doctor profile registration, and management of multiple clinics with a default clinic.
- **Consult access.** A doctor redeems a six-digit code for the selected clinic. The session carries its own expiration and supports revocation. Supabase checks the session when deciding which patient data the doctor can read.
- **Record review.** The consult screen uses existing patient data for vitals, medication history and adherence, and document review. The app includes calls for document search and summaries when the shared services are configured.
- **Prescriptions.** The tab on `main` is a placeholder. The [prescription feature branch](https://github.com/EngineerAditya/sensera-doctor-app/tree/feat/prescriptions) contains issuing and viewing work, including PDF handling.

```mermaid
flowchart LR
    A["Patient creates a consult session"] --> B["Doctor redeems the code for a clinic"]
    B --> C["Supabase checks scope and expiry"]
    C --> D["Doctor reviews permitted records"]
    C --> E["Session expires or is revoked"]
```

The doctor repository contains the code redemption flow and the database function that creates a session. The patient app's default branch documents the patient-side consult flow as planned work. A complete two-app demo needs a configured backend and a way to issue the patient code.

## Engineering entry points

| Area | Where to start |
| --- | --- |
| Redeem a code and attach a clinic | [Redeem screen](app/redeem.tsx) and [consult API](lib/api/consult.ts) |
| Review a patient record | [Consult session screen](app/patient/%5BsessionId%5D.tsx) |
| Doctor identity and clinic records | [Migration 0014](supabase/migrations/0014_doctor_identity.sql) |
| Consult sessions and scoped access | [Migration 0015](supabase/migrations/0015_doctor_consult.sql) |
| Shared components and patient-app code | [Shared code notes](SHARED-FROM-PATIENT.md) |

## Local setup

This app uses Expo SDK 54, React Native 0.81, Expo Router, TypeScript, Supabase, and the shared Modal document service.

1. Run `npm ci` and copy [`.env.example`](.env.example) to `.env`. Use a development Supabase project with the patient schema, then apply the doctor migrations in order. Configure the shared document service if you want to try document search or summaries.
2. Set up native Google sign-in for this app. The Android package is `com.sensera.doctor`. Register the SHA-1 of the key that actually signs your build and set the Web OAuth client ID in `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
3. Create an Android development build with the [EAS configuration](eas.json). Native Google sign-in requires a development build. To type-check the TypeScript code, run `npm run typecheck`.

For local EAS builds, install the Android SDK and JDK 17. Register any Google Play App Signing fingerprint separately if deploying through Play. Keep signing keys and local credentials outside version control.
