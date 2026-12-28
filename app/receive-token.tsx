import { RoundBackButton } from '@/src/components/onboarding/SetupChrome';
import MemoTab from '@/src/components/receive-token/MemoTab';
import WalletTab from '@/src/components/receive-token/WalletTab';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { useWalletStore } from '@/src/store/wallet';
import { font } from '@/src/theme/fonts';
import { useAppTheme } from '@/src/theme/ThemeContext';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TABS = [
  { id: 'wallet', label: 'Wallet' },
  { id: 'memo', label: 'Memo' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const ReceiveToken = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark } = useAppTheme();
  const { tab: startTab } = useLocalSearchParams<{ tab?: string }>();
  const smartAccountAddress = useWalletStore((s) => s.smartAccountAddress);
  const [tab, setTab] = useState<Tab>(startTab === 'memo' ? 'memo' : 'wallet');

  return (
    <Box
      flex={1}
      backgroundColor="surfaceBase"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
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
          Receive
        </Text>
        <Box width={40} />
      </Box>

      {smartAccountAddress ? (
        <>
          <Box
            accessibilityRole="tablist"
            flexDirection="row"
            backgroundColor="tabTrack"
            style={styles.tabs}
          >
            {TABS.map(({ id, label }) => (
              <TouchableOpacity
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === id }}
                activeOpacity={0.8}
                onPress={() => setTab(id)}
                style={styles.tab}
              >
                <Box
                  flex={1}
                  alignItems="center"
                  justifyContent="center"
                  backgroundColor={tab === id ? 'tabSelected' : undefined}
                  style={styles.tabLabel}
                >
                  <Text
                    fontSize={14}
                    lineHeight={22}
                    {...font('medium')}
                    color={tab === id ? 'textPrimary' : 'textSubheading'}
                  >
                    {label}
                  </Text>
                </Box>
              </TouchableOpacity>
            ))}
          </Box>

          {tab === 'wallet' ? (
            <WalletTab address={smartAccountAddress} />
          ) : (
            <MemoTab address={smartAccountAddress} onDone={() => router.back()} />
          )}
        </>
      ) : (
        <Box flex={1} alignItems="center" justifyContent="center" paddingHorizontal="l">
          <Text fontSize={16} lineHeight={24} color="textSubheading" textAlign="center">
            Your account isn’t ready yet.
          </Text>
        </Box>
      )}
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
  tabs: {
    height: 44,
    marginHorizontal: 24,
    marginTop: 8,
    padding: 4,
    borderRadius: 22,
  },
  tab: {
    flex: 1,
  },
  tabLabel: {
    borderRadius: 18,
  },
});

export default ReceiveToken;
