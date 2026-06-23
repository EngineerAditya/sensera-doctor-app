import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { theme } from '../lib/theme';

type Props = {
  label: string;
  selected: boolean;
  onPress: () => void;
};

const AnimatedPressable = Animated.createAnimatedComponent(
  Pressable as React.ComponentType<PressableProps>,
);

export function Chip({ label, selected, onPress }: Props) {
  const press = useSharedValue(1);
  const sel = useSharedValue(selected ? 1 : 0);

  React.useEffect(() => {
    sel.value = withTiming(selected ? 1 : 0, { duration: 200 });
  }, [selected, sel]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: press.value }],
    backgroundColor: interpolateColor(
      sel.value,
      [0, 1],
      [theme.colors.background, theme.colors.text],
    ),
    borderColor: interpolateColor(
      sel.value,
      [0, 1],
      [theme.colors.border, theme.colors.text],
    ),
  }));

  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      sel.value,
      [0, 1],
      [theme.colors.text, theme.colors.white],
    ),
  }));

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={() => {
        press.value = withSpring(0.96, { damping: 22, stiffness: 380 });
      }}
      onPressOut={() => {
        press.value = withSpring(1, { damping: 18, stiffness: 320 });
      }}
      style={[styles.chip, containerStyle]}
    >
      <Animated.Text style={[styles.label, labelStyle]}>{label}</Animated.Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flex: 1,
    height: 52,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...theme.type.button,
  },
});
