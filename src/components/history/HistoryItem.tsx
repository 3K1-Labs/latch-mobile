import { font } from '@/src/theme/fonts';
import { StellarPayment } from '@/src/hooks/use-stellar-transactions';
import { useIsVerifiedToken, useTokenIcon } from '@/src/hooks/use-token-list';
import { useNow } from '@/src/hooks/use-now';
import { formatRelativeTime, shortenAddress } from '@/src/utils';
import { formatTokenAmount } from '@/src/utils/format-amount';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import { StyleSheet, TouchableOpacity } from 'react-native';
import Box from '../shared/Box';
import Text from '../shared/Text';
import TokenIcon from '../shared/TokenIcon';
import TokenPair from '../shared/TokenPair';

const ARROW = require('@/src/assets/images/history/arrow-down.svg');

const HistoryItem = ({
  item,
  smartAccountAddress,
  handleRowPress,
  showDirection = false,
  hideAmount = false,
}: {
  item: StellarPayment;
  smartAccountAddress: string | null;
  handleRowPress: (tx: StellarPayment) => void;
  showDirection?: boolean;
  /** Covers the amount while the dashboard's balances are hidden. */
  hideAmount?: boolean;
}) => {
  const iconUrl = useTokenIcon(item.assetCode ?? 'XLM', item.assetIssuer, item.assetContract);
  const verified = useIsVerifiedToken({
    code: item.assetCode ?? 'XLM',
    issuer: item.assetIssuer,
    sacContractId: item.assetContract,
  });
  const now = useNow(60_000);
  const theme = useTheme<Theme>();

  const isSent = item.txType === 'send' || (item.txType === 'unknown' && item.from === smartAccountAddress);
  const isReceived = item.txType === 'receive' || (item.txType === 'unknown' && item.to === smartAccountAddress);
  const isSwap = item.txType === 'swap';
  const isBridge = item.txType === 'bridge';
  // A swap normally arrives as one row (fold-swaps.ts). One that couldn't be
  // folded has a row per leg, so sign each by its own direction.
  const isOutgoingLeg = item.from === smartAccountAddress;
  const code = item.assetCode ?? 'XLM';
  const formattedAmount = formatTokenAmount(item.amount);

  const label = item.isNetworkFee
    ? 'Network fee'
    : isSwap
    ? 'Swap'
    : isBridge
      ? 'Bridge'
      : isSent
        ? 'Sent'
        : isReceived
          ? 'Received'
          : 'Contract Call';
  const counterparty = item.isNetworkFee
    ? 'Paid to the network'
    : item.swap
    ? `${item.swap.from.code} → ${item.swap.to.code} · ${formatRelativeTime(item.createdAt, now)}`
    : isSent
    ? `To: ${shortenAddress(item.to)}`
    : isReceived
      ? `From: ${shortenAddress(item.from)}`
      : code;

  return (
    <TouchableOpacity activeOpacity={0.7} onPress={() => handleRowPress(item)}>
      <Box flexDirection="row" alignItems="center" gap="sm" borderRadius={16} style={styles.row}>
        {/* One width for both, so names line up down the list. */}
        <Box width={40} alignItems="center">
          {item.swap ? (
            <TokenPair from={item.swap.from} to={item.swap.to} size={20} />
          ) : (
            <TokenIcon iconUrl={iconUrl} code={item.assetCode} unverified={!verified} size={32} />
          )}
        </Box>
        <Box flex={1} gap="xs">
          <Box flexDirection="row" alignItems="center" gap="s">
            <Text variant="p6" {...font('medium')} lineHeight={24} letterSpacing={0} color="textPrimary">
              {label}
            </Text>
            {showDirection && (isSent || isReceived) && (
              <Image
                source={ARROW}
                tintColor={theme.colors.iconPrimary}
                style={[styles.arrow, isSent && styles.arrowUp]}
              />
            )}
          </Box>
          <Text
            variant="p7"
            lineHeight={14}
            letterSpacing={0}
            color="textSubheading"
            numberOfLines={1}
          >
            {counterparty}
          </Text>
        </Box>
        <Box alignItems="flex-end" gap="xs">
          <Text variant="p6" {...font('semibold')} lineHeight={24} letterSpacing={0} color="textPrimary">
            {hideAmount
              ? '****'
              : isSwap || isBridge
                ? `${isOutgoingLeg ? '-' : '+'}${formattedAmount} ${code}`
                : isSent || isReceived
                  ? `${isSent ? '-' : '+'}${formattedAmount} ${code}`
                  : '—'}
          </Text>
          <Text variant="p7" lineHeight={14} letterSpacing={0} color="textSubheading">
            {!item.swap
              ? formatRelativeTime(item.createdAt, now)
              : hideAmount
                ? '****'
                : `-${formatTokenAmount(item.swap.from.amount)} ${item.swap.from.code}`}
          </Text>
        </Box>
      </Box>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  arrow: {
    width: 16,
    height: 16,
  },
  // The design flips the received arrow vertically for sent rows.
  arrowUp: {
    transform: [{ scaleY: -1 }],
  },
});

export default HistoryItem;
