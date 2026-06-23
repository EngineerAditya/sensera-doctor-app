import React from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { theme } from '../lib/theme';

type Props = TextInputProps & {
  label: string;
};

export function TextField({ label, onFocus, onBlur, style, ...rest }: Props) {
  const focus = useSharedValue(0);

  const lineStyle = useAnimatedStyle(() => ({
    borderBottomColor: interpolateColor(
      focus.value,
      [0, 1],
      [theme.colors.border, theme.colors.text],
    ),
  }));

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Animated.View style={[styles.inputWrap, lineStyle]}>
        <TextInput
          {...rest}
          onFocus={(e) => {
            focus.value = withTiming(1, { duration: 200 });
            onFocus?.(e);
          }}
          onBlur={(e) => {
            focus.value = withTiming(0, { duration: 200 });
            onBlur?.(e);
          }}
          placeholderTextColor={theme.colors.textSubtle}
          style={[styles.input, style]}
          selectionColor={theme.colors.text}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 28,
  },
  label: {
    ...theme.type.label,
    color: theme.colors.textMuted,
    marginBottom: 10,
  },
  inputWrap: {
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  input: {
    fontSize: 17,
    fontWeight: '400',
    color: theme.colors.text,
    padding: 0,
    minHeight: 24,
  },
});
