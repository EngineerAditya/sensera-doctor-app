import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { useAuth } from '../lib/auth';
import { theme } from '../lib/theme';

export default function SignIn() {
  const { signIn } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  async function handleSignIn() {
    setSubmitting(true);
    try {
      await signIn();
    } catch {
      // Cancelled / failed sign-in — the user can simply tap again.
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.brand}>
        <Text style={styles.wordmark}>Sensera</Text>
        <Text style={styles.forDoctors}>for Doctors</Text>
      </View>

      <View style={styles.hero}>
        <Text style={styles.headline}>The patient's{'\n'}record, in your hands.</Text>
        <Text style={styles.sub}>
          Open a consented record, review it, and write a digital prescription —
          in one place.
        </Text>
      </View>

      <View style={styles.footer}>
        <Button
          title="Continue with Google"
          onPress={handleSignIn}
          loading={submitting}
        />
        <Text style={styles.legal}>
          For registered medical practitioners. By continuing you agree to our
          Terms and Privacy Policy.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
    paddingHorizontal: 28,
    paddingTop: 16,
  },
  brand: {
    alignItems: 'flex-start',
  },
  wordmark: {
    fontSize: 26,
    fontWeight: '600',
    color: theme.colors.text,
    letterSpacing: -0.2,
  },
  forDoctors: {
    fontSize: 15,
    fontWeight: '500',
    color: theme.colors.primary,
    letterSpacing: 0.2,
    marginTop: 2,
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
  },
  headline: {
    fontSize: 36,
    fontWeight: '600',
    color: theme.colors.text,
    letterSpacing: -0.8,
    lineHeight: 43,
  },
  sub: {
    marginTop: 16,
    fontSize: 17,
    color: theme.colors.textMuted,
    lineHeight: 26,
    maxWidth: 340,
  },
  footer: {
    paddingBottom: 8,
  },
  legal: {
    textAlign: 'center',
    color: theme.colors.textSubtle,
    fontSize: 12,
    marginTop: 16,
    lineHeight: 18,
  },
});
