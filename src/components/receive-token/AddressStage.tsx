import { font } from '@/src/theme/fonts';
import ShareCard from '@/src/components/receive-token/ShareCard';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import { type TokenBalance } from '@/src/hooks/use-portfolio';
import { useTokenIcon } from '@/src/hooks/use-token-list';
import { shortenAddress } from '@/src/utils';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import QRCode from 'react-native-qrcode-svg';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

const STELLAR_LOGO = require('@/src/assets/token/stellar.png');
const ICONS = {
  share: require('@/src/assets/images/receive/share.svg'),
  copy: require('@/src/assets/images/receive/copy-dark.svg'),
  latch: require('@/src/assets/images/receive/latch-mark.svg'),
};

interface Props {
  token: TokenBalance;
  address: string;
  onCopy: () => void;
}

const MAX_TILT = 14;
const PERSPECTIVE = 1200;
// The card tilts about its centre, so half of it would sink behind the screen's
// plane and be cut off. Lifting it this far first keeps every corner in front.
const LIFT = 80;
const SPRING = { damping: 14, stiffness: 160 };

type Mat = number[];

/** 4x4 product, column-major (index = column * 4 + row), as React Native expects. */
const multiply = (a: Mat, b: Mat): Mat => {
  'worklet';
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  }
  return out;
};

/** Perspective, then a lift toward the viewer, then the tilt and scale. */
const tiltMatrix = (dx: number, dy: number, rx: number, ry: number, scale: number): Mat => {
  'worklet';
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  // Lifting brings the card closer, which enlarges it; shrink it back to size.
  const s = (scale * (PERSPECTIVE - LIFT)) / PERSPECTIVE;
  const perspective = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / PERSPECTIVE, 0, 0, 0, 1];
  const move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, dx, dy, LIFT, 1];
  const rotY = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
  const rotX = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
  const size = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
  return multiply(perspective, multiply(move, multiply(rotY, multiply(rotX, size))));
};

/** Tilts its card toward the finger as it's dragged, and springs flat on release. */
const TiltCard = ({ children }: { children: React.ReactNode }) => {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const pressed = useSharedValue(0);

  const pan = Gesture.Pan()
    .onBegin(() => {
      pressed.value = withSpring(1, SPRING);
    })
    .onUpdate((e) => {
      x.value = e.translationX;
      y.value = e.translationY;
    })
    .onFinalize(() => {
      x.value = withSpring(0, SPRING);
      y.value = withSpring(0, SPRING);
      pressed.value = withSpring(0, SPRING);
    });

  const style = useAnimatedStyle(() => {
    const range = [-140, 140];
    const clamp = Extrapolation.CLAMP;
    const toRad = Math.PI / 180;
    return {
      transform: [
        {
          matrix: tiltMatrix(
            interpolate(x.value, range, [-14, 14], clamp),
            interpolate(y.value, range, [-14, 14], clamp),
            interpolate(y.value, range, [MAX_TILT, -MAX_TILT], clamp) * toRad,
            interpolate(x.value, range, [-MAX_TILT, MAX_TILT], clamp) * toRad,
            1 + pressed.value * 0.03,
          ),
        },
      ],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={style}>{children}</Animated.View>
    </GestureDetector>
  );
};

const AddressStage = ({ token, address, onCopy }: Props) => {
  const theme = useTheme<Theme>();
  const iconUrl = useTokenIcon(token.code, token.issuer);
  const [showShareCard, setShowShareCard] = useState(false);
  const logoSource = iconUrl ? { uri: iconUrl } : STELLAR_LOGO;

  return (
    <Box flex={1} style={styles.body}>
      <Box flex={1} alignItems="center" justifyContent="center">
        <TiltCard>
          <Box
            backgroundColor="inputBox"
            borderColor="inputOutline"
            borderWidth={1}
            style={styles.card}
          >
            <Box alignItems="center" justifyContent="center" style={styles.qr}>
              <QRCode
                value={address}
                size={192}
                logo={logoSource}
                logoSize={44}
                logoBackgroundColor="white"
                logoBorderRadius={12}
                logoMargin={4}
              />
            </Box>

            <Box
              flexDirection="row"
              alignItems="flex-end"
              justifyContent="space-between"
              style={styles.meta}
            >
              <Box gap="xs" flexShrink={1}>
                <Text fontSize={12} lineHeight={20} color="textSubheading">
                  Stellar Wallet
                </Text>
                <Text fontSize={14} lineHeight={22} {...font('medium')} color="textPrimary">
                  {shortenAddress(address)}
                </Text>
              </Box>
              <Image source={ICONS.latch} contentFit="contain" style={styles.latchMark} />
            </Box>
          </Box>
        </TiltCard>

        <Text
          fontSize={12}
          lineHeight={20}
          color="textSubheading"
          textAlign="center"
          style={styles.caption}
        >
          Use this address to receive {token.code} on Stellar.
        </Text>
      </Box>

      <Box flexDirection="row" gap="sm">
        <TouchableOpacity
          accessibilityRole="button"
          activeOpacity={0.8}
          onPress={() => setShowShareCard(true)}
          style={[
            styles.button,
            styles.shareButton,
            { backgroundColor: theme.colors.inputBox, borderColor: theme.colors.inputOutline },
          ]}
        >
          <Image
            source={ICONS.share}
            contentFit="contain"
            tintColor={theme.colors.iconPrimary}
            style={styles.buttonIcon}
          />
          <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
            Share
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Copy address"
          activeOpacity={0.8}
          onPress={onCopy}
          style={[styles.button, { backgroundColor: theme.colors.buttonBg }]}
        >
          <Image
            source={ICONS.copy}
            contentFit="contain"
            tintColor={theme.colors.buttonLabel}
            style={styles.buttonIcon}
          />
          <Text fontSize={16} lineHeight={24} {...font('medium')} color="buttonLabel">
            Copy
          </Text>
        </TouchableOpacity>
      </Box>

      {showShareCard && (
        <ShareCard token={token} address={address} onClose={() => setShowShareCard(false)} />
      )}
    </Box>
  );
};

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  card: {
    width: 253,
    borderRadius: 28,
    padding: 14,
    paddingBottom: 18,
  },
  qr: {
    height: 224,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
  },
  meta: {
    marginTop: 13,
    paddingHorizontal: 3,
  },
  latchMark: {
    width: 31,
    height: 16.58,
    marginBottom: 3,
  },
  caption: {
    width: 241,
    marginTop: 12,
  },
  button: {
    flex: 1,
    height: 48,
    borderRadius: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shareButton: {
    borderWidth: 1,
  },
  buttonIcon: {
    width: 20,
    height: 20,
  },
});

export default AddressStage;
