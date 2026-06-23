import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../lib/theme';

/**
 * Prescriptions tab.
 *
 * Phase 2: every prescription the doctor issues (immutable, append-only) is
 * listed here, regeneratable as a PDF. Until then, a clear empty state.
 */
export default function Prescriptions() {
  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.greeting}>Prescriptions</Text>
      </View>

      <View style={styles.body}>
        <View style={styles.iconWrap}>
          <Ionicons name="document-text-outline" size={30} color={theme.colors.primary} />
        </View>
        <Text style={styles.emptyTitle}>No prescriptions yet</Text>
        <Text style={styles.emptyBody}>
          Prescriptions you write during a session will appear here. Each one is
          a permanent medical record you and the patient can download as a PDF.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  header: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 8 },
  greeting: { ...theme.type.display, color: theme.colors.text },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    ...theme.type.title,
    color: theme.colors.text,
    textAlign: 'center',
    marginBottom: 10,
  },
  emptyBody: {
    ...theme.type.body,
    color: theme.colors.textMuted,
    textAlign: 'center',
    lineHeight: 24,
    maxWidth: 340,
  },
});
