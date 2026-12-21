import { QR_COLORS, type QrColor } from '@/src/lib/qr-colors';
import { CORNER_SIZE, qrShape } from '@/src/lib/qr-shape';
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Box from '@/src/components/shared/Box';
import Svg, { G, Path, Rect } from 'react-native-svg';

export const QR_INK = '#110F0F';
const MARK_YELLOW = '#FFBB2C';

const MARK_WIDTH = 31;
const MARK_HEIGHT = 16.58;
const MARK = [
  'M22.7102 0.000161904C27.2885 0.000161904 31 3.71166 31 8.28995L30.9994 8.39697C30.9424 12.8902 27.3106 16.522 22.8174 16.5789L22.7102 16.5796C18.4562 16.5795 14.9507 13.3751 14.4755 9.24842H11.8086C10.893 9.24842 10.1507 8.50615 10.1507 7.59052C10.1507 6.6749 10.893 5.93263 11.8086 5.93263H19.433C20.3486 5.93263 21.0909 6.6749 21.0909 7.59052C21.0909 8.50615 20.3486 9.24842 19.433 9.24842H17.829C18.2758 11.5367 20.2911 13.2638 22.7102 13.2638C25.4572 13.2638 27.6841 11.0369 27.6842 8.28995C27.6842 5.54292 25.4572 3.31595 22.7102 3.31595C21.6997 3.31596 20.7597 3.61741 19.975 4.13518C19.638 4.35754 19.2537 4.5116 18.8499 4.5116H18.0994C16.8341 4.51158 16.0643 3.17692 16.978 2.30178C18.4428 0.898982 20.4214 0.0284286 22.6032 0.000809518L22.7102 0.000161904Z',
  'M8.3968 0.000647614C10.5786 0.0282665 12.5572 0.89882 14.022 2.30162C14.9358 3.17676 14.1659 4.51142 12.9006 4.51144H12.1501C11.7463 4.51144 11.362 4.35739 11.025 4.13502C10.2403 3.61725 9.30027 3.3158 8.28979 3.31578C5.54275 3.31578 3.31578 5.54275 3.31578 8.28979C3.31582 11.0368 5.54277 13.2636 8.28979 13.2636C9.24902 13.2636 10.1447 12.9919 10.9044 12.5215C11.2302 12.3197 11.5967 12.1808 11.9799 12.1808H12.793C14.0697 12.1809 14.8339 13.5347 13.8934 14.3981C12.418 15.7525 10.4506 16.5794 8.28979 16.5794L8.18261 16.5788C3.68932 16.5219 0.057527 12.8901 0.000647614 8.3968L0 8.28979C0 3.7115 3.7115 0 8.28979 0L8.3968 0.000647614Z',
];

/** The address as a QR code on a coloured card, with the Latch mark in the middle. */
const LatchQr = ({ value, color, size = 222 }: { value: string; color: QrColor; size?: number }) => {
  const qr = useMemo(() => qrShape(value), [value]);
  const far = qr.size - CORNER_SIZE;
  // The mark is 40pt wide when the code is 222pt.
  const markScale = (qr.size * 40) / 222 / MARK_WIDTH;

  return (
    <Box
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR code for your address"
      style={[
        styles.card,
        { backgroundColor: QR_COLORS[color] },
        color === 'white' && styles.outlined,
      ]}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
        <Path d={qr.path} fill={QR_INK} />
        {[
          [0, 0],
          [far, 0],
          [0, far],
        ].map(([x, y]) => (
          <G key={`${x}-${y}`}>
            <Rect x={x + 0.5} y={y + 0.5} width={6} height={6} rx={1.5} stroke={QR_INK} strokeWidth={1} fill="none" />
            <Rect x={x + 2} y={y + 2} width={3} height={3} rx={0.8} fill={QR_INK} />
          </G>
        ))}
        <G
          transform={`translate(${(qr.size - MARK_WIDTH * markScale) / 2} ${(qr.size - MARK_HEIGHT * markScale) / 2}) scale(${markScale})`}
        >
          {MARK.map((d) => (
            <Path key={d} d={d} fill={color === 'white' ? MARK_YELLOW : QR_INK} />
          ))}
        </G>
      </Svg>
    </Box>
  );
};

const styles = StyleSheet.create({
  card: {
    alignSelf: 'center',
    padding: 24,
    borderRadius: 40,
  },
  outlined: {
    // Inside the padding, so the card stays the same size in every colour.
    borderWidth: 1,
    borderColor: '#EBEBEB',
    padding: 23,
  },
});

export default LatchQr;
