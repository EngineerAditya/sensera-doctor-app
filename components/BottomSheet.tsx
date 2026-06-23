/**
 * components/BottomSheet.tsx
 *
 * One shared bottom-sheet shell: scrim + grabber + rounded top + safe-area +
 * keyboard avoidance + a reanimated slide/fade in-and-out. Replaces the three
 * near-identical sheet implementations (DateField, CountryPickerModal,
 * VitalEntryModal) and backs the new LabelPickerSheet.
 *
 * Contract: the parent keeps this mounted and toggles `visible`. We keep the
 * Modal alive briefly after `visible` flips false so the exit animation plays,
 * then unmount. Inner content is gated on `visible` so reanimated's `exiting`
 * fires. Consumers that are themselves conditionally mounted should hold an
 * internal `open` flag and delay their own unmount (see VitalEntryModal).
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../lib/theme';

const EXIT_MS = 240;

type Props = {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  showGrabber?: boolean;
  /** Extra style on the sheet container (e.g. horizontal padding). */
  contentStyle?: ViewStyle;
};

export function BottomSheet({
  visible,
  onClose,
  children,
  showGrabber = true,
  contentStyle,
}: Props) {
  const insets = useSafeAreaInsets();
  const [rendered, setRendered] = useState(visible);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (visible) {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      setRendered(true);
    } else {
      timer.current = setTimeout(() => setRendered(false), EXIT_MS);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [visible]);

  if (!rendered) return null;

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {visible && (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(160)}
          style={StyleSheet.absoluteFill}
        >
          <Pressable style={styles.backdrop} onPress={onClose} />
        </Animated.View>
      )}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.kav}
        pointerEvents="box-none"
      >
        {visible && (
          <Animated.View
            entering={SlideInDown.duration(280).easing(Easing.out(Easing.cubic))}
            exiting={SlideOutDown.duration(200)}
            style={[styles.sheet, { paddingBottom: insets.bottom + 16 }, contentStyle]}
          >
            {showGrabber && <View style={styles.grabber} />}
            {children}
          </Animated.View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: theme.colors.scrim,
  },
  kav: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: theme.colors.background,
    borderTopLeftRadius: theme.radius.xxl,
    borderTopRightRadius: theme.radius.xxl,
    paddingTop: 12,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.borderStrong,
    marginBottom: 20,
  },
});
