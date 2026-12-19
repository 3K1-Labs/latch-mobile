/**
 * O-06 · Your account is ready (onboarding v2, latch-mobile#95)
 *
 * Shows what was just created and leads to the dashboard. Further setup
 * happens from there.
 */
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { Card, InfoRow } from '@/src/components/onboarding/OnboardingParts';
import { SetupButton, SetupHeading } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import { usePasskeyHome } from '@/src/lib/passkey-store-name';
import { getStoredPasskeyLabel } from '@/src/lib/provision-passkey';
import { shortenAddress } from '@/src/utils';
import { copyToClipboard } from '@/src/utils/copy-to-clipboard';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const WalletReady = () => {
  const router = useRouter();
  const statusBarStyle = useStatusBarStyle();
  const insets = useSafeAreaInsets();
  const { accountAddress } = useLocalSearchParams<{ accountAddress?: string }>();
  const passkeyHome = usePasskeyHome();
  // The name to look for in the password manager.
  const [passkeyName, setPasskeyName] = useState<string | null>(null);
  useEffect(() => {
    getStoredPasskeyLabel(0)
      .then((stored) => setPasskeyName(stored?.passkeyName ?? null))
      .catch(() => {});
  }, []);

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}
      >
        <Image
          source={require('@/src/assets/images/onboarding/v2/mascot-success.svg')}
          contentFit="contain"
          style={styles.mascot}
          accessibilityIgnoresInvertColors
        />
        <SetupHeading title="Your account is ready" />
        <Box style={styles.stack}>
          <Card padded={false}>
            <InfoRow label="Keys" value="1 · Your passkey" />
            {passkeyName && <InfoRow label="Passkey name" value={passkeyName} />}
            {passkeyHome && <InfoRow label="Passkey saved in" value={passkeyHome} />}
            <InfoRow label="Approvals needed" value="1 of 1" />
            <InfoRow
              label="Address"
              value={shortenAddress(accountAddress ?? null)}
              last
              copy={
                accountAddress
                  ? {
                      accessibilityLabel: 'Copy account address',
                      onPress: () => copyToClipboard(accountAddress),
                    }
                  : undefined
              }
            />
          </Card>
        </Box>
      </ScrollView>

      <Box px="l" pt="m" style={{ paddingBottom: Math.max(insets.bottom, 24) }}>
        <SetupButton label="Go to dashboard" onPress={() => router.replace('/(tabs)')} />
      </Box>
    </Box>
  );
};

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  mascot: {
    width: 140,
    height: 140,
    alignSelf: 'center',
    marginBottom: 12,
  },
  stack: {
    marginTop: 24,
  },
});

export default WalletReady;
