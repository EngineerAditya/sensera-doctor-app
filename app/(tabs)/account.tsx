import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../components/Button';
import { useAuth } from '../../lib/auth';
import { isUnderReview, listClinics, type Clinic } from '../../lib/api/doctor';
import type { DoctorVerificationStatus } from '../../lib/database.types';
import { theme } from '../../lib/theme';

const VERIFICATION_LABELS: Record<DoctorVerificationStatus, string> = {
  pending: 'Verification pending',
  verified: 'Verified practitioner',
  rejected: 'Verification rejected',
  suspended: 'Account suspended',
};

export default function Account() {
  const { profile, email, signOut, deleteAccount, refreshProfile } = useAuth();
  const router = useRouter();
  const [clinics, setClinics] = useState<Clinic[] | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      // Re-check verification status (an admin may have approved out of band).
      void refreshProfile();
      listClinics()
        .then((cs) => alive && setClinics(cs))
        .catch(() => alive && setClinics([]));
      return () => {
        alive = false;
      };
    }, [refreshProfile]),
  );

  function confirmSignOut() {
    Alert.alert('Sign out', 'Sign out of Sensera for Doctors?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await signOut();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  function confirmDelete() {
    Alert.alert(
      'Delete account',
      'This permanently deletes your doctor profile and clinics. Prescriptions you have already issued remain part of the patient’s medical record. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await deleteAccount();
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Please try again.';
              Alert.alert('Could not delete account', msg);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  const status = profile?.verificationStatus ?? 'pending';
  const verified = status === 'verified';
  const underReview = profile
    ? isUnderReview({
        verificationStatus: status,
        verificationSubmittedAt: profile.verificationSubmittedAt,
      })
    : false;
  // The doctor can act when they still need to submit (pending, not submitted)
  // or were rejected. Under review / verified / suspended are terminal here.
  const canVerify = (status === 'pending' && !underReview) || status === 'rejected';
  const badgeLabel = underReview ? 'Verification under review' : VERIFICATION_LABELS[status];
  const badgeIcon = verified ? 'shield-checkmark' : underReview ? 'time-outline' : 'alert-circle-outline';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.greeting}>Account</Text>

        {/* Identity card */}
        <View style={styles.card}>
          <Text style={styles.name}>{profile?.fullName ?? '—'}</Text>
          {profile?.specialty ? <Text style={styles.specialty}>{profile.specialty}</Text> : null}

          <View
            style={[
              styles.badge,
              { backgroundColor: verified ? theme.colors.primaryLight : theme.colors.surfaceMuted },
            ]}
          >
            <Ionicons
              name={badgeIcon}
              size={14}
              color={verified ? theme.colors.primary : theme.colors.textMuted}
            />
            <Text
              style={[
                styles.badgeText,
                { color: verified ? theme.colors.primary : theme.colors.textMuted },
              ]}
            >
              {badgeLabel}
            </Text>
          </View>

          <View style={styles.rowSet}>
            <Row label="Registration no." value={profile?.registrationNumber ?? '—'} />
            <Row label="Mobile" value={profile?.mobile ?? '—'} />
            <Row label="Email" value={email ?? '—'} last />
          </View>

          {canVerify ? (
            <>
              <Button
                title={status === 'rejected' ? 'Resubmit for verification' : 'Get verified'}
                onPress={() => router.push('/verify')}
                style={{ marginTop: 18, height: 48 }}
              />
              <Text style={styles.verifyHint}>
                Verification unlocks issuing digital prescriptions.
              </Text>
            </>
          ) : null}
        </View>

        {/* Clinics */}
        <Text style={styles.sectionLabel}>Clinics</Text>
        {clinics === null ? (
          <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 12 }} />
        ) : clinics.length === 0 ? (
          <Text style={styles.emptyClinics}>No clinics added.</Text>
        ) : (
          clinics.map((c) => (
            <View key={c.id} style={styles.clinicCard}>
              <View style={styles.clinicTop}>
                <Text style={styles.clinicName}>{c.name}</Text>
                {c.isDefault && (
                  <View style={styles.defaultPill}>
                    <Text style={styles.defaultPillText}>Default</Text>
                  </View>
                )}
              </View>
              {c.address ? <Text style={styles.clinicMeta}>{c.address}</Text> : null}
              {c.phone ? <Text style={styles.clinicMeta}>{c.phone}</Text> : null}
            </View>
          ))
        )}

        {/* Actions */}
        <View style={styles.actions}>
          <Button title="Sign out" variant="ghost" onPress={confirmSignOut} disabled={busy} />
          <Pressable onPress={confirmDelete} disabled={busy} style={styles.deleteBtn} hitSlop={8}>
            <Text style={styles.deleteText}>Delete account</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.row, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  scroll: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 32 },
  greeting: { ...theme.type.display, color: theme.colors.text, marginBottom: 20 },

  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 20,
  },
  name: { ...theme.type.title, color: theme.colors.text },
  specialty: { ...theme.type.body, color: theme.colors.textMuted, marginTop: 2 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: theme.radius.full,
    marginTop: 14,
  },
  badgeText: { ...theme.type.label },
  verifyHint: { ...theme.type.caption, color: theme.colors.textSubtle, textAlign: 'center', marginTop: 10 },
  rowSet: { marginTop: 18 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    gap: 16,
  },
  rowLabel: { ...theme.type.body, color: theme.colors.textMuted },
  rowValue: { ...theme.type.bodyStrong, color: theme.colors.text, flexShrink: 1, textAlign: 'right' },

  sectionLabel: {
    ...theme.type.label,
    color: theme.colors.textMuted,
    marginTop: 28,
    marginBottom: 12,
  },
  emptyClinics: { ...theme.type.body, color: theme.colors.textSubtle },
  clinicCard: {
    backgroundColor: theme.colors.white,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 10,
  },
  clinicTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clinicName: { ...theme.type.bodyStrong, color: theme.colors.text, flexShrink: 1 },
  defaultPill: {
    backgroundColor: theme.colors.primaryLight,
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: theme.radius.full,
  },
  defaultPillText: { ...theme.type.label, color: theme.colors.primary },
  clinicMeta: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 4 },

  actions: { marginTop: 32, gap: 16, alignItems: 'center' },
  deleteBtn: { paddingVertical: 8 },
  deleteText: { ...theme.type.button, color: theme.colors.danger },
});
