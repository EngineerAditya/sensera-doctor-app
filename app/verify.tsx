import { useCallback, useState } from 'react';
import {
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
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { useAuth } from '../lib/auth';
import { isUnderReview, submitVerification } from '../lib/api/doctor';
import { theme } from '../lib/theme';

/**
 * Doctor verification. Only verified doctors can issue prescriptions, so this is
 * the gate that unlocks the prescribe flow. The doctor confirms their medical
 * registration details and submits for admin review; an admin approves out of
 * band (verify_doctor). States: needs-submit → under-review → verified/rejected.
 */
export default function Verify() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();

  const [regNumber, setRegNumber] = useState(profile?.registrationNumber ?? '');
  const [council, setCouncil] = useState(profile?.council ?? '');
  const [attested, setAttested] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Re-check status on focus — an admin may approve/reject out of band.
  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
    }, [refreshProfile]),
  );

  const status = profile?.verificationStatus ?? 'pending';
  const underReview = profile
    ? isUnderReview({
        verificationStatus: status,
        verificationSubmittedAt: profile.verificationSubmittedAt,
      })
    : false;

  const canSubmit = regNumber.trim().length > 0 && attested && !submitting;

  async function onSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await submitVerification({ registrationNumber: regNumber, council });
      await refreshProfile();
      // profile flips to "under review"; the screen re-renders to that state.
    } catch (err) {
      Alert.alert('Could not submit', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function renderBody() {
    if (status === 'verified') {
      return (
        <Status
          icon="shield-checkmark"
          tint={theme.colors.primary}
          title="You're verified"
          body="Your account is verified. You can now write and issue digital prescriptions during a consultation."
        />
      );
    }
    if (status === 'suspended') {
      return (
        <Status
          icon="alert-circle-outline"
          tint={theme.colors.danger}
          title="Account suspended"
          body="Your account is suspended and cannot issue prescriptions. Contact Sensera support for help."
        />
      );
    }
    if (underReview) {
      return (
        <Status
          icon="time-outline"
          tint={theme.colors.textMuted}
          title="Under review"
          body="Thanks — we've received your details and will verify you shortly. You can keep reviewing patient records in the meantime; prescribing unlocks once you're verified."
        />
      );
    }

    // pending (not submitted) or rejected → the submission form
    return (
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>Get verified</Text>
        <Text style={styles.sub}>
          Only verified practitioners can issue prescriptions. Confirm your medical
          registration details below — we'll review and verify your account.
        </Text>

        {status === 'rejected' && profile?.rejectionReason ? (
          <View style={styles.rejectCard}>
            <Ionicons name="close-circle" size={16} color={theme.colors.danger} />
            <Text style={styles.rejectText}>
              Previous submission was not approved: {profile.rejectionReason}
            </Text>
          </View>
        ) : null}

        <View style={styles.fields}>
          <TextField
            label="Medical registration / license number"
            value={regNumber}
            onChangeText={setRegNumber}
            placeholder="e.g. MH-12345"
            autoCapitalize="characters"
          />
          <TextField
            label="State Medical Council (optional)"
            value={council}
            onChangeText={setCouncil}
            placeholder="e.g. Maharashtra Medical Council"
            autoCapitalize="words"
          />

          <Pressable style={styles.checkRow} onPress={() => setAttested((v) => !v)} hitSlop={6}>
            <View style={[styles.checkbox, attested && styles.checkboxOn]}>
              {attested ? <Ionicons name="checkmark" size={14} color={theme.colors.white} /> : null}
            </View>
            <Text style={styles.checkLabel}>
              I confirm these registration details are accurate and belong to me.
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const showForm = status !== 'verified' && status !== 'suspended' && !underReview;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topbar}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
          </Pressable>
        </View>

        <View style={{ flex: 1 }}>{renderBody()}</View>

        <View style={styles.footer}>
          {showForm ? (
            <Button
              title={status === 'rejected' ? 'Resubmit for review' : 'Submit for review'}
              onPress={onSubmit}
              disabled={!canSubmit}
              loading={submitting}
            />
          ) : (
            <Button title="Done" variant="ghost" onPress={() => router.back()} />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Status({
  icon,
  tint,
  title,
  body,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  title: string;
  body: string;
}) {
  return (
    <View style={styles.statusWrap}>
      <View style={[styles.statusIcon, { backgroundColor: theme.colors.surfaceMuted }]}>
        <Ionicons name={icon} size={30} color={tint} />
      </View>
      <Text style={styles.statusTitle}>{title}</Text>
      <Text style={styles.statusBody}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  topbar: { height: 48, justifyContent: 'center', paddingHorizontal: 16 },
  backBtn: { width: 36, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  scroll: { paddingHorizontal: 28, paddingTop: 8, paddingBottom: 24 },
  title: { ...theme.type.display, color: theme.colors.text, marginBottom: 12 },
  sub: { ...theme.type.body, color: theme.colors.textMuted, lineHeight: 23, marginBottom: 28 },
  fields: { flex: 1 },
  rejectCard: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.dangerLight,
    marginBottom: 24,
  },
  rejectText: { ...theme.type.caption, color: theme.colors.danger, flex: 1, lineHeight: 19 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 4 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  checkLabel: { ...theme.type.body, color: theme.colors.textMuted, flex: 1, lineHeight: 22 },

  statusWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36 },
  statusIcon: {
    width: 72,
    height: 72,
    borderRadius: theme.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  statusTitle: { ...theme.type.title, color: theme.colors.text, marginBottom: 10, textAlign: 'center' },
  statusBody: { ...theme.type.body, color: theme.colors.textMuted, textAlign: 'center', lineHeight: 24 },
  footer: { paddingHorizontal: 28, paddingBottom: 8, paddingTop: 12 },
});
