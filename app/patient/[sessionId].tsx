import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather, Ionicons } from '@expo/vector-icons';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { StructuredData } from '../../components/StructuredData';
import {
  ageFromDob,
  extendSession,
  getConsultProfile,
  getLatestVitals,
  getSession,
  isSessionLive,
  revokeSession,
  type ConsultPatientProfile,
  type ConsultSession,
} from '../../lib/api/consult';
import {
  listDosesForRange,
  listMedications,
  type DoseLog,
  type Medication,
} from '../../lib/api/medications';
import { listCustomVitalDefinitions } from '../../lib/api/custom-vitals';
import { listDocuments, searchPatientDocuments, type Document } from '../../lib/api/documents';
import { latestExtraction, type Extraction } from '../../lib/api/extractions';
import { summarizeDocument } from '../../lib/api/ml';
import { computeAdherence, type Adherence } from '../../lib/adherence';
import { localDateKey } from '../../lib/meds';
import { contextLabel, VITALS } from '../../lib/vitals-config';
import type { Vital } from '../../lib/api/vitals';
import { theme } from '../../lib/theme';

type Tab = 'overview' | 'documents';

function remainingLabel(validUntil: string | null, now: number): string {
  if (!validUntil) return '';
  const ms = new Date(validUntil).getTime() - now;
  if (ms <= 0) return '0:00';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function scheduleSummary(m: Medication): string {
  if (m.scheduleType === 'prn') return 'As needed';
  if (m.scheduleType === 'interval' && m.intervalHours) return `Every ${m.intervalHours}h`;
  if (m.times.length) return m.times.join(', ');
  return 'Scheduled';
}

export default function PatientRecord() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();

  const [session, setSession] = useState<ConsultSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [tab, setTab] = useState<Tab>('overview');

  const [profile, setProfile] = useState<ConsultPatientProfile | null>(null);
  const [meds, setMeds] = useState<Medication[]>([]);
  const [adherence, setAdherence] = useState<Adherence | null>(null);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [customNames, setCustomNames] = useState<Map<string, { name: string; unit: string }>>(
    new Map(),
  );
  const [docs, setDocs] = useState<Document[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // Document search + detail
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Document[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<Document | null>(null);

  const live = session ? isSessionLive({ status: session.status, validUntil: session.validUntil }) : false;
  // Recompute liveness against the ticking clock (covers in-screen expiry).
  const liveNow =
    live && !!session?.validUntil && new Date(session.validUntil).getTime() > now;

  const loadData = useCallback(async (patientId: string) => {
    setDataLoading(true);
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 13);
    const startKey = localDateKey(start);
    const endKey = localDateKey(end);

    const [p, m, doses, v, defs, d] = await Promise.allSettled([
      getConsultProfile(patientId),
      listMedications(patientId),
      listDosesForRange(startKey, endKey, patientId),
      getLatestVitals(patientId),
      listCustomVitalDefinitions(patientId),
      listDocuments(patientId),
    ]);

    if (p.status === 'fulfilled') setProfile(p.value);
    if (v.status === 'fulfilled') setVitals(v.value);
    if (d.status === 'fulfilled') setDocs(d.value);
    if (defs.status === 'fulfilled') {
      setCustomNames(
        new Map(defs.value.map((x) => [x.id, { name: x.vitalName, unit: x.unitOfMeasurement }])),
      );
    }
    if (m.status === 'fulfilled') {
      setMeds(m.value);
      const dosesByDate = new Map<string, DoseLog[]>();
      if (doses.status === 'fulfilled') {
        for (const dose of doses.value) {
          const arr = dosesByDate.get(dose.scheduledDate) ?? [];
          arr.push(dose);
          dosesByDate.set(dose.scheduledDate, arr);
        }
      }
      setAdherence(computeAdherence(m.value, dosesByDate, end, 14));
    }
    setDataLoading(false);
  }, []);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const s = await getSession(sessionId);
      setSession(s);
      if (s && isSessionLive({ status: s.status, validUntil: s.validUntil })) {
        await loadData(s.patientId);
      }
    } finally {
      setLoading(false);
    }
  }, [sessionId, loadData]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!liveNow) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [liveNow]);

  async function onExtend() {
    if (!session) return;
    try {
      const until = await extendSession(session.id, 30);
      setSession({ ...session, validUntil: until, status: 'active' });
      setNow(Date.now());
    } catch (err) {
      Alert.alert('Could not extend', err instanceof Error ? err.message : 'Try again.');
    }
  }

  function onEnd() {
    if (!session) return;
    Alert.alert('End session', 'End this consultation and close access?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End',
        style: 'destructive',
        onPress: async () => {
          try {
            await revokeSession(session.id);
          } catch {
            // ignore — navigating away regardless
          }
          router.back();
        },
      },
    ]);
  }

  async function runSearch() {
    if (!session || !search.trim()) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      setSearchResults(await searchPatientDocuments(session.patientId, search.trim()));
    } catch (err) {
      Alert.alert('Search failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSearching(false);
    }
  }

  const age = ageFromDob(session?.patientDob ?? profile?.dateOfBirth ?? null);
  const displayName = profile?.name ?? session?.patientName ?? 'Patient';
  const gender = profile?.gender ?? session?.patientGender ?? null;
  const metaBits = [
    age != null ? `${age} yrs` : null,
    gender ? gender[0].toUpperCase() + gender.slice(1) : null,
    profile?.bloodGroup ?? null,
  ].filter(Boolean);

  if (loading) {
    return (
      <SafeAreaView style={[styles.root, styles.center]} edges={['top']}>
        <ActivityIndicator color={theme.colors.primary} />
      </SafeAreaView>
    );
  }

  // ── Ended / no-access state ────────────────────────────────────────────────
  if (!session || !liveNow) {
    return (
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <Topbar onBack={() => router.back()} />
        <View style={styles.center}>
          <View style={styles.endedIcon}>
            <Ionicons name="lock-closed-outline" size={28} color={theme.colors.textMuted} />
          </View>
          <Text style={styles.endedTitle}>Session ended</Text>
          <Text style={styles.endedBody}>
            {session?.patientName ? `Your access to ${session.patientName}'s records has closed. ` : ''}
            Ask the patient for a new code to view their records again.
          </Text>
          <View style={{ height: 20 }} />
          <Button title="Enter a new code" onPress={() => router.replace('/redeem')} />
        </View>
      </SafeAreaView>
    );
  }

  // ── Live record ────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <Topbar onBack={() => router.back()} />

      {/* Live session bar */}
      <View style={styles.liveBar}>
        <View style={styles.liveLeft}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>
            Live · <Text style={styles.liveTime}>{remainingLabel(session.validUntil, now)}</Text>
          </Text>
        </View>
        <View style={styles.liveActions}>
          <Pressable onPress={onExtend} hitSlop={8} style={styles.liveBtn}>
            <Text style={styles.liveBtnText}>+30 min</Text>
          </Pressable>
          <Pressable onPress={onEnd} hitSlop={8} style={[styles.liveBtn, styles.endBtn]}>
            <Text style={[styles.liveBtnText, { color: theme.colors.danger }]}>End</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Patient header */}
        <Text style={styles.name}>{displayName}</Text>
        {metaBits.length > 0 ? <Text style={styles.meta}>{metaBits.join('  ·  ')}</Text> : null}

        {profile && profile.allergies.length > 0 ? (
          <View style={styles.allergyCard}>
            <Feather name="alert-triangle" size={16} color={theme.colors.danger} />
            <Text style={styles.allergyText}>
              Allergies: <Text style={{ fontWeight: '700' }}>{profile.allergies.join(', ')}</Text>
            </Text>
          </View>
        ) : null}

        {/* Tabs */}
        <View style={styles.segment}>
          {(['overview', 'documents'] as Tab[]).map((t) => (
            <Pressable
              key={t}
              style={[styles.segmentItem, tab === t && styles.segmentItemActive]}
              onPress={() => setTab(t)}
            >
              <Text style={[styles.segmentText, tab === t && styles.segmentTextActive]}>
                {t === 'overview' ? 'Overview' : 'Documents'}
              </Text>
            </Pressable>
          ))}
        </View>

        {dataLoading ? (
          <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 32 }} />
        ) : tab === 'overview' ? (
          <OverviewTab
            vitals={vitals}
            customNames={customNames}
            meds={meds}
            adherence={adherence}
          />
        ) : (
          <DocumentsTab
            docs={searchResults ?? docs}
            isSearchView={searchResults !== null}
            search={search}
            setSearch={setSearch}
            onSubmit={runSearch}
            onClear={() => {
              setSearch('');
              setSearchResults(null);
            }}
            searching={searching}
            onOpen={setSelectedDoc}
          />
        )}
      </ScrollView>

      <View style={styles.prescribeBar}>
        <Button
          title="Write prescription"
          onPress={() =>
            router.push({ pathname: '/patient/prescribe', params: { sessionId: session.id } })
          }
        />
      </View>

      <DocumentSheet doc={selectedDoc} onClose={() => setSelectedDoc(null)} />
    </SafeAreaView>
  );
}

// ─── Overview ─────────────────────────────────────────────────────────────────

function OverviewTab({
  vitals,
  customNames,
  meds,
  adherence,
}: {
  vitals: Vital[];
  customNames: Map<string, { name: string; unit: string }>;
  meds: Medication[];
  adherence: Adherence | null;
}) {
  return (
    <View>
      <Text style={styles.sectionTitle}>Latest vitals</Text>
      {vitals.length === 0 ? (
        <Text style={styles.emptyLine}>No vitals recorded.</Text>
      ) : (
        <View style={styles.vitalGrid}>
          {vitals.map((v) => {
            const custom = v.kind === 'custom' && v.customDefinitionId
              ? customNames.get(v.customDefinitionId)
              : null;
            const cfg = VITALS[v.kind];
            const label = custom?.name ?? cfg.label;
            const unit = custom?.unit ?? v.unit ?? cfg.unit;
            const value = cfg.display(v.value1, v.value2);
            const ctx = contextLabel(v.context);
            return (
              <View key={v.id} style={styles.vitalCard}>
                <View style={styles.vitalTop}>
                  <Feather name={cfg.icon} size={15} color={theme.colors.textMuted} />
                  <Text style={styles.vitalLabel} numberOfLines={1}>
                    {label}
                  </Text>
                  {v.isAbnormal ? <View style={styles.abnormalDot} /> : null}
                </View>
                <Text style={[styles.vitalValue, v.isAbnormal && { color: theme.colors.danger }]}>
                  {value}
                  <Text style={styles.vitalUnit}> {unit}</Text>
                </Text>
                <Text style={styles.vitalDate}>
                  {ctx ? `${ctx} · ` : ''}
                  {new Date(v.measuredOn).toLocaleDateString()}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.sectionRow}>
        <Text style={styles.sectionTitle}>Medications</Text>
        {adherence && adherence.expected > 0 ? (
          <Text style={styles.adherence}>{adherence.percent}% adherence · 14d</Text>
        ) : null}
      </View>
      {meds.length === 0 ? (
        <Text style={styles.emptyLine}>No active medications.</Text>
      ) : (
        <View style={styles.card}>
          {meds.map((m, i) => (
            <View key={m.id} style={[styles.medRow, i === meds.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.medName}>{m.name}</Text>
                <Text style={styles.medSub}>
                  {[m.dosageAmount ? `${m.dosageAmount} ${m.dosageUnit ?? ''}`.trim() : null, scheduleSummary(m)]
                    .filter(Boolean)
                    .join('  ·  ')}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// ─── Documents ────────────────────────────────────────────────────────────────

function DocumentsTab({
  docs,
  isSearchView,
  search,
  setSearch,
  onSubmit,
  onClear,
  searching,
  onOpen,
}: {
  docs: Document[];
  isSearchView: boolean;
  search: string;
  setSearch: (s: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  searching: boolean;
  onOpen: (d: Document) => void;
}) {
  return (
    <View>
      <View style={styles.searchBar}>
        <Feather name="search" size={16} color={theme.colors.textSubtle} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search records (e.g. cholesterol, MRI)"
          placeholderTextColor={theme.colors.textSubtle}
          style={styles.searchInput}
          returnKeyType="search"
          onSubmitEditing={onSubmit}
          selectionColor={theme.colors.primary}
        />
        {search.length > 0 ? (
          <Pressable onPress={onClear} hitSlop={8}>
            <Feather name="x" size={16} color={theme.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {searching ? (
        <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 24 }} />
      ) : (
        <>
          {isSearchView ? (
            <Text style={styles.searchHint}>
              {docs.length} most relevant {docs.length === 1 ? 'document' : 'documents'}
            </Text>
          ) : null}
          {docs.length === 0 ? (
            <Text style={styles.emptyLine}>
              {isSearchView ? 'No matching records.' : 'No documents.'}
            </Text>
          ) : (
            <View style={styles.card}>
              {docs.map((d, i) => (
                <Pressable
                  key={d.id}
                  style={[styles.docRow, i === docs.length - 1 && { borderBottomWidth: 0 }]}
                  onPress={() => onOpen(d)}
                >
                  <Feather name="file-text" size={18} color={theme.colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.docName} numberOfLines={1}>
                      {d.fileName}
                    </Text>
                    <Text style={styles.docSub}>
                      {[d.label, new Date(d.createdAt).toLocaleDateString()].filter(Boolean).join('  ·  ')}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.colors.textSubtle} />
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

function DocumentSheet({ doc, onClose }: { doc: Document | null; onClose: () => void }) {
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);

  useEffect(() => {
    setExtraction(null);
    setSummary(null);
    if (!doc) return;
    setLoading(true);
    latestExtraction(doc.id)
      .then(setExtraction)
      .catch(() => setExtraction(null))
      .finally(() => setLoading(false));
  }, [doc]);

  async function onSummarize() {
    if (!doc) return;
    setSummarizing(true);
    try {
      const s = await summarizeDocument(doc.id);
      setSummary(s.summary);
    } catch (err) {
      Alert.alert('Could not summarize', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <BottomSheet visible={!!doc} onClose={onClose}>
      {doc ? (
        <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
          <Text style={styles.docSheetTitle} numberOfLines={2}>
            {doc.fileName}
          </Text>
          <Text style={styles.docSheetSub}>
            {[doc.label, new Date(doc.createdAt).toLocaleDateString()].filter(Boolean).join('  ·  ')}
          </Text>

          <Button
            title={summarizing ? 'Summarizing…' : summary ? 'Re-summarize' : 'Summarize with AI'}
            variant="ghost"
            onPress={onSummarize}
            loading={summarizing}
            style={{ marginTop: 16 }}
          />
          {summary ? (
            <View style={styles.summaryBox}>
              <Text style={styles.summaryText}>{summary}</Text>
            </View>
          ) : null}

          {loading ? (
            <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 20 }} />
          ) : extraction ? (
            <View style={{ marginTop: 20 }}>
              {extraction.structuredData ? (
                <>
                  <Text style={styles.docSheetSection}>Extracted data</Text>
                  <StructuredData data={extraction.structuredData} />
                </>
              ) : null}
              {extraction.rawText ? (
                <>
                  <Text style={styles.docSheetSection}>OCR text</Text>
                  <Text style={styles.rawText}>{extraction.rawText.slice(0, 4000)}</Text>
                </>
              ) : null}
              {!extraction.structuredData && !extraction.rawText ? (
                <Text style={styles.emptyLine}>No extracted text for this document.</Text>
              ) : null}
            </View>
          ) : (
            <Text style={[styles.emptyLine, { marginTop: 20 }]}>
              This document hasn't been processed yet.
            </Text>
          )}
          <View style={{ height: 16 }} />
        </ScrollView>
      ) : null}
    </BottomSheet>
  );
}

function Topbar({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.topbar}>
      <Pressable onPress={onBack} hitSlop={12} style={styles.backBtn}>
        <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  topbar: { height: 48, justifyContent: 'center', paddingHorizontal: 16 },
  backBtn: { width: 36, height: 36, alignItems: 'flex-start', justifyContent: 'center' },

  // Live bar
  liveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginBottom: 4,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primaryLight,
  },
  liveLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.primary },
  liveText: { ...theme.type.caption, color: theme.colors.primary },
  liveTime: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  liveActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.white,
  },
  endBtn: { backgroundColor: theme.colors.dangerLight },
  liveBtnText: { ...theme.type.label, color: theme.colors.primary },

  scroll: { paddingHorizontal: 20, paddingBottom: 32 },
  prescribeBar: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: theme.colors.background,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  name: { ...theme.type.display, color: theme.colors.text, marginTop: 8 },
  meta: { ...theme.type.body, color: theme.colors.textMuted, marginTop: 2 },
  allergyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    padding: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.dangerLight,
  },
  allergyText: { ...theme.type.caption, color: theme.colors.danger, flex: 1 },

  segment: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radius.md,
    padding: 4,
    marginTop: 20,
    marginBottom: 20,
  },
  segmentItem: { flex: 1, paddingVertical: 9, borderRadius: theme.radius.sm, alignItems: 'center' },
  segmentItemActive: { backgroundColor: theme.colors.white },
  segmentText: { ...theme.type.button, color: theme.colors.textMuted },
  segmentTextActive: { color: theme.colors.text },

  sectionTitle: { ...theme.type.heading, color: theme.colors.text, marginBottom: 12 },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 28,
    marginBottom: 12,
  },
  adherence: { ...theme.type.label, color: theme.colors.primary },
  emptyLine: { ...theme.type.body, color: theme.colors.textSubtle },

  vitalGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  vitalCard: {
    width: '47%',
    flexGrow: 1,
    padding: 14,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  vitalTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  vitalLabel: { ...theme.type.caption, color: theme.colors.textMuted, flex: 1 },
  abnormalDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.colors.danger },
  vitalValue: { ...theme.type.data, color: theme.colors.text, marginTop: 8 },
  vitalUnit: { ...theme.type.caption, color: theme.colors.textSubtle, fontWeight: '400' },
  vitalDate: { ...theme.type.label, color: theme.colors.textSubtle, marginTop: 4 },

  card: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 16,
  },
  medRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  medName: { ...theme.type.bodyStrong, color: theme.colors.text },
  medSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 3 },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 16,
  },
  searchInput: { flex: 1, ...theme.type.body, color: theme.colors.text, padding: 0 },
  searchHint: { ...theme.type.label, color: theme.colors.textMuted, marginBottom: 10 },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  docName: { ...theme.type.bodyStrong, color: theme.colors.text },
  docSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 3 },

  // Document sheet
  docSheetTitle: { ...theme.type.title, color: theme.colors.text },
  docSheetSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 4 },
  docSheetSection: { ...theme.type.label, color: theme.colors.textMuted, marginTop: 20, marginBottom: 10 },
  summaryBox: {
    marginTop: 14,
    padding: 14,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primaryLight,
  },
  summaryText: { ...theme.type.body, color: theme.colors.text, lineHeight: 23 },
  rawText: { ...theme.type.caption, color: theme.colors.textMuted, lineHeight: 20 },

  // Ended
  endedIcon: {
    width: 64,
    height: 64,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  endedTitle: { ...theme.type.title, color: theme.colors.text, marginBottom: 8 },
  endedBody: { ...theme.type.body, color: theme.colors.textMuted, textAlign: 'center', lineHeight: 23 },
});
