import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../lib/auth';
import { ClinicProvider } from '../lib/clinic';
import { initErrorReporting, wrapApp } from '../lib/errors';
import { theme } from '../lib/theme';

// Initialise Sentry as early as possible. No-op when EXPO_PUBLIC_SENTRY_DSN
// isn't set — safe to ship without an account configured.
initErrorReporting();

function AuthGate() {
  const { loading, profile, profileSettled, profileError, session } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const current = (segments[0] as string | undefined) ?? '';

    // Not signed in → sign-in screen (route '/' == app/index.tsx).
    if (!session) {
      if (current !== '') router.replace('/');
      return;
    }
    // Signed in but no doctor profile.
    if (!profile) {
      if (!profileSettled) return; // still resolving — don't flash onboarding
      if (profileError) {
        // Fetch FAILED (offline / transient) — we don't actually know the
        // doctor lacks a profile. Assume onboarded (they have a session) and
        // send them in rather than to onboarding; the app shows cached data.
        if (current === '' || current === 'onboarding') router.replace('/patients');
        return;
      }
      if (current !== 'onboarding') router.replace('/onboarding');
      return;
    }
    // Fully onboarded → land on Patients, but allow any authenticated screen
    // (the tab group) to stay put once there.
    if (current === '' || current === 'onboarding') router.replace('/patients');
  }, [loading, profile, profileSettled, profileError, session, segments, router]);

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.background,
        }}
      >
        <ActivityIndicator color={theme.colors.primary} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
        animation: 'fade',
        animationDuration: 280,
      }}
    />
  );
}

function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ClinicProvider>
          <StatusBar style="dark" />
          <AuthGate />
        </ClinicProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

// Wrap in Sentry's error boundary when a DSN is configured (otherwise passthrough).
export default wrapApp(RootLayout);
