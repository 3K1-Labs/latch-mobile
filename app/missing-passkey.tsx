import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SetupButton, SetupHeading } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { type SwitchResult, switchPasskeyFor } from '@/src/lib/switch-passkey';
import { useMissingPasskeyStore } from '@/src/store/missing-passkey';
import { useWalletStore } from '@/src/store/wallet';
import { Theme } from '@/src/theme/theme';

const PROBLEMS: Partial<Record<SwitchResult, string>> = {
  'not-approved': 'That passkey isn’t approved for this account. Try another one.',
  failed: 'We couldn’t check that passkey. Check your internet and try again.',
};

const DELETED_HINT =
  Platform.OS === 'ios'
    ? 'Deleted it by mistake? Look in Recently Deleted in the Passwords app.'
    : 'Deleted it by mistake? Check your password manager.';

/** Opened by handlePasskeyStop, over the screen that needed the approval. */
const MissingPasskey = () => {
  const theme = useTheme<Theme>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // Held for as long as the sheet is open, so its text can't change while closing.
  const [request] = useState(() => useMissingPasskeyStore.getState().request);
  const accountName = useWalletStore(
    (s) => s.accounts.find((a) => a.smartAccountAddress === request?.smartAccountAddress)?.name,
  );
  const [slide] = useState(() => new Animated.Value(1));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SwitchResult | null>(null);

  useEffect(() => {
    useMissingPasskeyStore.setState({ request: null });
    if (!request) {
      if (router.canGoBack()) router.back();
      else router.replace('/');
      return;
    }
    Animated.timing(slide, { toValue: 0, duration: 280, useNativeDriver: true }).start();
  }, [request, router, slide]);

  if (!request) return null;

  const close = () => {
    if (busy) return;
    Animated.timing(slide, { toValue: 1, duration: 200, useNativeDriver: true }).start(() =>
      router.back(),
    );
  };

  const chooseAnother = async () => {
    setBusy(true);
    setResult(null);
    setResult(await switchPasskeyFor(request.smartAccountAddress));
    setBusy(false);
  };

  const switched = result === 'switched';
  const problem = result ? PROBLEMS[result] : undefined;
  const name = accountName ?? 'this account';

  const title = switched ? 'Passkey changed' : 'Passkey not on this phone';
  const subtitle = switched
    ? `This phone now uses it for ${name}. Nothing was approved yet, so please try again.`
    : request.shared
      ? `Nothing was approved. This shared wallet needs the passkey that ${name} joined with.`
      : `Nothing was approved. Use another passkey that’s approved for ${name}.`;

  return (
    <Box flex={1} justifyContent="flex-end">
      <Pressable
        accessibilityLabel="Close"
        onPress={close}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.backdrop }]}
      />
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.surfaceBase,
            paddingBottom: insets.bottom + 16,
            transform: [
              { translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 600] }) },
            ],
          },
        ]}
      >
        <Box alignItems="center" style={styles.grabber}>
          <Box width={126} height={8} borderRadius={69} backgroundColor="inputOutline" />
        </Box>

        <Image
          source={require('@/src/assets/images/profile/smart-key.svg')}
          contentFit="contain"
          tintColor={theme.colors.iconPrimary}
          style={styles.icon}
        />
        <SetupHeading title={title} subtitle={subtitle} />
        {!switched && (
          <Text
            fontSize={14}
            lineHeight={22}
            textAlign="center"
            color={problem ? 'danger900' : 'textSubheading'}
            accessibilityLiveRegion="polite"
            style={styles.note}
          >
            {problem ?? DELETED_HINT}
          </Text>
        )}

        <Box style={styles.actions}>
          {switched || request.shared ? (
            <SetupButton label={switched ? 'Done' : 'Close'} onPress={close} />
          ) : (
            <>
              <SetupButton
                label={busy ? 'Checking your passkey…' : 'Use another passkey'}
                busy={busy}
                onPress={chooseAnother}
              />
              <TouchableOpacity
                accessibilityRole="button"
                disabled={busy}
                onPress={close}
                style={styles.secondary}
              >
                <Text fontSize={16} lineHeight={24} color="textPrimary">
                  Not now
                </Text>
              </TouchableOpacity>
            </>
          )}
        </Box>
      </Animated.View>
    </Box>
  );
};

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    paddingHorizontal: 24,
  },
  grabber: { paddingTop: 10, marginBottom: 32 },
  icon: { width: 40, height: 40, alignSelf: 'center', marginBottom: 20 },
  note: { marginTop: 12 },
  actions: { marginTop: 32 },
  secondary: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
});

export default MissingPasskey;
