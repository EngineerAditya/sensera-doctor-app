# Shared from the patient app

The doctor app is a **separate repo** that copies (does not import) the patient
app's shared layer. Source: `/home/aditya/personal-dev/sensera` as of
**2026-06-21**. (The patient repo wasn't git-addressable from here, so no commit
hash — record one when porting future fixes.)

> **Drift rule:** when a copied file is fixed in the patient app, port the fix
> here manually. When a doctor file *intentionally* diverges, it's noted below.

## Copied verbatim (no changes)

| File | Notes |
|---|---|
| `lib/supabase.ts` | SecureStore adapter, same client config. Reads the SAME project URL/anon key. |
| `lib/offlineCache.ts` | Per-user AsyncStorage SWR cache (`sensera.cache.v1.<uid>.<key>`). |
| `lib/useQuery.ts` | Owned SWR hook + `usePagedQuery` (keyset pagination). |
| `lib/errors.ts` | Sentry init / `reportError` / `identifyUser` / `wrapApp`. |
| `lib/constants.ts` | Document labels, upload limits. |
| `lib/enums.ts` | BloodGroup / Gender runtime values. |
| `lib/mobile.ts` | libphonenumber E.164 helpers + country list. |
| `lib/pagination.ts` | Keyset cursor helpers. |
| `lib/api/session.ts` | `currentUserId` / `requireUserId`. |
| `components/Button.tsx` `TextField.tsx` `Chip.tsx` `CountryBadge.tsx` `CountryPickerModal.tsx` `BottomSheet.tsx` | Generic UI primitives (theme-only deps). |
| `assets/icon.png` `assets/adaptive-icon.png` | Placeholder marks until doctor branding exists. |
| `tsconfig.json` `metro.config.js` `eas.json` `.gitignore` `.easignore` `expo-env.d.ts` | Build config, parity with patient. |

## Adapted (intentional divergence)

| File | What changed |
|---|---|
| `lib/theme.ts` | Accent → deep navy `#1A365D` / `primaryLight #E6ECF4`. Everything else identical. |
| `lib/database.types.ts` | Patient tables mirrored + **new** `doctor_profiles`, `doctor_clinics`, `doctor_verification_status_enum`. Inlined `MedicationForm`/`ScheduleType` (patient kept them in `lib/meds.ts`, which the doctor app doesn't carry). |
| `lib/api/auth.ts` | **Drops Google Drive** entirely (no `drive.file` scope, no access-token storage, no Drive cleanup on delete). Only idToken → Supabase session. `deleteAccountAndSignOut` reuses the shared `delete_my_account()` RPC. |
| `lib/auth.tsx` | Loads the **doctor** profile (`doctor_profiles`) not patient profiles. **Fixes the cold-restart cache-seed gap** (seeds in both `getSession` and `onAuthStateChange(SIGNED_IN)` via `bootstrapUser`). Drops the offline dose-queue flush. |

## Doctor-only (no patient equivalent)

| File | Purpose |
|---|---|
| `lib/api/doctor.ts` | `doctor_profiles` + `doctor_clinics` CRUD; `completeDoctorOnboarding`. |
| `app/_layout.tsx` | Root providers + AuthGate (no med-reminder bootstrapping). |
| `app/index.tsx` | "Sensera for Doctors" sign-in. |
| `app/onboarding.tsx` | Identity + multi-clinic wizard (patient onboarding scaffold reused). |
| `app/(tabs)/_layout.tsx` + `patients.tsx` `prescriptions.tsx` `account.tsx` | Doctor tab shell (Ionicons). |
| `supabase/migrations/0014_doctor_identity.sql` | First doctor migration (shared project). |

## Deliberately NOT copied

Patient med-reminder / Drive / family / dose-queue modules: `lib/notifications.ts`,
`lib/doseQueue.ts`, `lib/useDoseActions.ts`, `lib/familyAlerts.ts`,
`lib/api/drive.ts`, `lib/api/family.ts`, `lib/api/google-token.ts`,
`lib/uploadDraft.ts`, and the patient PHR readers (`lib/api/medications.ts`,
`vitals.ts`, `documents.ts`, etc.). The PHR readers will be copied + adapted
(add `ownerId` overloads, route document search through `match_patient_chunks`)
in **Phase 1**.

## Phase 1 additions (consent/session read flow)

**Copied verbatim** (PHR readers + helpers — meds/vitals/custom-vitals already take `ownerId`):
`lib/api/medications.ts`, `lib/api/vitals.ts`, `lib/api/custom-vitals.ts`,
`lib/api/extractions.ts`, `lib/api/ml.ts`, `lib/adherence.ts`, `lib/vitals-config.ts`,
`lib/vitals-stats.ts`, `lib/meds.ts`, `lib/missed.ts`, `components/StructuredData.tsx`.

**Adapted:** `lib/api/documents.ts` — rewritten read-only: dropped the Drive
upload/delete paths; `listDocuments(ownerId)`, `getDocument(id)`, and semantic
search routed through the patient-scoped `match_patient_chunks` RPC (never
`match_document_chunks`).

**Doctor-only new:** `lib/api/consult.ts` (redeem/revoke/extend/list sessions +
`get_consult_profile` + `getLatestVitals`), `lib/clinic.tsx` (clinic context),
`app/redeem.tsx`, `app/patient/[sessionId].tsx`, rewritten `app/(tabs)/patients.tsx`,
`supabase/migrations/0015_doctor_consult.sql`.

**Patient-app changes (in `/home/aditya/personal-dev/sensera`, additive):**
`lib/api/consult.ts` (create/revoke/view), `app/share-records.tsx` (the "Share my
records" screen), a nav row in `app/profile.tsx`, and consult types in
`lib/database.types.ts`. Nothing existing was altered; patient app typechecks clean.
