import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { font } from '@/src/theme/fonts';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { AccessibilityActionEvent, LayoutChangeEvent, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const YELLOW = '#FFC508';
const INK = '#111111';
const HEIGHT = 56;
const KNOB = 72;
const PAD = 4;

/**
 * A track you drag the knob across to confirm. Slower than a tap on purpose: it
 * makes someone stop on what they're agreeing to. Screen readers get a plain
 * "activate" action instead of the drag.
 */
const SlideToConfirm = ({ label, onConfirm }: { label: string; onConfirm: () => void }) => {
  const [trackWidth, setTrackWidth] = useState(0);
  const x = useSharedValue(0);
  const max = Math.max(0, trackWidth - KNOB - PAD * 2);

  const confirm = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onConfirm();
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-12, 12])
    .onChange((e) => {
      x.value = Math.min(max, Math.max(0, x.value + e.changeX));
    })
    .onEnd(() => {
      if (max > 0 && x.value > max * 0.85) {
        x.value = withTiming(max, { duration: 120 });
        scheduleOnRN(confirm);
      } else {
        x.value = withSpring(0, { damping: 18, stiffness: 220 });
      }
    });

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const labelStyle = useAnimatedStyle(() => ({
    opacity: max > 0 ? interpolate(x.value, [0, max * 0.6], [1, 0]) : 1,
  }));

  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'activate') confirm();
  };

  return (
    <Box
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityActions={[{ name: 'activate', label }]}
      onAccessibilityAction={onAccessibilityAction}
      onLayout={(e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width)}
      style={styles.track}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.labelWrap, labelStyle]}>
        <Text fontSize={16} lineHeight={24} {...font('semibold')} color="textSubheading">
          {label}
        </Text>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.knob, knobStyle]}>
          <Ionicons name="arrow-forward" size={24} color={INK} />
        </Animated.View>
      </GestureDetector>
    </Box>
  );
};

const styles = StyleSheet.create({
  track: {
    height: HEIGHT,
    borderRadius: HEIGHT / 2,
    borderWidth: 1.5,
    borderColor: YELLOW,
    padding: PAD - 1.5,
    justifyContent: 'center',
  },
  labelWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: KNOB,
  },
  knob: {
    width: KNOB,
    height: HEIGHT - PAD * 2,
    borderRadius: (HEIGHT - PAD * 2) / 2,
    backgroundColor: YELLOW,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default SlideToConfirm;
