/**
 * O-01 · "No seed phrase. Just your passkey." (Onboarding v2, latch-mobile#95)
 *
 * Explains what is different about a Latch account before the passkey sheet
 * appears, then hands over to the passkey step.
 */
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { CREATE_WALLET_ART } from '@/src/components/onboarding/create-wallet-art';
import OnboardingIllustration from '@/src/components/onboarding/OnboardingIllustration';
import { IconPoint } from '@/src/components/onboarding/OnboardingParts';
import {
  RoundBackButton,
  SetupButton,
  SetupHeading,
} from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import { PASSKEY_STORE_NAME } from '@/src/lib/passkey-store-name';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const ART_HEIGHT = 400;

const UNLOCK_WORDS = Platform.OS === 'ios' ? 'Face ID' : 'your fingerprint';

const CreateWallet = () => {
  const router = useRouter();
  const statusBarStyle = useStatusBarStyle();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // About a fifth of the screen, so the three points stay above the fold.
  const artScale = Math.min(0.5, (height * 0.22) / ART_HEIGHT);

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />

      <ScrollView
        style={styles.fill}
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 52 }]}
      >
        <Box alignItems="center">
          <OnboardingIllustration
            illustration={CREATE_WALLET_ART}
            scale={artScale}
            height={ART_HEIGHT}
          />
        </Box>

        <Box style={styles.heading}>
          <SetupHeading title={'No seed phrase.\nJust your passkey.'} />
        </Box>

        <Box style={styles.points}>
          <IconPoint
            icon={Platform.OS === 'ios' ? 'faceId' : 'fingerprint'}
            title={`Unlocks with ${UNLOCK_WORDS}`}
          >
            Your passkey lives on this phone.
          </IconPoint>
          <IconPoint icon="noWriting" title="Nothing to write down">
            No 12 secret words to lose.
          </IconPoint>
          <IconPoint icon="cloudBackup" title={`Backed up to ${PASSKEY_STORE_NAME}`}>
            Sign back in on a new phone.
          </IconPoint>
          <IconPoint icon="private" title="Only you hold it">
            Latch never sees your passkey.
          </IconPoint>
        </Box>
      </ScrollView>

      <Box px="l" pt="m" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
        <SetupButton
          label="Continue"
          onPress={() =>
            router.push({ pathname: '/(auth)/biometric', params: { from: 'new-wallet' } })
          }
        />
      </Box>

      <RoundBackButton
        onPress={() => {
          if (router.canGoBack()) router.back();
        }}
        style={[styles.back, { top: insets.top + 12 }]}
      />
    </Box>
  );
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 8,
  },
  heading: {
    marginTop: 20,
  },
  points: {
    marginTop: 24,
    gap: 12,
  },
  back: {
    position: 'absolute',
    left: 24,
  },
});

export default CreateWallet;
