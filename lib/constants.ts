/**
 * lib/constants.ts
 *
 * Shared constants used across the app.
 */

// ─── Document labels / types ──────────────────────────────────────────────────
// These map 1:1 to sub-folders created inside the user's Google Drive
// "Sensera" root folder.

export const DOCUMENT_LABELS = [
  'Lab Report',
  'Prescription',
  'Discharge Summary',
  'Imaging (X-ray / MRI / CT)',
  'Insurance',
  'Vaccination Record',
  'Other',
] as const;

export type DocumentLabel = (typeof DOCUMENT_LABELS)[number];

/** Maps each label to the Drive sub-folder name. */
export const LABEL_TO_FOLDER: Record<DocumentLabel, string> = {
  'Lab Report': 'Lab Reports',
  'Prescription': 'Prescriptions',
  'Discharge Summary': 'Discharge Summaries',
  'Imaging (X-ray / MRI / CT)': 'Imaging',
  'Insurance': 'Insurance',
  'Vaccination Record': 'Vaccination Records',
  'Other': 'Other',
};

// ─── Upload limits ──────────────────────────────────────────────────────────────
// Guard rails so a record never becomes a huge file the OCR pipeline chokes on.
// Tune freely — they're enforced in the compose/upload flow, not the DB.
export const MAX_DOC_PAGES = 15;                 // pages per record (image group)
export const MAX_DOC_BYTES = 25 * 1024 * 1024;   // 25 MB per uploaded file
