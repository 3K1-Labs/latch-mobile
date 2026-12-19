/**
 * O-04 · Lock the app (onboarding v2, latch-mobile#95)
 *
 * How Latch opens, chosen after the passkey. The phone's own lock by default:
 * Face ID or fingerprint, with the phone's passcode as the fallback. A Latch PIN
 * is optional: turning Face ID off makes it the only way in, and it can also
 * replace the phone's passcode as Face ID's fallback. See src/lib/app-pin.ts.
 */
import { font } from '@/src/theme/fonts';
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { IconPoint, Note, PointGlyph, TextLink } from '@/src/components/onboarding/OnboardingParts';
import {
  CompactSwitch,
  RoundBackButton,
  SetupButton,
  SetupTitle,
  StepIndicator,
} from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { useSecureScreen } from '@/src/hooks/use-secure-screen';
import { saveBiometricUnlockChoice } from '@/src/lib/biometric-unlock';
import { hashPin } from '@/src/lib/hash-pin';
import { getPhoneLock, PhoneLock } from '@/src/lib/phone-lock';
import { hasHeldSignIn, saveHeldSignIn } from '@/src/lib/pending-sign-in';
import { SECURE_KEYS, useWalletStore } from '@/src/store/wallet';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import * as LocalAuthentication from 'expo-local-authentication';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, Vibration } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const PIN_LENGTH = 4;
const PIN_KEY = 'latch_pin';

const PASSCODE = Platform.OS === 'ios' ? 'iPhone passcode' : 'screen lock';

type Biometric = { label: string; icon: 'faceId' | 'fingerprint' };

const SetPin = () => {
  // A PIN on screen must not end up in the photo library.
  useSecureScreen();

  const statusBarStyle = useStatusBarStyle();
  const theme = useTheme<Theme>();
  const { from } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { pendingWallet, clearPendingWallet } = useWalletStore();
  const inputRef = useRef<TextInput>(null);

  // null until we know. A phone with no lock can't open Latch, so it needs a PIN.
  const [phoneLock, setPhoneLock] = useState<PhoneLock | null>(null);
  const [biometric, setBiometric] = useState<Biometric | null>(null);
  const [biometricUnlockOn, setBiometricUnlockOn] = useState(true);
  // Asked for a PIN in place of the phone's passcode.
  const [wantsPin, setWantsPin] = useState(false);
  const usesPin = wantsPin || phoneLock === 'none' || (!!biometric && !biometricUnlockOn);

  useEffect(() => {
    (async () => {
      const lock = await getPhoneLock();
      if (lock === 'biometric') {
        const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
        const isFace = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
        setBiometric(
          isFace
            ? { label: 'Face ID', icon: 'faceId' }
            : { label: Platform.OS === 'ios' ? 'Touch ID' : 'fingerprint', icon: 'fingerprint' },
        );
      }
      setPhoneLock(lock);
    })().catch(() => setPhoneLock('none'));
  }, []);

  const [phase, setPhase] = useState<'set' | 'confirm'>('set');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);

  const currentPin = phase === 'set' ? pin : confirmPin;
  const isNewWallet = from === 'new-wallet';
  // Signed in with a passkey: the account is saved once the PIN is (see finish).
  const isSignIn = from === 'sign-in';
  // Recovered by email: the account is already on this phone, so the PIN can't
  // be skipped by going back.
  const isRecovery = from === 'recovery';

  const handleChange = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, PIN_LENGTH);
    setError(false);
    if (phase === 'set') {
      setPin(digits);
    } else {
      setConfirmPin(digits);
    }
  };

  const finish = async () => {
    if (isSignIn && !hasHeldSignIn()) {
      // Opened without a sign-in (a direct link): there is no account to save.
      router.replace('/(onboarding)/sign-in-passkey');
      return;
    }

    if (usesPin) {
      await SecureStore.setItemAsync(PIN_KEY, hashPin(pin));
      // Recorded only when the device can actually do biometrics, so the
      // choice stays meaningful. See src/lib/biometric-unlock.ts.
      if (biometric) await saveBiometricUnlockChoice(biometricUnlockOn);
    } else {
      // The iPhone keychain outlives a reinstall, so an old PIN could still be
      // here and lock the app behind a code nobody chose this time.
      await SecureStore.deleteItemAsync(PIN_KEY);
    }

    if (from === 'import-phrase') {
      if (pendingWallet) {
        await SecureStore.setItemAsync(SECURE_KEYS.MNEMONIC, pendingWallet.mnemonic);
        clearPendingWallet();
      }
    }

    if (isSignIn) await saveHeldSignIn();

    if (isSignIn || isRecovery) {
      // The account already exists on Stellar — skip deploy, go straight to app,
      // with no onboarding screen left to go back to.
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(tabs)');
      return;
    }

    if (isNewWallet) {
      // Onboarding v2: the passkey already exists (it was created on the
      // previous step), so the PIN is the last thing before setting up the
      // account on Stellar.
      router.replace({
        pathname: '/(onboarding)/deploy-account',
        params: { flow: 'new-wallet' },
      });
      return;
    }

    // Carry the shared marker so the rest of the chain ends at the multisig
    // build screens instead of the personal deploy.
    router.replace({
      pathname: '/(onboarding)/deploy-account',
      params: from === 'shared' ? { flow: 'shared' } : undefined,
    });
  };

  const handleContinue = async () => {
    if (saving) return;

    if (!usesPin) {
      setSaving(true);
      try {
        await finish();
      } finally {
        setSaving(false);
      }
      return;
    }

    if (currentPin.length < PIN_LENGTH) return;

    if (phase === 'set') {
      setPhase('confirm');
      return;
    }

    if (confirmPin !== pin) {
      Vibration.vibrate(400);
      setError(true);
      setConfirmPin('');
      return;
    }

    setSaving(true);
    try {
      await finish();
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    if (phase === 'confirm') {
      setPhase('set');
      setConfirmPin('');
      setError(false);
    } else if (wantsPin) {
      setWantsPin(false);
      setPin('');
    } else if (router.canGoBack()) {
      router.back();
    }
  };

  if (!phoneLock) return <Box flex={1} backgroundColor="surfaceBase" />;

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          style={styles.fill}
          bounces={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        >
          {isRecovery && phase === 'set' && !wantsPin ? (
            <Box height={40} />
          ) : (
            <RoundBackButton onPress={handleBack} />
          )}

          {isNewWallet && (
            <Box style={styles.step}>
              <StepIndicator step={2} total={2} />
            </Box>
          )}

          <Box style={isNewWallet ? styles.titleAfterStep : styles.title}>
            {phase === 'set' ? (
              <SetupTitle title="Lock the app">
                {usesPin
                  ? 'Choose a 4-digit PIN to open Latch.'
                  : 'Only you can open Latch on this phone.'}
              </SetupTitle>
            ) : (
              <SetupTitle title="Confirm your PIN">Enter the same 4 digits again.</SetupTitle>
            )}
          </Box>

          {phase === 'set' && (biometric || !usesPin) && (
            <Box style={styles.method}>
              {biometric && (
                <Box
                  flexDirection="row"
                  alignItems="center"
                  gap="m"
                  padding="m"
                  backgroundColor="inputBox"
                  borderWidth={1}
                  borderColor="inputOutline"
                  borderRadius={20}
                >
                  <PointGlyph icon={biometric.icon} color={theme.colors.textPrimary} />
                  <Box flex={1} style={styles.rowText}>
                    <Text
                      variant="p6"
                      lineHeight={22}
                      letterSpacing={0}
                      {...font('medium')}
                      color="textPrimary"
                    >
                      Unlock with {biometric.label}
                    </Text>
                    <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading">
                      {!biometricUnlockOn
                        ? 'Off. PIN only.'
                        : wantsPin
                          ? 'Backup: your PIN'
                          : `Backup: your ${PASSCODE}`}
                    </Text>
                  </Box>
                  <CompactSwitch
                    value={biometricUnlockOn}
                    onValueChange={setBiometricUnlockOn}
                    label={`Unlock with ${biometric.label}`}
                  />
                </Box>
              )}

              {phoneLock === 'screenLock' && !wantsPin && (
                <IconPoint icon="lock" title={`Unlock with your ${PASSCODE}`}>
                  The same one that opens this phone.
                </IconPoint>
              )}
            </Box>
          )}

          {usesPin && (
            <Pressable
              accessibilityLabel="PIN entry"
              onPress={() => inputRef.current?.focus()}
              style={styles.boxes}
            >
              {Array.from({ length: PIN_LENGTH }).map((_, i) => {
                const filled = i < currentPin.length;
                const active = i === currentPin.length;
                return (
                  <Box
                    key={i}
                    width={48}
                    height={48}
                    borderRadius={16}
                    borderWidth={active && !error ? 1.5 : 1}
                    alignItems="center"
                    justifyContent="center"
                    backgroundColor="inputBox"
                    borderColor={
                      error
                        ? 'danger900'
                        : filled
                          ? 'accentGreen'
                          : active
                            ? 'textPrimary'
                            : 'inputOutline'
                    }
                  >
                    {filled && <Box style={styles.mask} backgroundColor="textPrimary" />}
                  </Box>
                );
              })}
              <TextInput
                ref={inputRef}
                key={phase}
                // Let people read the page first: the keypad opens when they tap the
                // boxes, then stays up for the confirm step.
                autoFocus={phase === 'confirm'}
                value={currentPin}
                onChangeText={handleChange}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={PIN_LENGTH}
                autoCorrect={false}
                autoComplete="off"
                textContentType="none"
                contextMenuHidden
                caretHidden
                style={styles.hiddenInput}
              />
            </Pressable>
          )}

          {error && (
            <Text variant="p7" color="danger900" mt="sm">
              PINs don&apos;t match. Try again.
            </Text>
          )}

          <Box style={styles.stack}>
            {phase === 'set' && (
              <Note icon="key" title="This only opens the app">
                Your passkey approves every payment.
              </Note>
            )}
          </Box>
        </ScrollView>

        <Box px="l" pt="s" style={{ paddingBottom: Math.max(insets.bottom, 24) }}>
          <SetupButton label="Continue" busy={saving} onPress={handleContinue} />
          {!usesPin && (
            <TextLink
              label={biometric ? 'Use a PIN as the backup' : 'Use a PIN instead'}
              disabled={saving}
              onPress={() => setWantsPin(true)}
            />
          )}
        </Box>
      </KeyboardAvoidingView>
    </Box>
  );
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  step: {
    marginTop: 56,
  },
  title: {
    marginTop: 56,
  },
  titleAfterStep: {
    marginTop: 32,
  },
  method: {
    marginTop: 32,
  },
  boxes: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 32,
    alignSelf: 'flex-start',
  },
  stack: {
    marginTop: 32,
    gap: 24,
  },
  rowText: {
    gap: 2,
  },
  mask: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
  },
});

export default SetPin;
