import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { Theme } from '@/src/theme/theme';

const TICK = require('@/src/assets/images/transaction/tick.svg');

/** 'idle' keeps the ring's space without drawing it, so the coin never moves. */
export type SendProgress = 'idle' | 'approving' | 'sending' | 'done';

const SIZE = 84;
const STROKE = 4;
const RADIUS = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * RADIUS;
const SENDING_ARC = 0.62;
const GREEN = '#76B101';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** A ring around the token: turns while the payment is going out, closes green once it's sent. */
const SendProgressRing = ({
  progress,
  children,
}: {
  progress: SendProgress;
  children: React.ReactNode;
}) => {
  const theme = useTheme<Theme>();
  const reducedMotion = useReducedMotion();
  const rotation = useSharedValue(0);
  const arc = useSharedValue(0);
  const tick = useSharedValue(0);

  const sending = progress === 'sending';
  const done = progress === 'done';

  useEffect(() => {
    const duration = reducedMotion ? 0 : 350;
    arc.value = withTiming(done ? 1 : sending ? SENDING_ARC : 0, { duration });
    tick.value = withTiming(done ? 1 : 0, { duration });
  }, [arc, tick, done, sending, reducedMotion]);

  useEffect(() => {
    if (!sending || reducedMotion) return;
    rotation.value = 0;
    rotation.value = withRepeat(withTiming(360, { duration: 1100, easing: Easing.linear }), -1);
    return () => cancelAnimation(rotation);
  }, [rotation, sending, reducedMotion]);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value - 90}deg` }],
  }));
  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: LENGTH * (1 - arc.value) }));
  const tickStyle = useAnimatedStyle(() => ({
    opacity: tick.value,
    transform: [{ scale: 0.6 + 0.4 * tick.value }],
  }));

  const circle = { cx: SIZE / 2, cy: SIZE / 2, r: RADIUS, strokeWidth: STROKE, fill: 'none' };

  return (
    <View style={styles.wrap}>
      {progress !== 'idle' && (
        <>
          <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
            <Circle {...circle} stroke={theme.colors.inputOutline} />
          </Svg>
          {(sending || done) && (
            <Animated.View style={[StyleSheet.absoluteFill, spinStyle]}>
              <Svg width={SIZE} height={SIZE}>
                <AnimatedCircle
                  {...circle}
                  stroke={done ? GREEN : theme.colors.primary700}
                  strokeLinecap="round"
                  strokeDasharray={LENGTH}
                  animatedProps={arcProps}
                />
              </Svg>
            </Animated.View>
          )}
        </>
      )}
      {children}
      {done && (
        <Animated.View style={[styles.tick, { borderColor: theme.colors.surfaceBase }, tickStyle]}>
          <Image source={TICK} contentFit="contain" style={styles.tickIcon} />
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 3,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickIcon: {
    width: 20,
    height: 20,
  },
});

export default SendProgressRing;
