import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import type { QrColor } from '@/src/lib/qr-colors';
import { font } from '@/src/theme/fonts';
import React from 'react';
import { StyleSheet, type View } from 'react-native';
import LatchQr, { QR_INK } from './LatchQr';

interface Props {
  address: string;
  color: QrColor;
  assetsLabel: string;
  ref: React.Ref<View>;
}

/** The picture that gets shared. Kept off screen, and always light so it reads anywhere. */
const ShareImage = ({ address, color, assetsLabel, ref }: Props) => (
  <Box
    pointerEvents="none"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    style={styles.offScreen}
  >
    <Box ref={ref} collapsable={false} style={styles.image}>
      <Text allowFontScaling={false} fontSize={20} lineHeight={28} {...font('semibold')} style={styles.ink}>
        My Latch address
      </Text>
      <LatchQr value={address} color={color} />
      <Text allowFontScaling={false} fontSize={15} lineHeight={24} textAlign="center" style={styles.ink}>
        {`${address.slice(0, 28)}\n${address.slice(28)}`}
      </Text>
      <Text allowFontScaling={false} fontSize={14} lineHeight={22} {...font('medium')} style={styles.ink}>
        {assetsLabel}
      </Text>
    </Box>
  </Box>
);

const styles = StyleSheet.create({
  offScreen: {
    position: 'absolute',
    left: -2000,
    top: 0,
  },
  image: {
    width: 390,
    alignItems: 'center',
    gap: 20,
    paddingVertical: 36,
    backgroundColor: '#F3F3F3',
  },
  ink: {
    color: QR_INK,
  },
});

export default ShareImage;
