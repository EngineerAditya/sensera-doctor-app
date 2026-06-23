/**
 * lib/api/ml.ts
 *
 * Client for the Sensera ML pipeline (Modal). Two calls:
 *   • triggerDocumentProcessing — POST a just-uploaded file for OCR/extraction/
 *     embedding. The ML service writes results to Supabase (service role) and
 *     flips documents.ocr_status; the app only polls. So this is fire-and-forget:
 *     a 202 means "accepted", results land asynchronously.
 *   • embedQuery — embed a search string with the SAME model used for chunks, so
 *     it's comparable for vector search.
 *
 * Config comes from EXPO_PUBLIC_MODAL_URL + EXPO_PUBLIC_SENSERA_API_KEY. When
 * unset, calls no-op (trigger) or throw a friendly error (search) so the app
 * still runs without the pipeline configured.
 */

import * as FileSystem from 'expo-file-system/legacy';
import type { DocumentLabel } from '../constants';

const MODAL_URL = process.env.EXPO_PUBLIC_MODAL_URL?.replace(/\/$/, '');
const API_KEY = process.env.EXPO_PUBLIC_SENSERA_API_KEY;

/** Whether the ML pipeline is configured (URL + key present). */
export function mlConfigured(): boolean {
  return !!MODAL_URL && !!API_KEY;
}

function headers(): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-API-Key': API_KEY as string };
}

/**
 * Ask the ML pipeline to process a document. Reads the local file as base64 and
 * POSTs it; the ML service does the heavy work async and writes the extraction +
 * chunks to Supabase, then flips ocr_status. Resolves once accepted (HTTP 2xx).
 * No-ops (with a warning) if the pipeline isn't configured.
 */
export async function triggerDocumentProcessing(
  documentId: string,
  label: DocumentLabel,
  mimeType: string,
  localUri: string,
): Promise<void> {
  if (!mlConfigured()) {
    console.warn('ML pipeline not configured (EXPO_PUBLIC_MODAL_URL / _SENSERA_API_KEY); skipping OCR.');
    return;
  }
  const fileBase64 = await FileSystem.readAsStringAsync(localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const res = await fetch(`${MODAL_URL}/process-document`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      document_id: documentId,
      label,
      mime_type: mimeType,
      file_base64: fileBase64,
    }),
  });
  if (!res.ok) {
    throw new Error(`OCR trigger failed (${res.status})`);
  }
}

/** Embed a search query into a dense vector via the same model used for chunks
 *  (BAAI/bge-m3 → 1024-d, normalized). Dimension comes from the server. */
export async function embedQuery(query: string): Promise<number[]> {
  if (!mlConfigured()) {
    throw new Error('Search is not available right now.');
  }
  const res = await fetch(`${MODAL_URL}/embed-query`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ query }),
  });
  if (!res.ok) {
    throw new Error(`Search failed (${res.status})`);
  }
  const data = (await res.json()) as { embedding?: number[] };
  if (!Array.isArray(data.embedding)) {
    throw new Error('Search returned no embedding');
  }
  return data.embedding;
}

export type DocumentSummary = {
  documentId: string;
  summary: string;
  summaryType: string;
  modelUsed: string;
  promptUsed: string;
};

/**
 * Summarize a processed document into plain-language text. Optionally focus the
 * summary with a user prompt (e.g. "focus on kidney results"). The ML service
 * reads the document's OCR text server-side, so this only needs the document id.
 * Synchronous — resolves with the summary (may take 10–40s on the 7B model).
 */
export async function summarizeDocument(
  documentId: string,
  prompt?: string | null,
): Promise<DocumentSummary> {
  if (!mlConfigured()) {
    throw new Error('Summarize is not available right now.');
  }
  const res = await fetch(`${MODAL_URL}/summarize-document`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ document_id: documentId, prompt: prompt?.trim() || null }),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { detail?: string })?.detail ?? '';
    } catch {
      // non-JSON error body — fall through to a generic message
    }
    if (res.status === 404) {
      throw new Error(detail || 'This document has no readable text to summarize yet.');
    }
    throw new Error(detail || `Summarize failed (${res.status})`);
  }
  const data = (await res.json()) as {
    document_id?: string;
    summary?: string;
    summary_type?: string;
    model_used?: string;
    prompt_used?: string;
  };
  if (!data.summary) throw new Error('The summary came back empty. Please try again.');
  return {
    documentId: data.document_id ?? documentId,
    summary: data.summary,
    summaryType: data.summary_type ?? 'patient',
    modelUsed: data.model_used ?? '',
    promptUsed: data.prompt_used ?? '',
  };
}
