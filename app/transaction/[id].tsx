import { font } from '@/src/theme/fonts';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@shopify/restyle';

import { fetchTxDetails } from '@/src/api/tx-details';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import TokenIcon from '@/src/components/shared/TokenIcon';
import TokenPair from '@/src/components/shared/TokenPair';
import { ACTIVE_NETWORK, getTransactionExplorerUrl } from '@/src/constants/config';
import { useDisplayFiat } from '@/src/hooks/use-display-fiat';
import { usePrices } from '@/src/hooks/use-prices';
import { useIsVerifiedToken, useTokenIcon } from '@/src/hooks/use-token-list';
import { Theme } from '@/src/theme/theme';
import { useAppTheme } from '@/src/theme/ThemeContext';
import { shortenAddress } from '@/src/utils';
import { copyToClipboard } from '@/src/utils/copy-to-clipboard';

const ICONS = {
  close: require('@/src/assets/images/swap/close.svg'),
  tick: require('@/src/assets/images/transaction/tick.svg'),
  open: require('@/src/assets/images/transaction/open.svg'),
  copy: require('@/src/assets/images/transaction/copy.svg'),
  stellar: require('@/src/assets/token/stellar.png'),
};

const showAmount = (amount?: string) =>
  parseFloat(amount || '0').toLocaleString('en-US', { maximumFractionDigits: 7 });

const DetailRow = ({
  label,
  children,
  icon,
  onIconPress,
  iconLabel,
}: {
  label: string;
  children: React.ReactNode;
  icon?: number;
  onIconPress?: () => void;
  iconLabel?: string;
}) => (
  <Box flexDirection="row" alignItems="center" justifyContent="space-between" style={styles.row}>
    <Text fontSize={14} lineHeight={24} letterSpacing={0.28} color="textSubheading">
      {label}
    </Text>
    <Box flexDirection="row" alignItems="center" gap="s" flexShrink={1}>
      {children}
      {icon && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={iconLabel}
          hitSlop={10}
          onPress={onIconPress}
        >
          <Image source={icon} contentFit="contain" style={styles.rowIcon} />
        </TouchableOpacity>
      )}
    </Box>
  </Box>
);

const Value = ({ children }: { children: React.ReactNode }) => (
  <Text
    fontSize={14}
    lineHeight={24}
    letterSpacing={0.28}
    {...font('medium')}
    color="textPrimary"
    textAlign="right"
    numberOfLines={1}
  >
    {children}
  </Text>
);

const TransactionDetailScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme<Theme>();
  const { isDark } = useAppTheme();
  const {
    hash,
    from,
    to,
    amount,
    createdAt,
    assetCode,
    assetIssuer,
    assetContract,
    feeAmount,
    feeCode,
    soldAmount,
    soldCode,
    soldIssuer,
    soldContract,
  } = useLocalSearchParams<{
    id: string;
    hash: string;
    from: string;
    to: string;
    amount: string;
    assetCode: string;
    assetIssuer?: string;
    assetContract?: string;
    createdAt: string;
    feeAmount?: string;
    feeCode?: string;
    soldAmount?: string;
    soldCode?: string;
    soldIssuer?: string;
    soldContract?: string;
  }>();
  // Set for a swap: what was given for the amount above.
  const sold =
    soldAmount && soldCode
      ? { amount: soldAmount, code: soldCode, issuer: soldIssuer, contract: soldContract }
      : null;
  const code = assetCode || 'XLM';
  const iconUrl = useTokenIcon(code, assetIssuer || undefined, assetContract || undefined);
  const verified = useIsVerifiedToken({
    code,
    issuer: assetIssuer || undefined,
    sacContractId: assetContract || undefined,
  });
  const { data: prices } = usePrices();
  const { formatToken } = useDisplayFiat();

  const { data: txDetails } = useQuery({
    queryKey: ['tx-details', hash],
    queryFn: () => fetchTxDetails(hash),
    enabled: !!hash,
    staleTime: Infinity,
  });

  const date = createdAt ? new Date(createdAt) : null;

  // What this wallet paid, when we know it. Otherwise the transaction's own fee,
  // always in XLM, which someone else may have covered.
  const [fee, feeSymbol = 'XLM'] = feeAmount
    ? [String(parseFloat(feeAmount)), feeCode]
    : txDetails?.fee && txDetails.fee !== '—'
      ? txDetails.fee.split(' ')
      : [];
  const feeFiat = fee ? formatToken(fee, prices?.[feeSymbol]?.price, { approx: false }).text : null;

  const priced = verified && !!prices?.[code]?.price;
  const fiat = priced ? formatToken(amount || '0', prices[code].price).text : null;

  const [slide] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.timing(slide, { toValue: 0, duration: 280, useNativeDriver: true }).start();
  }, [slide]);
  const close = () => {
    Animated.timing(slide, { toValue: 1, duration: 200, useNativeDriver: true }).start(() =>
      router.back(),
    );
  };
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 900] });

  return (
    <Box flex={1}>
      <StatusBar style="light" />
      <Pressable
        accessibilityLabel="Close"
        onPress={close}
        style={[styles.backdrop, { opacity: isDark ? 0.9 : 0.5 }]}
      />

      <Animated.View
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.surfaceBase,
            marginTop: insets.top - 5,
            transform: [{ translateY }],
          },
        ]}
      >
        <Box alignItems="center" style={styles.grabberWrap}>
          <Box width={126} height={8} borderRadius={69} backgroundColor="inputOutline" />
        </Box>

        <Box flexDirection="row" alignItems="center" justifyContent="center" style={styles.header}>
          <Text fontSize={18} lineHeight={26} {...font('medium')} color="textPrimary">
            {sold ? 'Swap details' : 'Transaction details'}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={8}
            onPress={close}
            style={[styles.close, { backgroundColor: theme.colors.controlBg }]}
          >
            <Image
              source={ICONS.close}
              contentFit="contain"
              tintColor={theme.colors.iconPrimary}
              style={styles.closeIcon}
            />
          </TouchableOpacity>
        </Box>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        >
          {sold ? (
            <Box alignItems="center" gap="m">
              <TokenPair
                from={sold}
                to={{ code, issuer: assetIssuer, contract: assetContract }}
                size={56}
              />
              <Box alignItems="center">
                <Text
                  {...font('semibold')}
                  fontSize={26}
                  lineHeight={36}
                  letterSpacing={-0.4}
                  color="textPrimary"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  <Text {...font('regular')} fontSize={26} lineHeight={36} color="textSubheading">
                    {showAmount(sold.amount)} {sold.code} →{' '}
                  </Text>
                  {showAmount(amount)} {code}
                </Text>
                {fiat && (
                  <Text fontSize={16} lineHeight={24} color="textSubheading">
                    {fiat}
                  </Text>
                )}
              </Box>
            </Box>
          ) : (
            <Box alignItems="center" gap="m">
              <Box width={64} height={64} borderRadius={32} overflow="hidden">
                <TokenIcon iconUrl={iconUrl} code={code} unverified={!verified} size={64} />
              </Box>
              <Box alignItems="center">
                <Box flexDirection="row" alignItems="flex-end">
                  <Text
                    {...font('semibold')}
                    fontSize={56}
                    lineHeight={72}
                    letterSpacing={-1.4}
                    color="textPrimary"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={styles.amount}
                  >
                    {showAmount(amount)}
                  </Text>
                  <Text
                    {...font('semibold')}
                    fontSize={16}
                    lineHeight={24}
                    color="textPrimary"
                    style={styles.code}
                  >
                    {code}
                  </Text>
                </Box>
                {fiat && (
                  <Text fontSize={16} lineHeight={24} letterSpacing={0.32} color="textSubheading">
                    {fiat}
                  </Text>
                )}
              </Box>
            </Box>
          )}

          {/* Only confirmed transactions reach history. */}
          <Box
            flexDirection="row"
            alignItems="center"
            justifyContent="center"
            gap="s"
            style={styles.confirmed}
          >
            <Box style={styles.tickDot}>
              <Image source={ICONS.tick} contentFit="contain" style={styles.tickIcon} />
            </Box>
            <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
              Confirmed
            </Text>
          </Box>

          <Box
            backgroundColor="inputBox"
            borderColor="inputOutline"
            borderWidth={1}
            borderRadius={20}
            style={styles.card}
          >
            <DetailRow
              label="Transaction hash"
              icon={ICONS.open}
              iconLabel="View on Stellar Expert"
              onIconPress={() => hash && Linking.openURL(getTransactionExplorerUrl(hash))}
            >
              <TouchableOpacity
                disabled={!hash}
                accessibilityRole="link"
                accessibilityLabel="View on Stellar Expert"
                activeOpacity={0.7}
                hitSlop={8}
                onPress={() => hash && Linking.openURL(getTransactionExplorerUrl(hash))}
              >
                <Value>{hash ? shortenAddress(hash) : '—'}</Value>
              </TouchableOpacity>
            </DetailRow>
            <DetailRow label="Date">
              {date ? (
                <Box flexDirection="row" alignItems="center" gap="s">
                  <Value>{format(date, 'HH:mm')}</Value>
                  <Box width={6} height={6} borderRadius={3} backgroundColor="dotInactive" />
                  <Value>{format(date, 'dd/MM/yy')}</Value>
                </Box>
              ) : (
                <Value>—</Value>
              )}
            </DetailRow>
            {!sold && (
              <>
                <DetailRow
                  label="From"
                  icon={from ? ICONS.copy : undefined}
                  iconLabel="Copy sender address"
                  onIconPress={() => copyToClipboard(from)}
                >
                  <Value>{from ? shortenAddress(from) : '—'}</Value>
                </DetailRow>
                <DetailRow
                  label="To"
                  icon={to ? ICONS.copy : undefined}
                  iconLabel="Copy recipient address"
                  onIconPress={() => copyToClipboard(to)}
                >
                  <Value>{to ? shortenAddress(to) : '—'}</Value>
                </DetailRow>
              </>
            )}
            <DetailRow label="Network fee">
              <Value>
                {fee ? (feeFiat ? `${feeFiat} (${fee} ${feeSymbol})` : `${fee} ${feeSymbol}`) : '—'}
              </Value>
            </DetailRow>
            <Box
              flexDirection="row"
              alignItems="center"
              justifyContent="space-between"
              style={styles.row}
            >
              <Text fontSize={14} lineHeight={24} letterSpacing={0.28} color="textSubheading">
                Network
              </Text>
              <Box flexDirection="row" alignItems="center" gap="s">
                <Image source={ICONS.stellar} contentFit="contain" style={styles.networkLogo} />
                <Text
                  fontSize={14}
                  lineHeight={24}
                  letterSpacing={0.28}
                  {...font('medium')}
                  color="textPrimary"
                >
                  Stellar {ACTIVE_NETWORK.network === 'TESTNET' ? 'Testnet' : 'Mainnet'}
                </Text>
              </Box>
            </Box>
          </Box>
        </ScrollView>
      </Animated.View>
    </Box>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#121212',
  },
  sheet: {
    flex: 1,
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    overflow: 'hidden',
  },
  grabberWrap: {
    paddingTop: 10,
  },
  header: {
    marginTop: 20,
    height: 40,
    paddingHorizontal: 24,
  },
  close: {
    position: 'absolute',
    right: 24,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    width: 20,
    height: 20,
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 37,
  },
  amount: {
    maxWidth: 260,
  },
  code: {
    marginLeft: 4,
    marginBottom: 12,
  },
  confirmed: {
    marginTop: 20,
  },
  tickDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#76B101',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickIcon: {
    width: 20,
    height: 20,
  },
  card: {
    marginTop: 32,
    padding: 20,
    gap: 8,
  },
  row: {
    paddingVertical: 8,
    gap: 12,
  },
  rowIcon: {
    width: 18,
    height: 18,
  },
  networkLogo: {
    width: 22,
    height: 20,
    borderRadius: 4,
  },
});

export default TransactionDetailScreen;
