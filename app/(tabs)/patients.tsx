import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../components/Button';
import { BottomSheet } from '../../components/BottomSheet';
import { useAuth } from '../../lib/auth';
import { useClinic } from '../../lib/clinic';
import {
  ageFromDob,
  isSessionLive,
  listMySessions,
  type ConsultSession,
} from '../../lib/api/consult';
import { theme } from '../../lib/theme';

function formatRemaining(validUntil: string | null, now: number): string {
  if (!validUntil) return '';
  const ms = new Date(validUntil).getTime() - now;
  if (ms <= 0) return 'Expired';
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function subtitle(s: ConsultSession): string {
  const age = ageFromDob(s.patientDob);
  const g = s.patientGender;
  const bits = [age != null ? `${age}y` : null, g ? g[0].toUpperCase() + g.slice(1) : null].filter(
    Boolean,
  );
  return bits.join(' · ');
}

export default function Patients() {
  const { profile } = useAuth();
  const { clinics, activeClinicId, activeClinic, setActiveClinicId } = useClinic();
  const router = useRouter();

  const [sessions, setSessions] = useState<ConsultSession[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [now, setNow] = useState(Date.now());

  const clinicName = useMemo(() => {
    const m = new Map(clinics.map((c) => [c.id, c.name]));
    return (id: string | null) => (id ? m.get(id) ?? 'Clinic' : null);
  }, [clinics]);

  const load = useCallback(async () => {
    try {
      const rows = await listMySessions({ clinicId: activeClinicId });
      setSessions(rows);
    } catch {
      setSessions((prev) => prev ?? []);
    }
  }, [activeClinicId]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      load().finally(() => {
        if (!alive) return;
      });
      return () => {
        alive = false;
      };
    }, [load]),
  );

  // Tick once a second so live countdowns stay current.
  useEffect(() => {
    const hasLive = (sessions ?? []).some((s) => isSessionLive(s));
    if (!hasLive) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sessions]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const firstName = profile?.fullName?.split(' ').slice(-1)[0] ?? '';

  const live = (sessions ?? []).filter((s) => isSessionLive(s));
  const past = (sessions ?? []).filter((s) => !isSessionLive(s));

  function renderRow({ item }: { item: ConsultSession }) {
    const liveNow = isSessionLive(item);
    const cName = activeClinicId ? null : clinicName(item.clinicId);
    return (
      <Pressable
        style={styles.row}
        onPress={() => router.push(`/patient/${item.id}` as `/patient/${string}`)}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {(item.patientName ?? '?').trim().charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowName} numberOfLines={1}>
            {item.patientName ?? 'Patient'}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {[subtitle(item), cName].filter(Boolean).join('  ·  ') || 'Consultation'}
          </Text>
        </View>
        {liveNow ? (
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.livePillText}>{formatRemaining(item.validUntil, now)}</Text>
          </View>
        ) : (
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textSubtle} />
        )}
      </Pressable>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Patients</Text>
          {firstName ? <Text style={styles.subgreeting}>Dr. {firstName}</Text> : null}
        </View>
        <Pressable style={styles.clinicPill} onPress={() => setPickerOpen(true)} hitSlop={8}>
          <Ionicons name="business-outline" size={15} color={theme.colors.primary} />
          <Text style={styles.clinicPillText} numberOfLines={1}>
            {activeClinic?.name ?? 'All clinics'}
          </Text>
          <Ionicons name="chevron-down" size={15} color={theme.colors.primary} />
        </Pressable>
      </View>

      {sessions === null ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={[...live, ...past]}
          keyExtractor={(s) => s.id}
          renderItem={renderRow}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary} />
          }
          ListHeaderComponent={
            live.length > 0 ? <Text style={styles.sectionLabel}>Active now</Text> : null
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.iconWrap}>
                <Ionicons name="shield-checkmark-outline" size={28} color={theme.colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>No consultations yet</Text>
              <Text style={styles.emptyBody}>
                Ask the patient to tap “Share my records” and read you their 6-digit code, then
                enter it below to open their record
                {activeClinic ? ` at ${activeClinic.name}` : ''}.
              </Text>
            </View>
          }
        />
      )}

      <View style={styles.footer}>
        <Button title="Enter patient code" onPress={() => router.push('/redeem')} />
      </View>

      <BottomSheet visible={pickerOpen} onClose={() => setPickerOpen(false)}>
        <Text style={styles.sheetTitle}>Show records for</Text>
        <ClinicOption
          label="All clinics"
          selected={activeClinicId === null}
          onPress={() => {
            setActiveClinicId(null);
            setPickerOpen(false);
          }}
        />
        {clinics.map((c) => (
          <ClinicOption
            key={c.id}
            label={c.name}
            hint={c.isDefault ? 'Default' : undefined}
            selected={activeClinicId === c.id}
            onPress={() => {
              setActiveClinicId(c.id);
              setPickerOpen(false);
            }}
          />
        ))}
      </BottomSheet>
    </SafeAreaView>
  );
}

function ClinicOption({
  label,
  hint,
  selected,
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.option} onPress={onPress}>
      <Text style={[styles.optionText, selected && { color: theme.colors.primary, fontWeight: '600' }]}>
        {label}
      </Text>
      {hint ? <Text style={styles.optionHint}>{hint}</Text> : null}
      {selected ? <Ionicons name="checkmark" size={20} color={theme.colors.primary} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  greeting: { ...theme.type.display, color: theme.colors.text },
  subgreeting: { ...theme.type.body, color: theme.colors.textMuted, marginTop: 2 },
  clinicPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 170,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.primaryLight,
    marginTop: 6,
  },
  clinicPillText: { ...theme.type.label, color: theme.colors.primary, flexShrink: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingHorizontal: 16, paddingBottom: 100, flexGrow: 1 },
  sectionLabel: {
    ...theme.type.label,
    color: theme.colors.textMuted,
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: theme.radius.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { ...theme.type.heading, color: theme.colors.textMuted },
  rowName: { ...theme.type.bodyStrong, color: theme.colors.text },
  rowSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 2 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.primaryLight,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: theme.radius.full,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.colors.primary },
  livePillText: { ...theme.type.label, color: theme.colors.primary, fontVariant: ['tabular-nums'] },
  empty: { alignItems: 'center', paddingTop: 48, paddingHorizontal: 28 },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: { ...theme.type.title, color: theme.colors.text, marginBottom: 8, textAlign: 'center' },
  emptyBody: { ...theme.type.body, color: theme.colors.textMuted, textAlign: 'center', lineHeight: 23 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: theme.colors.background,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  sheetTitle: { ...theme.type.heading, color: theme.colors.text, marginBottom: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  optionText: { ...theme.type.body, color: theme.colors.text, flex: 1 },
  optionHint: { ...theme.type.caption, color: theme.colors.textSubtle },
});
