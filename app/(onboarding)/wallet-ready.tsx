/**
 * O-06 · Your account is ready (onboarding v2, latch-mobile#95)
 *
 * Shows what was just created — a smart account with one key — and offers
 * the setup checklist (O-08) or the home screen.
 */
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { Card, InfoRow, Note, TextLink } from '@/src/components/onboarding/OnboardingParts';
import { SetupButton, SetupHeading } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import { usePasskeyHome } from '@/src/lib/passkey-store-name';
import { shortenAddress } from '@/src/utils';
import { copyToClipboard } from '@/src/utils/copy-to-clipboard';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const WalletReady = () => {
  const router = useRouter();
  const statusBarStyle = useStatusBarStyle();
  const insets = useSafeAreaInsets();
  const { accountAddress } = useLocalSearchParams<{ accountAddress?: string }>();
  const passkeyHome = usePasskeyHome();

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
        <SetupHeading
          title="Your account is ready"
          subtitle="It’s a smart account on Stellar. Today it has one key: your passkey."
        />
        <Box style={styles.stack}>
          <Card padded={false}>
            <InfoRow label="Keys" value="1 · Your passkey" />
            <InfoRow label="Passkey saved in" value={passkeyHome} />
            <InfoRow label="Approvals needed" value="1 of 1" />
            <InfoRow
              label="Address"
              value={shortenAddress(accountAddress ?? null)}
              last
              action={
                accountAddress
                  ? {
                      label: 'Copy',
                      accessibilityLabel: 'Copy account address',
                      onPress: () => copyToClipboard(accountAddress),
                    }
                  : undefined
              }
            />
          </Card>
          <Note title="What you can add later">
            A backup key in case you lose access, a second approval for big moves, savings
            locks. All from Controls.
          </Note>
        </Box>
      </ScrollView>

      <Box px="l" pt="m" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
        <SetupButton
          label="Set up your account"
          onPress={() => router.replace('/(onboarding)/setup-checklist')}
        />
        <TextLink label="Go to home" onPress={() => router.replace('/(tabs)')} />
      </Box>
    </Box>
  );
};

const styles = StyleSheet.create({
  content: {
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
    gap: 24,
  },
});

export default WalletReady;
