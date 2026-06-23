/**
 * components/StructuredData.tsx
 *
 * Renders OCR `structured_data` (arbitrary jsonb from the worker) by SHAPE, not
 * by hard-coded keys, so richer worker output renders for free:
 *   - primitive            → a key/value row
 *   - array of objects      → a labelled table (e.g. lab results)
 *   - array of primitives   → comma-joined value row
 *   - nested object         → a titled section (recursed, depth-capped)
 *
 * If the worker emits the optional convention {schemaVersion, type, fields, tables}
 * we lean on it; otherwise we introspect the raw shape. Depth/item caps keep a
 * verbose or hostile payload from turning into a wall of text.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Json } from '../lib/database.types';
import { theme } from '../lib/theme';

const MAX_DEPTH = 3;
const MAX_ITEMS = 50;

type JsonObject = { [key: string]: Json | undefined };

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function humanize(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatScalar(v: Json | undefined): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.kv}>
      <Text style={styles.kvKey}>{label}</Text>
      <Text style={styles.kvValue}>{value}</Text>
    </View>
  );
}

function Table({ title, rows }: { title: string; rows: JsonObject[] }) {
  const columns = Array.from(
    rows.slice(0, MAX_ITEMS).reduce((set, row) => {
      Object.keys(row).forEach((k) => set.add(k));
      return set;
    }, new Set<string>()),
  ).slice(0, 4);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{humanize(title)}</Text>
      {rows.slice(0, MAX_ITEMS).map((row, i) => (
        <View key={i} style={styles.tableRow}>
          {columns.map((c) => (
            <KeyValue key={c} label={humanize(c)} value={formatScalar(row[c])} />
          ))}
        </View>
      ))}
    </View>
  );
}

function renderValue(label: string, value: Json | undefined, depth: number): React.ReactNode {
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (value.every((v) => isObject(v))) {
      return <Table key={label} title={label} rows={value as JsonObject[]} />;
    }
    return <KeyValue key={label} label={humanize(label)} value={value.map(formatScalar).join(', ')} />;
  }
  if (isObject(value)) {
    if (depth >= MAX_DEPTH) return null;
    return (
      <View key={label} style={styles.section}>
        <Text style={styles.sectionTitle}>{humanize(label)}</Text>
        {Object.entries(value)
          .slice(0, MAX_ITEMS)
          .map(([k, v]) => renderValue(k, v, depth + 1))}
      </View>
    );
  }
  return <KeyValue key={label} label={humanize(label)} value={formatScalar(value)} />;
}

export function StructuredData({ data }: { data: Json | null }) {
  if (!isObject(data)) return null;

  // Convention {fields, tables} is just a friendlier shape — fall through to the
  // generic introspection for anything else.
  const entries = Object.entries(data).filter(([k]) => k !== 'schemaVersion' && k !== 'type');
  if (entries.length === 0) return null;

  return (
    <View style={styles.root}>
      {entries.slice(0, MAX_ITEMS).map(([k, v]) => renderValue(k, v, 0))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 4 },
  section: { marginTop: 14 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSubtle,
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  tableRow: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 10,
    marginTop: 6,
  },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 5 },
  kvKey: { fontSize: 14, color: theme.colors.textMuted, flexShrink: 1 },
  kvValue: { fontSize: 14, color: theme.colors.text, fontWeight: '500', textAlign: 'right', flexShrink: 1 },
});
