import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Keyframe } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { CountryBadge } from '../components/CountryBadge';
import { CountryPickerModal } from '../components/CountryPickerModal';
import { TextField } from '../components/TextField';
import { useAuth } from '../lib/auth';
import { completeDoctorOnboarding, type ClinicInput } from '../lib/api/doctor';
import { DEFAULT_COUNTRY, stripDigits, toE164, type Country } from '../lib/mobile';
import { theme } from '../lib/theme';

// ─── Step config ──────────────────────────────────────────────────────────────

type StepId = 'identity' | 'clinics';
const STEPS: StepId[] = ['identity', 'clinics'];

type ClinicDraft = { name: string; address: string; phone: string };
const emptyClinic = (): ClinicDraft => ({ name: '', address: '', phone: '' });

// ─── Step transition animations ───────────────────────────────────────────────

const SLIDE = 24;

const enterRight = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: SLIDE }] },
  100: { opacity: 1, transform: [{ translateX: 0 }] },
}).duration(320);

const enterLeft = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: -SLIDE }] },
  100: { opacity: 1, transform: [{ translateX: 0 }] },
}).duration(320);

const exitLeft = new Keyframe({
  0: { opacity: 1, transform: [{ translateX: 0 }] },
  100: { opacity: 0, transform: [{ translateX: -SLIDE }] },
}).duration(220);

const exitRight = new Keyframe({
  0: { opacity: 1, transform: [{ translateX: 0 }] },
  100: { opacity: 0, transform: [{ translateX: SLIDE }] },
}).duration(220);

// ─── Component ────────────────────────────────────────────────────────────────

export default function Onboarding() {
  const { email, completeProfile, refreshProfile } = useAuth();

  const [stepIdx, setStepIdx] = useState(0);
  const [direction, setDirection] = useState<'forward' | 'back'>('forward');

  // Identity
  const [fullName, setFullName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [mobileLocal, setMobileLocal] = useState('');
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);

  // Clinics
  const [clinics, setClinics] = useState<ClinicDraft[]>([emptyClinic()]);
  const [defaultIdx, setDefaultIdx] = useState(0);

  const [submitting, setSubmitting] = useState(false);

  const current = STEPS[stepIdx];
  const mobileE164 = toE164(country, mobileLocal);
  const mobileOk = mobileE164 !== null;
  const identityOk =
    fullName.trim().length > 0 &&
    specialty.trim().length > 0 &&
    regNumber.trim().length > 0 &&
    mobileOk;
  const clinicsOk = clinics.some((c) => c.name.trim().length > 0);

  function next() {
    setDirection('forward');
    setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
  }

  function back() {
    setDirection('back');
    setStepIdx((i) => Math.max(0, i - 1));
  }

  function updateClinic(i: number, field: keyof ClinicDraft, value: string) {
    setClinics((cs) => cs.map((c, idx) => (idx === i ? { ...c, [field]: value } : c)));
  }

  function addClinicCard() {
    setClinics((cs) => [...cs, emptyClinic()]);
  }

  function removeClinicCard(i: number) {
    setClinics((cs) => cs.filter((_, idx) => idx !== i));
    setDefaultIdx((d) => (i === d ? 0 : i < d ? d - 1 : d));
  }

  async function submit() {
    if (!identityOk || !clinicsOk) return;
    setSubmitting(true);
    try {
      const inputs: ClinicInput[] = clinics
        .map((c, i) => ({
          name: c.name,
          address: c.address,
          phone: c.phone,
          isDefault: i === defaultIdx,
        }))
        .filter((c) => c.name.trim().length > 0);

      await completeDoctorOnboarding(
        {
          fullName: fullName.trim(),
          specialty: specialty.trim(),
          registrationNumber: regNumber.trim(),
          mobile: mobileE164 ?? undefined,
        },
        inputs,
      );
      // Pull the freshly-written profile into context → AuthGate routes us in.
      await refreshProfile();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Please try again.';
      Alert.alert('Could not save your profile', msg);
    } finally {
      setSubmitting(false);
    }
  }

  // ── Step renderers ─────────────────────────────────────────────────────────

  function renderIdentity() {
    return (
      <View style={styles.stepRoot}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.copy}>
            <Text style={styles.title}>Your details</Text>
            <Text style={styles.sub}>
              Shown on every prescription you issue. Patients see who you are.
            </Text>
          </View>
          <View style={styles.fields}>
            <TextField
              label="Full name"
              value={fullName}
              onChangeText={setFullName}
              placeholder="Dr. Jane Doe"
              autoCapitalize="words"
              autoComplete="name"
            />
            <TextField
              label="Specialty"
              value={specialty}
              onChangeText={setSpecialty}
              placeholder="e.g. General Physician"
              autoCapitalize="words"
            />
            <TextField
              label="Medical registration / license number"
              value={regNumber}
              onChangeText={setRegNumber}
              placeholder="e.g. MH-12345"
              autoCapitalize="characters"
            />

            <Text style={styles.fieldLabel}>Mobile number</Text>
            <View style={styles.mobileRow}>
              <Pressable
                style={styles.countryBtn}
                onPress={() => setCountryPickerOpen(true)}
                hitSlop={8}
              >
                <CountryBadge code={country.code} />
                <Text style={styles.countryDial}>{country.dialCode}</Text>
                <Ionicons name="chevron-down" size={16} color={theme.colors.textMuted} />
              </Pressable>
              <View style={styles.mobileInputWrap}>
                <TextInput
                  value={mobileLocal}
                  onChangeText={(v) => setMobileLocal(stripDigits(v))}
                  placeholder="98765 43210"
                  placeholderTextColor={theme.colors.textSubtle}
                  style={styles.mobileInput}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  selectionColor={theme.colors.text}
                />
              </View>
            </View>
            <Text style={styles.caption}>
              Signed in as <Text style={styles.captionStrong}>{email ?? ''}</Text>.
            </Text>
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <Button title="Continue" onPress={next} disabled={!identityOk} />
        </View>
      </View>
    );
  }

  function renderClinics() {
    return (
      <View style={styles.stepRoot}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.copy}>
            <Text style={styles.title}>Your clinics</Text>
            <Text style={styles.sub}>
              Add one or more. When you write a prescription you'll pick which
              clinic it's issued from. The default is selected automatically.
            </Text>
          </View>

          {clinics.map((c, i) => (
            <View key={i} style={styles.clinicCard}>
              <View style={styles.clinicHeader}>
                <Text style={styles.clinicTitle}>Clinic {i + 1}</Text>
                {clinics.length > 1 && (
                  <Pressable onPress={() => removeClinicCard(i)} hitSlop={8}>
                    <Ionicons name="trash-outline" size={18} color={theme.colors.danger} />
                  </Pressable>
                )}
              </View>
              <TextField
                label="Clinic name"
                value={c.name}
                onChangeText={(v) => updateClinic(i, 'name', v)}
                placeholder="e.g. Sunrise Family Clinic"
                autoCapitalize="words"
              />
              <TextField
                label="Address (optional)"
                value={c.address}
                onChangeText={(v) => updateClinic(i, 'address', v)}
                placeholder="Street, city, PIN"
                autoCapitalize="words"
              />
              <TextField
                label="Phone (optional)"
                value={c.phone}
                onChangeText={(v) => updateClinic(i, 'phone', v)}
                placeholder="Clinic contact number"
                keyboardType="phone-pad"
              />
              <Chip
                label={defaultIdx === i ? 'Default clinic' : 'Set as default'}
                selected={defaultIdx === i}
                onPress={() => setDefaultIdx(i)}
              />
            </View>
          ))}

          <Pressable style={styles.addBtn} onPress={addClinicCard} hitSlop={8}>
            <Ionicons name="add" size={18} color={theme.colors.primary} />
            <Text style={styles.addBtnText}>Add another clinic</Text>
          </Pressable>
        </ScrollView>
        <View style={styles.footer}>
          <Button
            title="Finish setup"
            onPress={submit}
            disabled={!clinicsOk}
            loading={submitting}
          />
        </View>
      </View>
    );
  }

  function renderStep() {
    switch (current) {
      case 'identity':
        return renderIdentity();
      case 'clinics':
        return renderClinics();
    }
  }

  const entering = direction === 'forward' ? enterRight : enterLeft;
  const exiting = direction === 'forward' ? exitLeft : exitRight;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.header}>
          {stepIdx > 0 ? (
            <Pressable onPress={back} hitSlop={12} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={22} color={theme.colors.text} />
            </Pressable>
          ) : (
            <View style={styles.backBtn} />
          )}
          <View style={styles.dots}>
            {STEPS.map((_, i) => (
              <View key={i} style={[styles.dot, i === stepIdx && styles.dotActive]} />
            ))}
          </View>
          <View style={styles.backBtn} />
        </View>

        <View style={styles.stage}>
          <Animated.View
            key={stepIdx}
            entering={entering}
            exiting={exiting}
            style={StyleSheet.absoluteFill}
          >
            {renderStep()}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>

      <CountryPickerModal
        visible={countryPickerOpen}
        selected={country}
        onSelect={(c) => {
          setCountry(c);
          setCountryPickerOpen(false);
        }}
        onClose={() => setCountryPickerOpen(false)}
      />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    paddingHorizontal: 20,
    paddingTop: 8,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  dots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.border,
  },
  dotActive: {
    backgroundColor: theme.colors.primary,
    width: 18,
    borderRadius: 3,
  },
  stage: { flex: 1 },
  stepRoot: { flex: 1, paddingHorizontal: 28 },
  scroll: { paddingBottom: 16 },
  copy: { paddingTop: 8, paddingBottom: 32 },
  title: {
    fontSize: 30,
    fontWeight: '600',
    color: theme.colors.text,
    letterSpacing: -0.6,
    marginBottom: 12,
    lineHeight: 36,
  },
  sub: {
    fontSize: 16,
    color: theme.colors.textMuted,
    lineHeight: 24,
    maxWidth: 340,
  },
  fields: { flex: 1 },
  fieldLabel: {
    ...theme.type.label,
    color: theme.colors.textMuted,
    marginBottom: 12,
  },
  caption: {
    fontSize: 13,
    color: theme.colors.textSubtle,
    lineHeight: 20,
    marginTop: 4,
  },
  captionStrong: { color: theme.colors.textMuted, fontWeight: '500' },

  // Mobile row
  mobileRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginBottom: 28 },
  countryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  countryDial: { fontSize: 17, fontWeight: '500', color: theme.colors.text },
  mobileInputWrap: {
    flex: 1,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  mobileInput: {
    fontSize: 17,
    fontWeight: '400',
    color: theme.colors.text,
    padding: 0,
    minHeight: 24,
  },

  // Clinic cards
  clinicCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 20,
    paddingBottom: 8,
    marginBottom: 16,
  },
  clinicHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  clinicTitle: { ...theme.type.heading, color: theme.colors.text },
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
  },
  addBtnText: { ...theme.type.button, color: theme.colors.primary },

  footer: { paddingBottom: 8, paddingTop: 16 },
});
