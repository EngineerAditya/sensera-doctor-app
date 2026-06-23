/**
 * lib/api/custom-vitals.ts
 *
 * User-defined vital metrics — Supabase `custom_vitals_definitions` (migration
 * 0013). A definition is just a name + unit (+ optional note); readings against
 * it live in `vitals` with kind='custom' and custom_definition_id set.
 *
 * Pass `ownerId` to read a linked family member's definitions (view-only via the
 * custom_vitals_select_shared RLS policy), mirroring listVitalsForDate.
 */

import { supabase } from '../supabase';
import { requireUserId } from './session';

export type CustomVitalDefinition = {
  id: string;
  vitalName: string;
  unitOfMeasurement: string;
  description: string | null;
  createdAt: string;
};

type Row = {
  id: string;
  vital_name: string;
  unit_of_measurement: string;
  description: string | null;
  created_at: string;
};

function rowToDef(row: Row): CustomVitalDefinition {
  return {
    id: row.id,
    vitalName: row.vital_name,
    unitOfMeasurement: row.unit_of_measurement,
    description: row.description,
    createdAt: row.created_at,
  };
}

const SELECT = 'id, vital_name, unit_of_measurement, description, created_at';

export async function listCustomVitalDefinitions(
  ownerId?: string,
): Promise<CustomVitalDefinition[]> {
  const targetId = ownerId ?? (await requireUserId());
  const { data, error } = await supabase
    .from('custom_vitals_definitions')
    .select(SELECT)
    .eq('patient_id', targetId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map(rowToDef);
}

export async function createCustomVitalDefinition(input: {
  vitalName: string;
  unitOfMeasurement: string;
  description?: string | null;
}): Promise<CustomVitalDefinition> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('custom_vitals_definitions')
    .insert({
      patient_id: userId,
      vital_name: input.vitalName.trim(),
      unit_of_measurement: input.unitOfMeasurement.trim(),
      description: input.description?.trim() || null,
    })
    .select(SELECT)
    .single();

  if (error) throw error;
  return rowToDef(data);
}

export async function deleteCustomVitalDefinition(id: string): Promise<void> {
  const { error } = await supabase.from('custom_vitals_definitions').delete().eq('id', id);
  if (error) throw error;
}
