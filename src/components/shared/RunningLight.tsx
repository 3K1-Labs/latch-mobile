import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet } from 'react-native';
import Box from '@/src/components/shared/Box';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const STROKE = 3;
/** Gap between the button's edge and the light. */
const OUTSET = 3;
const LAP_MS = 1400;

/** off; running (waiting for approval); approved (on its way); done. */
export type RunningLightState = 'off' | 'running' | 'approved' | 'done';

interface Props {
  state: RunningLightState;
  /** Colour of the light until approval. */
  from: string;
  /** Colour from approval on, and of the full ring when done. */
  to: string;
  children: React.ReactNode;
}

/**
 * A light running clockwise round a pill-shaped child: one colour until the
 * work is approved, another after, and a full ring in that colour when done.
 * The child keeps its own size; the light sits just outside it.
 */
const RunningLight = ({ state, from, to, children }: Props) => {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const offset = useSharedValue(0);

  const width = size.width + OUTSET * 2;
  const height = size.height + OUTSET * 2;
  const r = height / 2;
  const perimeter = 2 * Math.max(width - 2 * r, 0) + 2 * Math.PI * r;
  const tail = perimeter * 0.28;
  const spinning = state === 'running' || state === 'approved';

  // Drawn clockwise from the top-left, so moving the dash forward along the
  // path moves it clockwise on screen.
  const x0 = STROKE / 2;
  const y0 = STROKE / 2;
  const d =
    `M ${x0 + r} ${y0} H ${x0 + width - r} ` +
    `A ${r} ${r} 0 0 1 ${x0 + width - r} ${y0 + height} ` +
    `H ${x0 + r} ` +
    `A ${r} ${r} 0 0 1 ${x0 + r} ${y0} Z`;

  useEffect(() => {
    if (!spinning || perimeter <= 0) {
      cancelAnimation(offset);
      offset.value = 0;
      return;
    }
    offset.value = withRepeat(
      withTiming(offset.value - perimeter, { duration: LAP_MS, easing: Easing.linear }),
      -1,
    );
    return () => cancelAnimation(offset);
  }, [spinning, perimeter, offset]);

  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: offset.value }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (w !== size.width || h !== size.height) setSize({ width: w, height: h });
  };

  return (
    <Box>
      <Box onLayout={onLayout}>{children}</Box>
      {state !== 'off' && size.width > 0 && (
        <Svg
          pointerEvents="none"
          width={width + STROKE}
          height={height + STROKE}
          style={[styles.light, { left: -OUTSET - STROKE / 2, top: -OUTSET - STROKE / 2 }]}
        >
          {state === 'done' ? (
            <Path d={d} fill="none" stroke={to} strokeWidth={STROKE} />
          ) : (
            <AnimatedPath
              d={d}
              fill="none"
              stroke={state === 'approved' ? to : from}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={[tail, perimeter - tail]}
              animatedProps={animatedProps}
            />
          )}
        </Svg>
      )}
    </Box>
  );
};

const styles = StyleSheet.create({
  light: {
    position: 'absolute',
  },
});

export default RunningLight;
