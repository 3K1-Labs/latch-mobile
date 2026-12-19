import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';

import {
  MASCOT_BODY_XML,
  MASCOT_FEET_Y,
  MASCOT_HIPS_Y,
  MASCOT_LEGS_XML,
  MASCOT_SHADOW_XML,
  MASCOT_VIEWBOX,
} from './bouncing-mascot-art';

/** How far the body dips at the bottom of a bounce, in viewBox units. */
const DIP = 9;
const LEG_LENGTH = MASCOT_FEET_Y - MASCOT_HIPS_Y;

/**
 * The mascot doing a knees-only bounce while something loads: the feet stay
 * planted, the legs bend, and the body rides up and down on them. Holds still
 * when the system asks for reduced motion.
 */
export const BouncingMascot = ({
  size = 160,
  reduceMotion = false,
}: {
  size?: number;
  reduceMotion?: boolean;
}) => {
  // 0 = standing tall, 1 = bottom of the bounce.
  const dip = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(dip);
      dip.value = 0;
      return;
    }
    dip.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 170, easing: Easing.in(Easing.quad) }),
        withTiming(0, { duration: 230, easing: Easing.out(Easing.quad) }),
      ),
      -1,
    );
    return () => cancelAnimation(dip);
  }, [dip, reduceMotion]);

  const unit = size / MASCOT_VIEWBOX;

  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dip.value * DIP * unit }],
  }));

  // Scale the legs about their bottom edge so the feet stay on the ground:
  // a plain scale shrinks towards the middle, so push it back down by half
  // of what it lost.
  const legsHeight = LEG_LENGTH * unit;
  const legsStyle = useAnimatedStyle(() => {
    const scale = 1 - (dip.value * DIP) / LEG_LENGTH;
    return { transform: [{ translateY: ((1 - scale) * legsHeight) / 2 }, { scaleY: scale }] };
  });

  const layer = { width: size, height: size };

  return (
    <View style={layer} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={MASCOT_SHADOW_XML} width={size} height={size} style={StyleSheet.absoluteFill} />
      <Animated.View
        style={[styles.legs, { top: MASCOT_HIPS_Y * unit, height: legsHeight }, legsStyle]}
      >
        <SvgXml xml={MASCOT_LEGS_XML} width={size} height={legsHeight} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, bodyStyle]}>
        <SvgXml xml={MASCOT_BODY_XML} width={size} height={size} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  legs: { position: 'absolute', left: 0, right: 0 },
});
