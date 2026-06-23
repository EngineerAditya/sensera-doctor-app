import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { BottomSheet } from './BottomSheet';
import { CountryBadge } from './CountryBadge';
import { COUNTRIES, type Country } from '../lib/mobile';
import { theme } from '../lib/theme';

type Props = {
  visible: boolean;
  selected: Country;
  onSelect: (c: Country) => void;
  onClose: () => void;
};

export function CountryPickerModal({ visible, selected, onSelect, onClose }: Props) {
  return (
    <BottomSheet visible={visible} onClose={onClose} contentStyle={styles.sheet}>
      <Text style={styles.title}>Select country</Text>
      <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
        {COUNTRIES.map((c) => {
          const isSelected = c.code === selected.code;
          return (
            <Pressable
              key={c.code}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => onSelect(c)}
            >
              <CountryBadge code={c.code} />
              <Text style={styles.name}>{c.name}</Text>
              <Text style={styles.dial}>{c.dialCode}</Text>
              {isSelected ? (
                <Feather name="check" size={18} color={theme.colors.primary} style={styles.check} />
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    paddingHorizontal: 20,
  },
  title: {
    ...theme.type.heading,
    color: theme.colors.text,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 14,
  },
  rowPressed: {
    opacity: 0.6,
  },
  name: {
    flex: 1,
    fontSize: 16,
    color: theme.colors.text,
  },
  dial: {
    fontSize: 15,
    color: theme.colors.textMuted,
    fontWeight: '500',
  },
  check: {
    marginLeft: 6,
  },
});
