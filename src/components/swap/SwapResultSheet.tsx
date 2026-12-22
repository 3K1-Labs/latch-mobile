import { font } from '@/src/theme/fonts';
import { SetupButton } from '@/src/components/onboarding/SetupChrome';
import BottomSheet from '@/src/components/shared/BottomSheet';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { Theme } from '@/src/theme/theme';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { ImageSourcePropType, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const GREEN = '#76B101';
const RED = '#E5484D';
const ICON = 64;

export interface SwapLeg {
  code: string;
  amount: string;
  icon: ImageSourcePropType;
}

export type SwapResult =
  | { ok: true; from: SwapLeg; to: SwapLeg }
  | { ok: false; message: string; from?: SwapLeg; to?: SwapLeg };

interface Props {
  result: SwapResult | null;
  onClose: () => void;
  onViewActivity: () => void;
  onTryAgain: () => void;
}

/** The two tokens, overlapping, with a tick or a cross on the one you get. */
const PairBadge = ({ from, to, ok }: { from?: SwapLeg; to?: SwapLeg; ok: boolean }) => {
  const theme = useTheme<Theme>();
  const ring = { borderColor: theme.colors.surfaceBase };
  return (
    <Box flexDirection="row" alignItems="center" style={styles.pair}>
      {from && <Image source={from.icon} style={[styles.icon, ring]} />}
      {to && <Image source={to.icon} style={[styles.icon, styles.second, ring]} />}
      <Box
        style={[styles.status, ring, { backgroundColor: ok ? GREEN : RED }]}
        accessibilityElementsHidden
      >
        <Ionicons name={ok ? 'checkmark' : 'close'} size={18} color="#FFFFFF" />
      </Box>
    </Box>
  );
};

/** What happened, once the swap is finished. */
const SwapResultSheet = ({ result: current, onClose, onViewActivity, onTryAgain }: Props) => {
  const theme = useTheme<Theme>();
  const insets = useSafeAreaInsets();
  // The sheet is still on screen while it slides away: keep what it showed.
  const [last, setLast] = useState(current);
  if (current && current !== last) setLast(current);
  const result = current ?? last;
  const ok = result?.ok ?? true;

  return (
    <BottomSheet
      visible={!!current}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom + 16, 32) }]}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Close"
        hitSlop={8}
        onPress={onClose}
        style={[styles.close, { backgroundColor: theme.colors.chipBg }]}
      >
        <Ionicons name="close" size={22} color={theme.colors.iconPrimary} />
      </TouchableOpacity>

      <PairBadge from={result?.from} to={result?.to} ok={ok} />

      <Text
        fontSize={26}
        lineHeight={34}
        {...font('semibold')}
        color="textPrimary"
        textAlign="center"
        style={styles.title}
      >
        {ok ? 'Swap complete' : 'Swap failed'}
      </Text>

      {result?.ok ? (
        <Box flexDirection="row" alignItems="center" justifyContent="center" gap="s">
          <Text fontSize={18} lineHeight={26} color="textSubheading">
            {result.from.amount} {result.from.code}
          </Text>
          <Ionicons name="arrow-forward" size={18} color={theme.colors.textSubheading} />
          <Text fontSize={18} lineHeight={26} {...font('medium')} color="textPrimary">
            {result.to.amount} {result.to.code}
          </Text>
        </Box>
      ) : (
        <Text fontSize={17} lineHeight={24} color="textSubheading" textAlign="center">
          {result && !result.ok ? result.message : ''}
        </Text>
      )}

      <Box style={styles.action}>
        <SetupButton
          label={ok ? 'View activity' : 'Try again'}
          onPress={ok ? onViewActivity : onTryAgain}
        />
      </Box>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 24,
    paddingTop: 32,
    alignItems: 'center',
  },
  close: {
    position: 'absolute',
    top: 8,
    right: 24,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pair: {
    // Room for the status badge, which hangs off the bottom right.
    paddingRight: 6,
    paddingBottom: 6,
  },
  icon: {
    width: ICON,
    height: ICON,
    borderRadius: ICON / 2,
    borderWidth: 4,
  },
  second: {
    marginLeft: -20,
  },
  status: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 20,
    marginBottom: 6,
  },
  action: {
    alignSelf: 'stretch',
    marginTop: 32,
  },
});

export default SwapResultSheet;
