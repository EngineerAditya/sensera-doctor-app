import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../components/Button';
import { ageFromDob } from '../../lib/api/consult';
import { getPrescription, type PrescriptionWithItems } from '../../lib/api/prescriptions';
import { directionsText, doseColumnText } from '../../lib/rx-format';
import { downloadPrescriptionPdf } from '../../lib/rx-pdf';
import { theme } from '../../lib/theme';

function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString();
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export default function PrescriptionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  const [rx, setRx] = useState<PrescriptionWithItems | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!id) return;
    getPrescription(id)
      .then((r) => alive && setRx(r))
      .catch(() => alive && setRx(null))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id]);

  async function onDownload() {
    if (!rx) return;
    setDownloading(true);
    try {
      await downloadPrescriptionPdf(rx);
    } catch (err) {
      Alert.alert('Could not open PDF', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={[styles.root, styles.center]} edges={['top']}>
        <ActivityIndicator color={theme.colors.primary} />
      </SafeAreaView>
    );
  }

  if (!rx) {
    return (
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <Topbar onBack={() => router.back()} />
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>Prescription not found</Text>
          <Text style={styles.emptyBody}>It may have been removed or you don't have access.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const age = ageFromDob(rx.patientDob);
  const patientMeta = [age != null ? `${age} yrs` : null, rx.patientGender ? cap(rx.patientGender) : null]
    .filter(Boolean)
    .join('  ·  ');
  const clinicSub = [rx.clinicAddress, rx.clinicPhone].filter(Boolean).join('  ·  ');
  const docLine = [
    rx.doctorSpecialty,
    rx.doctorRegistrationNumber
      ? `Reg. No. ${rx.doctorRegistrationNumber}${rx.doctorCouncil ? ` (${rx.doctorCouncil})` : ''}`
      : null,
  ]
    .filter(Boolean)
    .join('  ·  ');

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <Topbar onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Clinic + doctor header */}
        <View style={styles.headerCard}>
          <Text style={styles.clinic}>{rx.clinicName ?? `Dr. ${rx.doctorName}`}</Text>
          {clinicSub ? <Text style={styles.clinicSub}>{clinicSub}</Text> : null}
          <View style={styles.divider} />
          <Text style={styles.docName}>Dr. {rx.doctorName}</Text>
          {docLine ? <Text style={styles.docMeta}>{docLine}</Text> : null}
        </View>

        {/* Patient + date */}
        <View style={styles.ptRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Patient</Text>
            <Text style={styles.ptName}>{rx.patientName ?? 'Patient'}</Text>
            {patientMeta ? <Text style={styles.ptMeta}>{patientMeta}</Text> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.label}>Date</Text>
            <Text style={styles.ptName}>{fmtDate(rx.issuedAt)}</Text>
          </View>
        </View>

        {/* Items */}
        <Text style={styles.rxSymbol}>℞</Text>
        <View style={styles.card}>
          {rx.items.map((it, i) => {
            const dose = doseColumnText(it);
            const dir = directionsText(it);
            return (
              <View
                key={it.id}
                style={[styles.itemRow, i === rx.items.length - 1 && { borderBottomWidth: 0 }]}
              >
                <Text style={styles.itemNum}>{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{it.name}</Text>
                  {dose ? <Text style={styles.itemDose}>{dose}</Text> : null}
                  {dir ? <Text style={styles.itemDir}>{dir}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>

        {rx.diagnosis ? <Block label="Diagnosis" value={rx.diagnosis} /> : null}
        {rx.advice ? <Block label="Advice" value={rx.advice} /> : null}
        {rx.followUpOn ? <Block label="Follow-up" value={fmtDate(rx.followUpOn)} /> : null}

        <View style={styles.attestation}>
          <Ionicons name="shield-checkmark-outline" size={14} color={theme.colors.textSubtle} />
          <Text style={styles.attestationText}>
            Digitally issued via Sensera · ID {rx.contentHash.slice(0, 16)}
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Button
          title={downloading ? 'Opening…' : 'Download / Share PDF'}
          onPress={onDownload}
          loading={downloading}
        />
      </View>
    </SafeAreaView>
  );
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.block}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.blockBody}>{value}</Text>
    </View>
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
  scroll: { paddingHorizontal: 20, paddingBottom: 32 },

  headerCard: {
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.primary,
    paddingBottom: 16,
    marginBottom: 4,
  },
  clinic: { ...theme.type.title, color: theme.colors.primary },
  clinicSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 4 },
  divider: { height: 1, backgroundColor: theme.colors.border, marginVertical: 12 },
  docName: { ...theme.type.bodyStrong, color: theme.colors.text },
  docMeta: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 2 },

  ptRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    gap: 16,
  },
  label: { ...theme.type.label, color: theme.colors.textSubtle, marginBottom: 4 },
  ptName: { ...theme.type.bodyStrong, color: theme.colors.text },
  ptMeta: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 2 },

  rxSymbol: { fontSize: 30, fontWeight: '700', color: theme.colors.primary, marginTop: 18, marginBottom: 6 },
  card: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 16,
  },
  itemRow: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  itemNum: { ...theme.type.caption, color: theme.colors.textSubtle, width: 16, marginTop: 2 },
  itemName: { ...theme.type.bodyStrong, color: theme.colors.text },
  itemDose: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 2 },
  itemDir: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 4 },

  block: { marginTop: 20 },
  blockBody: { ...theme.type.body, color: theme.colors.text, marginTop: 4, lineHeight: 23 },

  attestation: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 28 },
  attestationText: { ...theme.type.caption, color: theme.colors.textSubtle, flex: 1 },

  emptyTitle: { ...theme.type.title, color: theme.colors.text, marginBottom: 8, textAlign: 'center' },
  emptyBody: { ...theme.type.body, color: theme.colors.textMuted, textAlign: 'center', lineHeight: 23 },

  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: theme.colors.background,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
});
