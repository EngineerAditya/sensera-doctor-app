import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { listMyPrescriptions, type PrescriptionListItem } from '../../lib/api/prescriptions';
import { theme } from '../../lib/theme';

/**
 * Prescriptions tab — every prescription the doctor has issued (immutable,
 * append-only), newest first. Tap one to view it and re-download the PDF.
 */
export default function Prescriptions() {
  const router = useRouter();
  const [rows, setRows] = useState<PrescriptionListItem[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await listMyPrescriptions());
    } catch {
      setRows((prev) => prev ?? []);
    }
  }, []);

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

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function itemSummary(p: PrescriptionListItem): string {
    if (p.itemNames.length === 0) return 'Prescription';
    const head = p.itemNames.slice(0, 2).join(', ');
    const extra = p.itemNames.length - 2;
    return extra > 0 ? `${head} +${extra}` : head;
  }

  function renderRow({ item }: { item: PrescriptionListItem }) {
    return (
      <Pressable
        style={styles.row}
        onPress={() => router.push({ pathname: '/prescription/[id]', params: { id: item.id } })}
      >
        <View style={styles.iconBadge}>
          <Ionicons name="document-text-outline" size={18} color={theme.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowName} numberOfLines={1}>
            {item.patientName ?? 'Patient'}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {itemSummary(item)}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.rowDate}>{new Date(item.issuedAt).toLocaleDateString()}</Text>
          {item.clinicName ? (
            <Text style={styles.rowClinic} numberOfLines={1}>
              {item.clinicName}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.greeting}>Prescriptions</Text>
      </View>

      {rows === null ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(p) => p.id}
          renderItem={renderRow}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.iconWrap}>
                <Ionicons name="document-text-outline" size={30} color={theme.colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>No prescriptions yet</Text>
              <Text style={styles.emptyBody}>
                Prescriptions you write during a session will appear here. Each one is a permanent
                medical record you and the patient can download as a PDF.
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  header: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 8 },
  greeting: { ...theme.type.display, color: theme.colors.text },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingHorizontal: 16, paddingBottom: 32, flexGrow: 1 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: theme.radius.md,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowName: { ...theme.type.bodyStrong, color: theme.colors.text },
  rowSub: { ...theme.type.caption, color: theme.colors.textMuted, marginTop: 2 },
  rowDate: { ...theme.type.caption, color: theme.colors.textMuted },
  rowClinic: { ...theme.type.label, color: theme.colors.textSubtle, marginTop: 2, maxWidth: 130 },

  empty: { alignItems: 'center', paddingTop: 64, paddingHorizontal: 36 },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: { ...theme.type.title, color: theme.colors.text, textAlign: 'center', marginBottom: 10 },
  emptyBody: {
    ...theme.type.body,
    color: theme.colors.textMuted,
    textAlign: 'center',
    lineHeight: 24,
    maxWidth: 340,
  },
});
