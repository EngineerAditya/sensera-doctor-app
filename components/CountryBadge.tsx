/**
 * components/CountryBadge.tsx
 *
 * A crafted, no-emoji country marker: the 2-letter ISO code in a small rounded
 * chip. Replaces flag emoji (per the no-emoji rule) everywhere a country is shown.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../lib/theme';

export function CountryBadge({ code }: { code: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.text}>{code}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 30,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: theme.colors.textMuted,
  },
});
