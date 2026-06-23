/**
 * lib/api/documents.ts (doctor app)
 *
 * READ-ONLY access to a consented patient's documents. The doctor never uploads
 * or deletes files (those Drive-backed writes live in the patient app). All
 * reads are scoped to a patient via `ownerId` and gated by the `*_select_doctor`
 * RLS policies (migration 0015), so they return rows only while a consult
 * session is live.
 *
 * Semantic search uses the patient-scoped `match_patient_chunks` RPC (hard
 * `d.user_id = p_patient` filter) — NOT the patient app's caller-scoped
 * `match_document_chunks`, which would return nothing for a doctor and must
 * never be repurposed (cross-patient leak).
 *
 * v1 exposes document metadata + OCR text + structured data + summaries +
 * semantic chunks. Raw file bytes stay in the patient's Drive and are not
 * reachable here.
 */

import { supabase } from '../supabase';
import { embedQuery } from './ml';
import type { DocumentLabel } from '../constants';
import type { OcrStatus } from '../database.types';

export type Document = {
  id: string;
  driveFileId: string;
  driveWebUrl: string | null;
  fileName: string;
  label: DocumentLabel | null;
  mimeType: string;
  sizeBytes: number | null;
  pageCount: number | null;
  ocrStatus: OcrStatus;
  createdAt: string;
};

/** A semantic-search hit: a matching chunk of a patient document. */
export type ChunkMatch = {
  documentId: string;
  content: string | null;
  page: number | null;
  similarity: number;
  docLabel: string | null;
  docCreatedAt: string;
};

function rowToDocument(row: {
  id: string;
  drive_file_id: string;
  drive_web_url: string | null;
  file_name: string;
  label: string | null;
  mime_type: string;
  size_bytes: number | null;
  page_count: number | null;
  ocr_status: OcrStatus;
  created_at: string;
}): Document {
  return {
    id: row.id,
    driveFileId: row.drive_file_id,
    driveWebUrl: row.drive_web_url,
    fileName: row.file_name,
    label: (row.label as DocumentLabel | null) ?? null,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    pageCount: row.page_count,
    ocrStatus: row.ocr_status,
    createdAt: row.created_at,
  };
}

/** A consented patient's documents, newest first. RLS gates by active session. */
export async function listDocuments(ownerId: string): Promise<Document[]> {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('user_id', ownerId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToDocument);
}

/** A single document by id (RLS-gated). */
export async function getDocument(id: string): Promise<Document | null> {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToDocument(data) : null;
}

/**
 * Semantic passages across a patient's documents (nearest-first). Embeds the
 * query (same bge-m3 space as ingestion) and calls match_patient_chunks.
 */
export async function searchPatientChunks(
  ownerId: string,
  query: string,
  matchCount = 20,
): Promise<ChunkMatch[]> {
  const embedding = await embedQuery(query);
  const literal = `[${embedding.join(',')}]`;
  const { data, error } = await supabase.rpc('match_patient_chunks', {
    p_patient: ownerId,
    query_embedding: literal,
    match_count: matchCount,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{
    document_id: string;
    content: string | null;
    page: number | null;
    similarity: number;
    doc_label: string | null;
    doc_created_at: string;
  }>).map((r) => ({
    documentId: r.document_id,
    content: r.content,
    page: r.page,
    similarity: r.similarity,
    docLabel: r.doc_label,
    docCreatedAt: r.doc_created_at,
  }));
}

/**
 * Semantic search collapsed to distinct documents, best-match order — for a
 * "most relevant documents" list. Over-fetches chunks then dedupes by document.
 */
export async function searchPatientDocuments(
  ownerId: string,
  query: string,
  limit = 20,
): Promise<Document[]> {
  const matches = await searchPatientChunks(ownerId, query, 30);
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    if (!seen.has(m.documentId)) {
      seen.add(m.documentId);
      ids.push(m.documentId);
      if (ids.length >= limit) break;
    }
  }
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from('documents').select('*').in('id', ids);
  if (error) throw new Error(error.message);
  const byId = new Map((data ?? []).map((d) => [d.id, rowToDocument(d)]));
  return ids.map((id) => byId.get(id)).filter((d): d is Document => !!d);
}
