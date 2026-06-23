import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather, Ionicons } from '@expo/vector-icons';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { TextField } from '../../components/TextField';
import { useAuth } from '../../lib/auth';
import { getSession, isSessionLive, type ConsultSession } from '../../lib/api/consult';
import { listMedications, type Medication } from '../../lib/api/medications';
import { issuePrescription, type PrescriptionItemInput } from '../../lib/api/prescriptions';
import {
  DOSAGE_UNITS,
  FORM_LABELS,
  MEDICATION_FORMS,
  localDateKey,
  type MedicationForm,
  type ScheduleType,
} from '../../lib/meds';
import { doseColumnText, frequencyText } from '../../lib/rx-format';
import { theme } from '../../lib/theme';

// ─── Draft model ────────────────────────────────────────────────────────────
// Numeric inputs are kept as strings while editing, parsed on issue.

type ItemDraft = {
  key: string;
  name: string;
  amount: string;
  unit: string;
  form: MedicationForm;
  scheduleType: ScheduleType;
  times: string[];
  daysOfWeek: number[];
  intervalHours: string;
  windowStart: string | null;
  windowEnd: string | null;
  durationDays: string;
  instructions: string;
};

let DRAFT_SEQ = 0;
const nextKey = () => `rx-${DRAFT_SEQ++}`;

const FREQ_PRESETS = [
  { key: 'od', label: 'Once', scheduleType: 'fixed' as const, times: ['09:00'] },
  { key: 'bd', label: 'Twice', scheduleType: 'fixed' as const, times: ['09:00', '21:00'] },
  { key: 'tds', label: 'Thrice', scheduleType: 'fixed' as const, times: ['08:00', '14:00', '20:00'] },
  { key: 'qid', label: '4×/day', scheduleType: 'fixed' as const, times: ['06:00', '12:00', '18:00', '22:00'] },
  { key: 'interval', label: 'Every N h', scheduleType: 'interval' as const, times: [] as string[] },
  { key: 'prn', label: 'As needed', scheduleType: 'prn' as const, times: [] as string[] },
];

const FOLLOW_UP_OPTIONS = [
  { key: 'none', label: 'None', days: null as number | null },
  { key: '1w', label: '1 week', days: 7 },
  { key: '2w', label: '2 weeks', days: 14 },
  { key: '1m', label: '1 month', days: 30 },
];

function emptyDraft(): ItemDraft {
  return {
    key: nextKey(),
    name: '',
    amount: '',
    unit: 'mg',
    form: 'tablet',
    scheduleType: 'fixed',
    times: ['09:00'],
    daysOfWeek: [],
    intervalHours: '',
    windowStart: null,
    windowEnd: null,
    durationDays: '',
    instructions: '',
  };
}

// Used ONLY when the doctor explicitly copies a current med into the Rx (never as
// a default). instructions is left blank: m.notes is the patient's own free text,
// not prescriber directions, and must not be misattributed/frozen into a signed Rx.
function medToDraft(m: Medication): ItemDraft {
  return {
    key: nextKey(),
    name: m.name,
    amount: m.dosageAmount != null ? String(m.dosageAmount) : '',
    unit: m.dosageUnit ?? 'mg',
    form: m.form,
    scheduleType: m.scheduleType,
    times: m.times,
    daysOfWeek: m.daysOfWeek,
    intervalHours: m.intervalHours != null ? String(m.intervalHours) : '',
    windowStart: m.windowStart,
    windowEnd: m.windowEnd,
    durationDays: '',
    instructions: '',
  };
}

function detectFreq(d: ItemDraft): string {
  if (d.scheduleType === 'prn') return 'prn';
  if (d.scheduleType === 'interval') return 'interval';
  const t = d.times.join(',');
  const match = FREQ_PRESETS.find((p) => p.scheduleType === 'fixed' && p.times.join(',') === t);
  return match?.key ?? 'custom';
}

function toNumberOrNull(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function draftToItem(d: ItemDraft): PrescriptionItemInput {
  return {
    name: d.name.trim(),
    dosageAmount: toNumberOrNull(d.amount),
    dosageUnit: d.unit.trim() || null,
    form: d.form,
    scheduleType: d.scheduleType,
    times: d.scheduleType === 'fixed' ? d.times : [],
    daysOfWeek: d.daysOfWeek,
    intervalHours: d.scheduleType === 'interval' ? toNumberOrNull(d.intervalHours) : null,
    windowStart: d.scheduleType === 'interval' ? d.windowStart : null,
    windowEnd: d.scheduleType === 'interval' ? d.windowEnd : null,
    durationDays: toNumberOrNull(d.durationDays),
    instructions: d.instructions.trim() || null,
  };
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function Prescribe() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const { profile } = useAuth();

  const [session, setSession] = useState<ConsultSession | null>(null);
  const [loading, setLoading] = useState(true);
  // The form starts EMPTY — never pre-armed with the patient's existing regimen
  // (issuing is a permanent, signed record). Current meds are offered as an
  // explicit opt-in "copy" via the picker below.
  const [items, setItems] = useState<ItemDraft[]>(() => [emptyDraft()]);
  const [currentMeds, setCurrentMeds] = useState<Medication[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [diagnosis, setDiagnosis] = useState('');
  const [advice, setAdvice] = useState('');
  const [followUp, setFollowUp] = useState<string>('none');
  const [issuing, setIssuing] = useState(false);
  const [now, setNow] = useState(Date.now());

  const verified = profile?.verificationStatus === 'verified';

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const s = await getSession(sessionId);
      setSession(s);
      if (s && verified && isSessionLive({ status: s.status, validUntil: s.validUntil })) {
        try {
          setCurrentMeds(await listMedications(s.patientId));
        } catch {
          // optional convenience data — ignore on failure
        }
      }
    } finally {
      setLoading(false);
    }
  }, [sessionId, verified]);

  useEffect(() => {
    void load();
  }, [load]);

  // Track liveness against a ticking clock so an in-screen expiry flips the gate
  // and disables issuing (the consult window can lapse mid-draft).
  const live = session
    ? session.status === 'active' &&
      !!session.validUntil &&
      new Date(session.validUntil).getTime() > now
    : false;

  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);

  function update(key: string, patch: Partial<ItemDraft>) {
    setItems((cur) => cur.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  }
  function remove(key: string) {
    setItems((cur) => cur.filter((d) => d.key !== key));
  }
  function add() {
    setItems((cur) => [...cur, emptyDraft()]);
  }
  function addFromMed(m: Medication) {
    // Drop a leading blank row so the copied med doesn't sit under an empty card.
    setItems((cur) => {
      const base = cur.length === 1 && cur[0].name.trim() === '' ? [] : cur;
      return [...base, medToDraft(m)];
    });
    setPickerOpen(false);
  }

  const named = items.filter((d) => d.name.trim().length > 0);
  // An interval line needs a positive hours value, or it produces an
  // un-actionable (and immutable) prescription line.
  const intervalOk = named.every((d) => {
    if (d.scheduleType !== 'interval') return true;
    const n = toNumberOrNull(d.intervalHours);
    return n != null && n > 0;
  });
  const canIssue = verified && live && named.length > 0 && intervalOk && !issuing;

  async function onIssue() {
    if (!session || !verified || !live || named.length === 0 || issuing) return;
    if (!intervalOk) {
      Alert.alert(
        'Add an interval',
        'Interval medicines need a positive "every N hours" value before you can issue.',
      );
      return;
    }
    const payload = named.map(draftToItem);
    Alert.alert(
      'Issue prescription',
      `Sign and issue this prescription with ${payload.length} ${payload.length === 1 ? 'medicine' : 'medicines'} for ${session.patientName ?? 'the patient'}? Once issued it becomes a permanent, uneditable record.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign & issue',
          onPress: async () => {
            setIssuing(true);
            try {
              const followDays = FOLLOW_UP_OPTIONS.find((o) => o.key === followUp)?.days ?? null;
              let followUpOn: string | null = null;
              if (followDays != null) {
                const d = new Date();
                d.setDate(d.getDate() + followDays);
                followUpOn = localDateKey(d);
              }
              const { prescriptionId } = await issuePrescription({
                sessionId: session.id,
                items: payload,
                diagnosis: diagnosis.trim() || null,
                advice: advice.trim() || null,
                followUpOn,
              });
              router.replace({ pathname: '/prescription/[id]', params: { id: prescriptionId } });
            } catch (err) {
              Alert.alert('Could not issue', err instanceof Error ? err.message : 'Try again.');
              setIssuing(false);
            }
          },
        },
      ],
    );
  }

  // ── Gates ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={[styles.root, styles.center]} edges={['top']}>
        <ActivityIndicator color={theme.colors.primary} />
      </SafeAreaView>
    );
  }

  if (!verified) {
    return (
      <GateScreen
        onBack={() => router.back()}
        icon="shield-outline"
        title="Verification required"
        body="Only verified practitioners can issue prescriptions. Get verified to unlock prescribing."
        actionTitle="Get verified"
        onAction={() => router.replace('/verify')}
      />
    );
  }

  if (!session || !live) {
    return (
      <GateScreen
        onBack={() => router.back()}
        icon="lock-closed-outline"
        title="Session ended"
        body="This consultation is no longer active. Ask the patient for a new code to prescribe."
        actionTitle="Back"
        onAction={() => router.back()}
      />
    );
  }

  // ── Form ──────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topbar}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.title}>Write prescription</Text>
          <Text style={styles.sub}>For {session.patientName ?? 'patient'}</Text>

          {items.map((d, i) => (
            <ItemCard
              key={d.key}
              draft={d}
              index={i}
              canRemove={items.length > 1}
              onChange={(patch) => update(d.key, patch)}
              onRemove={() => remove(d.key)}
            />
          ))}

          <Pressable style={styles.addBtn} onPress={add} hitSlop={8}>
            <Ionicons name="add" size={18} color={theme.colors.primary} />
            <Text style={styles.addBtnText}>Add medicine</Text>
          </Pressable>

          {currentMeds.length > 0 ? (
            <Pressable style={styles.copyBtn} onPress={() => setPickerOpen(true)} hitSlop={8}>
              <Feather name="copy" size={14} color={theme.colors.textMuted} />
              <Text style={styles.copyBtnText}>Copy from current meds</Text>
            </Pressable>
          ) : null}

          <View style={{ marginTop: 14 }}>
            <TextField
              label="Diagnosis (optional)"
              value={diagnosis}
              onChangeText={setDiagnosis}
              placeholder="e.g. Acute pharyngitis"
              autoCapitalize="sentences"
            />
          </View>
          <TextField
            label="Advice (optional)"
            value={advice}
            onChangeText={setAdvice}
            placeholder="e.g. Plenty of fluids, rest"
            autoCapitalize="sentences"
            multiline
          />

          <Text style={styles.sectionLabel}>Follow-up</Text>
          <Pills
            options={FOLLOW_UP_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
            value={followUp}
            onChange={setFollowUp}
          />
        </ScrollView>

        <View style={styles.footer}>
          <Button
            title={issuing ? 'Issuing…' : 'Sign & issue'}
            onPress={onIssue}
            disabled={!canIssue}
            loading={issuing}
          />
          <Text style={styles.footNote}>
            Issued as Dr. {profile?.fullName ?? ''} · permanent, uneditable record.
          </Text>
        </View>
      </KeyboardAvoidingView>

      <BottomSheet visible={pickerOpen} onClose={() => setPickerOpen(false)}>
        <Text style={styles.sheetTitle}>Copy from current medications</Text>
        <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
          {currentMeds.map((m) => {
            const summary = [doseColumnText(m), frequencyText(m)].filter(Boolean).join('  ·  ');
            return (
              <Pressable key={m.id} style={styles.medOption} onPress={() => addFromMed(m)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.medOptName}>{m.name}</Text>
                  {summary ? <Text style={styles.medOptSub}>{summary}</Text> : null}
                </View>
                <Ionicons name="add-circle-outline" size={22} color={theme.colors.primary} />
              </Pressable>
            );
          })}
        </ScrollView>
      </BottomSheet>
    </SafeAreaView>
  );
}

// ─── Item card ─────────────────────────────────────────────────────────────

function ItemCard({
  draft,
  index,
  canRemove,
  onChange,
  onRemove,
}: {
  draft: ItemDraft;
  index: number;
  canRemove: boolean;
  onChange: (patch: Partial<ItemDraft>) => void;
  onRemove: () => void;
}) {
  const freq = useMemo(() => detectFreq(draft), [draft]);

  function setFreq(key: string) {
    const preset = FREQ_PRESETS.find((p) => p.key === key);
    if (!preset) return;
    if (preset.scheduleType === 'interval') {
      onChange({
        scheduleType: 'interval',
        intervalHours: draft.intervalHours || '6',
      });
    } else {
      onChange({ scheduleType: preset.scheduleType, times: preset.times });
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardNum}>Medicine {index + 1}</Text>
        {canRemove ? (
          <Pressable onPress={onRemove} hitSlop={8}>
            <Feather name="x" size={18} color={theme.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <TextField
        label="Name"
        value={draft.name}
        onChangeText={(v) => onChange({ name: v })}
        placeholder="e.g. Amoxicillin"
        autoCapitalize="words"
      />

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <TextField
            label="Strength"
            value={draft.amount}
            onChangeText={(v) => onChange({ amount: v.replace(/[^0-9.]/g, '') })}
            placeholder="500"
            keyboardType="decimal-pad"
          />
        </View>
        <View style={{ flex: 1.4 }}>
          <Text style={styles.miniLabel}>Unit</Text>
          <Pills
            options={DOSAGE_UNITS.map((u) => ({ key: u, label: u }))}
            value={draft.unit}
            onChange={(u) => onChange({ unit: u })}
          />
        </View>
      </View>

      <Text style={styles.miniLabel}>Form</Text>
      <Pills
        options={MEDICATION_FORMS.map((f) => ({ key: f, label: FORM_LABELS[f] }))}
        value={draft.form}
        onChange={(f) => onChange({ form: f as MedicationForm })}
      />

      <Text style={styles.miniLabel}>Frequency</Text>
      <Pills
        options={FREQ_PRESETS.map((p) => ({ key: p.key, label: p.label }))}
        value={freq}
        onChange={setFreq}
      />
      {draft.scheduleType === 'interval' ? (
        <View style={{ marginTop: 12 }}>
          <TextField
            label="Every how many hours"
            value={draft.intervalHours}
            onChangeText={(v) => onChange({ intervalHours: v.replace(/[^0-9]/g, '') })}
            placeholder="6"
            keyboardType="number-pad"
          />
        </View>
      ) : (
        <Text style={styles.freqHint}>
          {frequencyText({
            scheduleType: draft.scheduleType,
            times: draft.times,
            intervalHours: toNumberOrNull(draft.intervalHours),
            daysOfWeek: draft.daysOfWeek,
          })}
        </Text>
      )}

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <TextField
            label="Duration (days)"
            value={draft.durationDays}
            onChangeText={(v) => onChange({ durationDays: v.replace(/[^0-9]/g, '') })}
            placeholder="5"
            keyboardType="number-pad"
          />
        </View>
        <View style={{ flex: 1 }} />
      </View>

      <TextField
        label="Instructions"
        value={draft.instructions}
        onChangeText={(v) => onChange({ instructions: v })}
        placeholder="e.g. after food"
        autoCapitalize="sentences"
      />
      <View style={styles.quickRow}>
        {['After food', 'Before food'].map((q) => (
          <Pressable key={q} style={styles.quickChip} onPress={() => onChange({ instructions: q })}>
            <Text style={styles.quickChipText}>{q}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ─── Pills (horizontal single-select) ────────────────────────────────────────

function Pills({
  options,
  value,
  onChange,
}: {
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.pillRow}
      keyboardShouldPersistTaps="handled"
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            style={[styles.pill, on && styles.pillOn]}
          >
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// ─── Gate screen ─────────────────────────────────────────────────────────────

function GateScreen({
  onBack,
  icon,
  title,
  body,
  actionTitle,
  onAction,
}: {
  onBack: () => void;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  actionTitle: string;
  onAction: () => void;
}) {
  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.topbar}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
        </Pressable>
      </View>
      <View style={styles.gateBody}>
        <View style={styles.gateIcon}>
          <Ionicons name={icon} size={28} color={theme.colors.textMuted} />
        </View>
        <Text style={styles.gateTitle}>{title}</Text>
        <Text style={styles.gateText}>{body}</Text>
        <View style={{ height: 20 }} />
        <Button title={actionTitle} onPress={onAction} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  topbar: { height: 48, justifyContent: 'center', paddingHorizontal: 16 },
  backBtn: { width: 36, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  scroll: { paddingHorizontal: 20, paddingBottom: 32 },
  title: { ...theme.type.display, color: theme.colors.text },
  sub: { ...theme.type.body, color: theme.colors.textMuted, marginTop: 2, marginBottom: 20 },

  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 18,
    paddingBottom: 6,
    marginBottom: 16,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  cardNum: { ...theme.type.label, color: theme.colors.textMuted },
  row2: { flexDirection: 'row', gap: 14 },
  miniLabel: { ...theme.type.label, color: theme.colors.textMuted, marginBottom: 10 },
  freqHint: { ...theme.type.caption, color: theme.colors.textSubtle, marginTop: 10, marginBottom: 4 },

  pillRow: { gap: 8, paddingVertical: 2, paddingRight: 8 },
  pill: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.white,
  },
  pillOn: { backgroundColor: theme.colors.text, borderColor: theme.colors.text },
  pillText: { ...theme.type.caption, color: theme.colors.textMuted },
  pillTextOn: { color: theme.colors.white, fontWeight: '600' },

  quickRow: { flexDirection: 'row', gap: 8, marginTop: -16, marginBottom: 8 },
  quickChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surfaceMuted,
  },
  quickChipText: { ...theme.type.caption, color: theme.colors.textMuted },

  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderStyle: 'dashed',
    marginBottom: 8,
  },
  addBtnText: { ...theme.type.button, color: theme.colors.primary },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    marginTop: 4,
  },
  copyBtnText: { ...theme.type.caption, color: theme.colors.textMuted },

  sheetTitle: { ...theme.type.heading, color: theme.colors.text, marginBottom: 12 },
  medOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  medOptName: { ...theme.type.bodyStrong, color: theme.colors.text },
  medOptSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 2 },

  sectionLabel: { ...theme.type.label, color: theme.colors.textMuted, marginTop: 22, marginBottom: 12 },

  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: theme.colors.background,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  footNote: { ...theme.type.caption, color: theme.colors.textSubtle, textAlign: 'center', marginTop: 10 },

  gateBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36 },
  gateIcon: {
    width: 64,
    height: 64,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  gateTitle: { ...theme.type.title, color: theme.colors.text, marginBottom: 8, textAlign: 'center' },
  gateText: { ...theme.type.body, color: theme.colors.textMuted, textAlign: 'center', lineHeight: 23 },
});
