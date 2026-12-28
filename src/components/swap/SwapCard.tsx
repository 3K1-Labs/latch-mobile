import { MAX_TEXT_SCALE } from '@/src/utils/max-text-scale';
import { font } from '@/src/theme/fonts';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import React from 'react';
import { ImageSourcePropType, StyleSheet, TextInput, TouchableOpacity } from 'react-native';

const CHEVRON = require('@/src/assets/images/swap/chevron-down.svg');

interface SwapCardProps {
  tokenCode: string;
  tokenIcon: ImageSourcePropType;
  amount: string;
  /** Value in the display currency, under the amount. */
  fiatValue?: string;
  /** What the account holds, on the right under the token. */
  balance?: string;
  /** Shows "Max" after the balance. */
  onMax?: () => void;
  editable?: boolean;
  /** Dims the amount while a new quote is on its way. */
  pending?: boolean;
  onAmountChange?: (text: string) => void;
  onTokenSelect?: () => void;
  onFocusChange?: (focused: boolean) => void;
}

const formatDisplayAmount = (value: string) => {
  if (!value) return '';
  const num = parseFloat(value);
  if (isNaN(num)) return value;
  // Up to 7 dp (Stellar token precision) so small outputs aren't shown as 0.
  return num.toLocaleString('en-US', { maximumFractionDigits: 7 });
};

const SwapCard = ({
  tokenCode,
  tokenIcon,
  amount,
  fiatValue,
  balance,
  onMax,
  editable = false,
  pending = false,
  onAmountChange,
  onTokenSelect,
  onFocusChange,
}: SwapCardProps) => {
  const theme = useTheme<Theme>();
  const [isFocused, setIsFocused] = React.useState(false);
  const setFocus = (focused: boolean) => {
    setIsFocused(focused);
    onFocusChange?.(focused);
  };

  return (
    <Box backgroundColor="inputBox" borderRadius={24} style={styles.card}>
      <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm">
        <TextInput
          maxFontSizeMultiplier={MAX_TEXT_SCALE}
          style={[
            styles.amount,
            { color: theme.colors.textPrimary },
            pending && styles.pending,
          ]}
          value={isFocused ? amount : formatDisplayAmount(amount)}
          onChangeText={onAmountChange}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          editable={editable}
          placeholder="0"
          placeholderTextColor={theme.colors.textPlaceholder}
          keyboardType="decimal-pad"
          numberOfLines={1}
          accessibilityLabel={editable ? 'Amount to swap' : 'Amount you get'}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Select token, ${tokenCode} selected`}
          activeOpacity={0.7}
          onPress={onTokenSelect}
          disabled={!onTokenSelect}
          style={[styles.chip, { backgroundColor: theme.colors.chipBg }]}
        >
          <Image source={tokenIcon} style={styles.tokenIcon} />
          <Text fontSize={20} lineHeight={28} {...font('medium')} color="textPrimary">
            {tokenCode}
          </Text>
          {onTokenSelect && (
            <Image
              source={CHEVRON}
              contentFit="contain"
              tintColor={theme.colors.iconPrimary}
              style={styles.chevron}
            />
          )}
        </TouchableOpacity>
      </Box>

      <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm">
        <Text fontSize={16} lineHeight={22} color="textSubheading" numberOfLines={1} flexShrink={1}>
          {fiatValue ?? ''}
        </Text>
        {balance != null && (
          <Box flexDirection="row" alignItems="center" gap="s" flexShrink={1}>
            <Text fontSize={16} lineHeight={22} color="textSubheading" numberOfLines={1} flexShrink={1}>
              {balance}
            </Text>
            {onMax && (
              <TouchableOpacity accessibilityRole="button" hitSlop={8} onPress={onMax}>
                <Text fontSize={16} lineHeight={22} {...font('semibold')} color="textPrimary">
                  Max
                </Text>
              </TouchableOpacity>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
};

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 22,
    gap: 14,
    minHeight: 140,
  },
  amount: {
    flex: 1,
    fontSize: 40,
    lineHeight: 48,
    letterSpacing: -0.8,
    ...font('medium'),
    padding: 0,
  },
  pending: {
    opacity: 0.4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 40,
    paddingLeft: 8,
    paddingRight: 14,
    paddingVertical: 8,
  },
  tokenIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  chevron: {
    width: 18,
    height: 18,
    marginLeft: -2,
  },
});

export default SwapCard;
