import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../components/Button';
import { BottomSheet } from '../components/BottomSheet';
import { useClinic } from '../lib/clinic';
import { redeemSession } from '../lib/api/consult';
import { theme } from '../lib/theme';

export default function Redeem() {
  const router = useRouter();
  const { clinics, activeClinicId, defaultClinic } = useClinic();

  const [code, setCode] = useState('');
  const [clinicId, setClinicId] = useState<string | null>(
    activeClinicId ?? defaultClinic?.id ?? null,
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const selectedClinic = clinics.find((c) => c.id === clinicId) ?? null;
  const ready = code.trim().length === 6 && !!clinicId;

  async function submit() {
    if (!ready) return;
    setSubmitting(true);
    setError('');
    try {
      const { sessionId } = await redeemSession(code, clinicId);
      router.replace(`/patient/${sessionId}` as `/patient/${string}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open the record.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topbar}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={theme.colors.text} />
          </Pressable>
        </View>

        <View style={styles.body}>
          <Text style={styles.title}>Open a patient's records</Text>
          <Text style={styles.sub}>
            Ask the patient to tap “Share my records” in their Sensera app and read you the 6-digit
            code. Enter it below.
          </Text>

          <TextInput
            value={code}
            onChangeText={(v) => {
              setCode(v.replace(/\D/g, '').slice(0, 6));
              if (error) setError('');
            }}
            placeholder="------"
            placeholderTextColor={theme.colors.textSubtle}
            keyboardType="number-pad"
            style={styles.codeInput}
            maxLength={6}
            autoFocus
            selectionColor={theme.colors.primary}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Text style={styles.clinicLabel}>Consulting from</Text>
          <Pressable style={styles.clinicRow} onPress={() => setPickerOpen(true)}>
            <Ionicons name="business-outline" size={18} color={theme.colors.textMuted} />
            <Text style={styles.clinicName} numberOfLines={1}>
              {selectedClinic?.name ?? 'Select a clinic'}
            </Text>
            <Ionicons name="chevron-down" size={18} color={theme.colors.textMuted} />
          </Pressable>
        </View>

        <View style={styles.footer}>
          <Button
            title={submitting ? 'Opening…' : 'Open records'}
            onPress={submit}
            disabled={!ready || submitting}
            loading={submitting}
          />
          <Text style={styles.note}>
            Access lasts 1 hour and the patient can revoke it any time.
          </Text>
        </View>
      </KeyboardAvoidingView>

      <BottomSheet visible={pickerOpen} onClose={() => setPickerOpen(false)}>
        <Text style={styles.sheetTitle}>Consulting from</Text>
        {clinics.map((c) => (
          <Pressable
            key={c.id}
            style={styles.option}
            onPress={() => {
              setClinicId(c.id);
              setPickerOpen(false);
            }}
          >
            <Text
              style={[
                styles.optionText,
                clinicId === c.id && { color: theme.colors.primary, fontWeight: '600' },
              ]}
            >
              {c.name}
            </Text>
            {clinicId === c.id ? (
              <Ionicons name="checkmark" size={20} color={theme.colors.primary} />
            ) : null}
          </Pressable>
        ))}
      </BottomSheet>

      {submitting ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  topbar: { height: 48, justifyContent: 'center', paddingHorizontal: 16 },
  closeBtn: { width: 36, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  body: { flex: 1, paddingHorizontal: 28, paddingTop: 8 },
  title: { ...theme.type.display, color: theme.colors.text, marginBottom: 12 },
  sub: { ...theme.type.body, color: theme.colors.textMuted, lineHeight: 23, marginBottom: 36 },
  codeInput: {
    fontSize: 40,
    fontWeight: '600',
    letterSpacing: 12,
    textAlign: 'center',
    color: theme.colors.text,
    paddingVertical: 14,
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.borderStrong,
  },
  error: { ...theme.type.caption, color: theme.colors.danger, marginTop: 12, textAlign: 'center' },
  clinicLabel: { ...theme.type.label, color: theme.colors.textMuted, marginTop: 36, marginBottom: 10 },
  clinicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  clinicName: { ...theme.type.body, color: theme.colors.text, flex: 1 },
  footer: { paddingHorizontal: 28, paddingBottom: 8 },
  note: { ...theme.type.caption, color: theme.colors.textSubtle, textAlign: 'center', marginTop: 14 },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { ...theme.type.heading, color: theme.colors.text, marginBottom: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  optionText: { ...theme.type.body, color: theme.colors.text, flex: 1 },
});
