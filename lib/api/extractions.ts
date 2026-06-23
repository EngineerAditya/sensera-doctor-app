/**
 * lib/api/extractions.ts
 *
 * The CLIENT side of the OCR contract. The service-role worker is the only thing
 * that writes `document_extractions`; the client only READS them (via the
 * existing RLS select-through-parent policy) and can ask for a re-run by
 * flipping documents.ocr_status back to 'pending' (an own-row UPDATE it's allowed
 * to make). It never writes extraction rows.
 *
 * See docs/ocr-worker-contract.md for the full state machine.
 */

import { supabase } from '../supabase';
import type { Json } from '../database.types';

export type Extraction = {
  id: string;
  rawText: string | null;
  structuredData: Json | null;
  ocrEngine: string | null;
  confidence: number | null;
  error: string | null;
  createdAt: string;
};

type ExtractionRow = {
  id: string;
  raw_text: string | null;
  structured_data: Json | null;
  ocr_engine: string | null;
  confidence: number | null;
  error: string | null;
  created_at: string;
};

function rowToExtraction(row: ExtractionRow): Extraction {
  return {
    id: row.id,
    rawText: row.raw_text,
    structuredData: row.structured_data,
    ocrEngine: row.ocr_engine,
    confidence: row.confidence,
    error: row.error,
    createdAt: row.created_at,
  };
}

/**
 * The most recent extraction for a document, or null. A document can have
 * multiple extraction rows (e.g. a re-run with a better model) — always take the
 * newest, and key the UI off documents.ocr_status, not off this row's presence.
 */
export async function latestExtraction(documentId: string): Promise<Extraction | null> {
  const { data, error } = await supabase
    .from('document_extractions')
    .select('id, raw_text, structured_data, ocr_engine, confidence, error, created_at')
    .eq('document_id', documentId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? rowToExtraction(data) : null;
}

/**
 * Ask the worker to (re)process a document by resetting its status to 'pending'.
 * This is the ONLY write the client makes — allowed by documents_update_own.
 * Reusable for retry-after-failure, model upgrades, or bulk re-OCR.
 */
export async function retryOcr(documentId: string): Promise<void> {
  const { error } = await supabase
    .from('documents')
    .update({ ocr_status: 'pending' })
    .eq('id', documentId);
  if (error) throw error;
}
