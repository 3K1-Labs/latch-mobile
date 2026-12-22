import { RoundBackButton } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import TokenIcon from '@/src/components/shared/TokenIcon';
import { usePortfolio, type TokenBalance } from '@/src/hooks/use-portfolio';
import { useTrackedTokens } from '@/src/hooks/use-tracked-tokens';
import { useDashboardPrefsStore } from '@/src/store/dashboard-prefs';
import { useWalletStore } from '@/src/store/wallet';
import { font } from '@/src/theme/fonts';
import { useAppTheme } from '@/src/theme/ThemeContext';
import { shortenAddress } from '@/src/utils';
import { formatTokenAmount } from '@/src/utils/format-amount';
import { Theme } from '@/src/theme/theme';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function HiddenTokenRow({
  token,
  action,
  onPress,
}: {
  token: TokenBalance;
  action: 'Show' | 'Hide';
  onPress: () => void;
}) {
  const balanceHidden = useDashboardPrefsStore((s) => s.balanceHidden);
  const amount = balanceHidden ? '****' : formatTokenAmount(token.amount);

  return (
    <Box
      flexDirection="row"
      alignItems="center"
      gap="sm"
      backgroundColor="inputBox"
      borderWidth={1}
      borderColor="inputOutline"
      borderRadius={16}
      style={styles.row}
    >
      <TokenIcon code={token.code} unverified size={32} />
      <Box flex={1} gap="xs">
        <Text variant="p6" {...font('medium')} lineHeight={24} color="textPrimary" numberOfLines={1}>
          {`${amount} ${token.code}`}
        </Text>
        {/* The issuer, or the contract, is the only way to tell two tokens with one name apart. */}
        <Text variant="p7" lineHeight={18} color="textSubheading" numberOfLines={1}>
          {token.issuer
            ? `Issuer: ${shortenAddress(token.issuer)}`
            : `Contract: ${shortenAddress(token.sacContractId)}`}
        </Text>
      </Box>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${action} ${token.code}`}
        hitSlop={12}
        onPress={onPress}
      >
        <Text variant="p6" {...font('medium')} lineHeight={24} color="textPrimary">
          {action}
        </Text>
      </TouchableOpacity>
    </Box>
  );
}

function SpamWarning() {
  const theme = useTheme<Theme>();
  return (
    <Box
      accessibilityRole="alert"
      flexDirection="row"
      gap="sm"
      backgroundColor="alertSurface"
      borderWidth={1}
      borderColor="alertBorder"
      borderRadius={16}
      padding="m"
    >
      <Ionicons name="warning" size={20} color={theme.colors.alertTitle} />
      <Box flex={1} gap="xs">
        <Text variant="p6" {...font('semibold')} lineHeight={20} color="alertTitle">
          These could be spam
        </Text>
        <Text fontSize={14} lineHeight={20} color="alertBody">
          Don’t open links or approve anything for them. It could drain your account.
        </Text>
      </Box>
    </Box>
  );
}

/**
 * Tokens someone sent this account that aren't ones we ship. They never get a
 * price or count in the total; showing one only lists it in My assets.
 */
const HiddenTokens = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark } = useAppTheme();
  const { smartAccountAddress, accounts, activeAccountIndex } = useWalletStore();
  const { tokens: trackedTokens } = useTrackedTokens();
  const setTokenVisible = useDashboardPrefsStore((s) => s.setTokenVisible);
  const { data, hiddenTokens } = usePortfolio(
    smartAccountAddress,
    accounts[activeAccountIndex]?.gAddress,
    trackedTokens,
  );
  const shownTokens = (data ?? []).filter((t) => t.unverified);

  return (
    <Box flex={1} backgroundColor="surfaceBase" style={{ paddingTop: insets.top }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <Box flexDirection="row" alignItems="center" style={styles.header}>
        <RoundBackButton onPress={() => router.back()} />
        <Text
          flex={1}
          textAlign="center"
          fontSize={18}
          lineHeight={26}
          {...font('medium')}
          color="textPrimary"
        >
          Found tokens
        </Text>
        <Box width={40} />
      </Box>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      >
        {(hiddenTokens.length > 0 || shownTokens.length > 0) && <SpamWarning />}

        {hiddenTokens.length > 0 ? (
          <Box gap="s">
            {hiddenTokens.map((token) => (
              <HiddenTokenRow
                key={token.sacContractId}
                token={token}
                action="Show"
                onPress={() => setTokenVisible(token.sacContractId, true)}
              />
            ))}
          </Box>
        ) : (
          <Text fontSize={14} lineHeight={22} color="textPrimary">
            Nothing new found.
          </Text>
        )}

        {shownTokens.length > 0 && (
          <Box gap="s">
            <Text variant="p6" {...font('medium')} lineHeight={20} color="textPrimary" mb="s">
              Shown in My assets
            </Text>
            {shownTokens.map((token) => (
              <HiddenTokenRow
                key={token.sacContractId}
                token={token}
                action="Hide"
                onPress={() => setTokenVisible(token.sacContractId, false)}
              />
            ))}
          </Box>
        )}
      </ScrollView>
    </Box>
  );
};

const styles = StyleSheet.create({
  header: {
    height: 64,
    marginTop: 4,
    paddingHorizontal: 24,
    gap: 12,
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 12,
    gap: 24,
  },
  row: {
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
});

export default HiddenTokens;
