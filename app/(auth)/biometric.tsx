import { font } from '@/src/theme/fonts';
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import {
  Card,
  IconPoint,
  Note,
} from '@/src/components/onboarding/OnboardingParts';
import {
  RoundBackButton,
  SetupButton,
  SetupHeading,
  SetupTitle,
  StepIndicator,
} from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { confirmWithPhoneLock, hasAppPin } from '@/src/lib/app-pin';
import { isBiometricUnlockTurnedOff } from '@/src/lib/biometric-unlock';
import { hashPin } from '@/src/lib/hash-pin';
import { PASSKEY_STORE_NAME } from '@/src/lib/passkey-store-name';
import { getPhoneLock, PhoneLock } from '@/src/lib/phone-lock';
import {
  PasskeyProvisionError,
  provisionPasskeyAtIndex,
} from '@/src/lib/provision-passkey';
import { useAppLockStore } from '@/src/store/app-lock';
import { SECURE_KEYS } from '@/src/store/wallet';
import { Theme } from '@/src/theme/theme';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Image as ExpoImage } from 'expo-image';
import * as LocalAuthentication from 'expo-local-authentication';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Dimensions,
  Image,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Vibration,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Provision the primary passkey credential (account list index 0) — the real
 * OS ceremony (Google Password Manager / iCloud Keychain), always. Throws
 * PasskeyProvisionError on any failure; it never falls back on its own — see
 * provisionAndContinue for what the screen does with that. See provision-passkey.ts.
 */
async function provisionPrimaryPasskey(requireBiometric: boolean): Promise<void> {
  await provisionPasskeyAtIndex(0, { requireBiometric });
}

const MAX_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

export { BIOMETRIC_ENABLED_KEY } from '@/src/lib/biometric-unlock';
const PIN_KEY = 'latch_pin';
const PIN_LENGTH = 4;

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['', '0', 'del'],
];

const { width } = Dimensions.get('window');

/** O-02 "Also works on": where the synced passkey follows the user. */
const OTHER_DEVICES = Platform.OS === 'ios' ? 'your other Apple devices' : 'your other Android devices';
const OTHER_DEVICES_HINT =
  Platform.OS === 'ios' ? 'Sign in on your iPad or Mac too.' : 'Sign in on your other phones and tablets too.';

/** O-02 on phones with no Face ID or fingerprint: the screen lock confirms. */
const SCREEN_LOCK_COPY =
  Platform.OS === 'ios'
    ? {
        subtitle: 'Your iPhone will ask to save it for Latch. Confirm with your passcode.',
        title: 'Uses your iPhone passcode',
        hint: 'The code that unlocks this phone. Keep it private, like a bank PIN.',
        devicesTitle: 'Works on your Apple devices',
        devicesHint: 'Sign in on your iPad or Mac.',
      }
    : {
        subtitle: 'Your phone will ask to save it for Latch. Confirm with your screen lock.',
        title: 'Uses your screen lock',
        hint: 'The PIN, pattern or password that unlocks this phone. Keep it private.',
        devicesTitle: 'Works on your Android devices',
        devicesHint: 'Sign in on a new phone or tablet.',
      };

/**
 * Android can open its Security page directly. iPhone only lets an app open its
 * own settings page, so the copy on screen says where to go from there.
 */
async function openScreenLockSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      await Linking.sendIntent('android.settings.SECURITY_SETTINGS');
      return;
    } catch {
      // Some phones don't offer that page. Fall through to the app's settings.
    }
  }
  await Linking.openSettings();
}

/** O-03 "Try this first": how to turn the passkey store back on. */
const PASSKEY_FIX_STEPS =
  Platform.OS === 'ios'
    ? 'Open Settings, tap your name, then iCloud, and turn on Passwords (iCloud Keychain). Then come back and try again.'
    : 'Open Settings and check this phone has a screen lock and a Google account. Then come back and try again.';

const Biometrics = () => {
  const router = useRouter();
  const theme = useTheme<Theme>();
  const statusBarStyle = useStatusBarStyle();
  const insets = useSafeAreaInsets();

  const { mode, from } = useLocalSearchParams<{ mode?: string; from?: string }>();
  const isUnlockMode = mode === 'unlock';

  // setup mode state
  const [isProcessing, setIsProcessing] = useState(false);
  // How this phone confirms a passkey, which decides the O-02 version to show.
  // null until we know, so the wrong one never flashes.
  const [phoneLock, setPhoneLock] = useState<PhoneLock | null>(null);

  // unlock mode state
  // null until we know. With no Latch PIN the phone's own lock opens the app.
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [showPin, setShowPin] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);
  const lockoutTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Forgot-PIN reset: 'idle' is the normal unlock keypad; 'set'/'confirm' are
  // the same two-step "type it twice" flow set-pin.tsx uses during onboarding,
  // reimplemented locally rather than navigated to — set-pin.tsx's `from`
  // branches (import-phrase / recovery / default) all lead into (re-)deploying
  // an account, which is wrong for a device that already has one and just
  // needs a new local PIN. Reaching 'set' at all requires having already
  // passed a LocalAuthentication.authenticateAsync check — see handleForgotPin.
  const [pinResetPhase, setPinResetPhase] = useState<'idle' | 'set' | 'confirm'>('idle');
  const [newPin, setNewPin] = useState('');
  const [newPinConfirm, setNewPinConfirm] = useState('');
  const [newPinError, setNewPinError] = useState(false);

  const [biometricLabel, setBiometricLabel] = useState('Biometrics');
  const [biometricIcon, setBiometricIcon] = useState<'scan' | 'finger-print'>('scan');
  const [biometricEnabledForUnlock, setBiometricEnabledForUnlock] = useState(false);

  // O-03: why the passkey ceremony failed, for any reason other than the user
  // dismissing the sheet. There is no phone-only key to fall back to: a wallet
  // key must be one the phone's passkey store protects and syncs.
  const [setupFailure, setSetupFailure] = useState<string | null>(null);

  const keySize = (width - theme.spacing.m * 2 - theme.spacing.m * 2) / 3;

  // ─── Setup helpers ────────────────────────────────────────────────────────

  /**
   * Move on to PIN setup. Onboarding v2 asks for the PIN after the passkey
   * (latch-mobile#95), and the "Unlock with Face ID" choice now lives on the
   * PIN screen, which records BIOMETRIC_ENABLED_KEY — see set-pin.tsx.
   */
  const finishPasskeySetup = useCallback(async () => {
    // set-pin will forward through the rest of onboarding once confirmed.
    router.replace(
      from ? { pathname: '/(onboarding)/set-pin', params: { from } } : '/(onboarding)/set-pin',
    );
  }, [from, router]);

  /**
   * Provision the primary passkey and move on to PIN setup.
   *
   * The passkey ceremony inside provisionPrimaryPasskey runs the OS sheet,
   * which does its own user verification (userVerification: 'required'). That
   * single system prompt is the whole gate — there is deliberately no separate
   * LocalAuthentication step, and no app-level "allow biometrics" dialog,
   * ahead of it.
   *
   * A dismissed sheet is never shown as a failure — see
   * PasskeyProvisionError.kind === 'cancelled' below — "Create passkey" just
   * sits there ready to tap again. Any other failure shows O-03 "Passkey not
   * saved" with what to fix and "Try again".
   */
  const provisionAndContinue = useCallback(async () => {
    // Block setup on devices with no lock screen at all. Without a device passcode
    // the private key cannot be stored with WHEN_PASSCODE_SET_THIS_DEVICE_ONLY on
    // iOS, and there is no hardware-backed auth boundary on either platform.
    const lock = await getPhoneLock();
    setPhoneLock(lock);
    if (lock === 'none') return;

    setIsProcessing(true);
    try {
      const existingCredId = await SecureStore.getItemAsync(SECURE_KEYS.CREDENTIAL_ID);
      if (!existingCredId) {
        await provisionPrimaryPasskey(true);
      }
      await finishPasskeySetup();
    } catch (err) {
      if (err instanceof PasskeyProvisionError && err.kind === 'cancelled') {
        // The user backed out of the OS sheet. Nothing went wrong — nothing
        // to say. Continue is still right there to tap again.
        return;
      }

      // Bound, not discarded. A swallowed error here produced a bare "try
      // again" with no trace anywhere: metro strips console.* from release
      // builds and EXPO_PUBLIC_SENTRY_DSN is unset, so Sentry.init is a no-op.
      // The message is the diagnosis.
      setSetupFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setIsProcessing(false);
    }
  }, [finishPasskeySetup]);

  const retryPasskey = useCallback(() => {
    setSetupFailure(null);
    provisionAndContinue();
  }, [provisionAndContinue]);

  // Detect biometric type — runs on mount for setup mode; for unlock mode the
  // sequential init effect below handles detection before triggering auth.
  useEffect(() => {
    if (isUnlockMode) return; // handled inside init
    const detectType = async () => {
      const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
      if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
        setBiometricLabel('Face ID');
        setBiometricIcon('scan');
      } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
        setBiometricLabel(Platform.OS === 'ios' ? 'Touch ID' : 'Fingerprint');
        setBiometricIcon('finger-print');
      }

      setPhoneLock(await getPhoneLock());
    };
    detectType();
  }, [isUnlockMode]);

  // Someone may come back from Settings having just added a screen lock or
  // turned Face ID on.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') getPhoneLock().then(setPhoneLock).catch(() => {});
    });
    return () => subscription.remove();
  }, []);

  // ─── Lockout countdown ────────────────────────────────────────────────────

  useEffect(() => {
    if (!lockedUntil) return;
    const tick = () => {
      const left = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (left <= 0) {
        setLockedUntil(null);
        setLockoutSecondsLeft(0);
        setAttempts(0);
        if (lockoutTimer.current) clearInterval(lockoutTimer.current);
      } else {
        setLockoutSecondsLeft(left);
      }
    };
    tick();
    lockoutTimer.current = setInterval(tick, 1000);
    return () => {
      if (lockoutTimer.current) clearInterval(lockoutTimer.current);
    };
  }, [lockedUntil]);

  // ─── Unlock helpers ───────────────────────────────────────────────────────

  const unlockSuccess = useCallback(async () => {
    // Cold-open routing: if the active smart account has any pending
    // cosign requests waiting on this device, surface them immediately
    // instead of landing on the home tab. The banner on (tabs)/index.tsx
    // covers the warm-foreground case.
    // try {
    //   const smart = await SecureStore.getItemAsync(SECURE_KEYS.SMART_ACCOUNT);
    //   if (smart) {
    //     const pending = await fetchPendingPacketsOnce(smart);
    //     if (pending.length > 0) {
    //       router.replace('/pending-approval');
    //       return;
    //     }
    //   }
    // } catch {
    //   // Network blip — fall through to the normal landing.
    // }
    const { resume, unlock } = useAppLockStore.getState();
    unlock();
    router.replace('/(tabs)');
    if (resume) router.push(`/${resume}`);
  }, [router]);

  const unlockWithPhone = useCallback(async () => {
    // Checked each time: the phone's lock may have been added or removed since.
    const lock = await getPhoneLock();
    setPhoneLock(lock);
    if (lock === 'none') return;
    if (await confirmWithPhoneLock('Unlock Latch')) unlockSuccess();
  }, [unlockSuccess]);

  const triggerBiometrics = useCallback(async () => {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock Latch',
      disableDeviceFallback: true,
      cancelLabel: 'Use PIN',
    });
    if (result.success) {
      unlockSuccess();
    } else {
      setShowPin(true);
    }
  }, [unlockSuccess]);

  // Sequential init for unlock mode: detect biometric type first, then decide flow.
  // This prevents the race where triggerBiometrics fires before labels are set.
  useEffect(() => {
    if (!isUnlockMode) return;

    const init = async () => {
      // 1. Detect biometric type so labels/icons are correct before any prompt.
      const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
      if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
        setBiometricLabel('Face ID');
        setBiometricIcon('scan');
      } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
        setBiometricLabel(Platform.OS === 'ios' ? 'Touch ID' : 'fingerprint');
        setBiometricIcon('finger-print');
      }

      const pinSet = await hasAppPin();
      setHasPin(pinSet);
      if (!pinSet) {
        await unlockWithPhone();
        return;
      }

      // 2. Use biometrics if the device has them enrolled and the user didn't
      // turn "Unlock with Face ID" off on the PIN step; PIN is always the fallback.
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      const biometricAvailable =
        hasHardware && isEnrolled && !(await isBiometricUnlockTurnedOff());
      setBiometricEnabledForUnlock(biometricAvailable);

      if (biometricAvailable) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Unlock Latch',
          disableDeviceFallback: true,
          cancelLabel: 'Use PIN',
        });
        if (result.success) {
          unlockSuccess();
        } else {
          setShowPin(true);
        }
      } else {
        setShowPin(true);
      }
    };

    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUnlockMode]);

  const handlePinKey = useCallback(
    async (key: string) => {
      // Reject all input while locked out
      if (lockedUntil && Date.now() < lockedUntil) return;

      if (key === 'del') {
        setPin((p) => p.slice(0, -1));
        setPinError(false);
        return;
      }
      if (pin.length >= PIN_LENGTH) return;

      const next = pin + key;
      setPin(next);

      if (next.length === PIN_LENGTH) {
        const stored = await SecureStore.getItemAsync(PIN_KEY);
        if (hashPin(next) === stored) {
          setAttempts(0);
          unlockSuccess();
        } else {
          Vibration.vibrate(400);
          setPinError(true);
          const newAttempts = attempts + 1;
          setAttempts(newAttempts);
          if (newAttempts >= MAX_ATTEMPTS) {
            setLockedUntil(Date.now() + LOCKOUT_SECONDS * 1000);
          }
          setTimeout(() => {
            setPin('');
            setPinError(false);
          }, 500);
        }
      }
    },
    [pin, attempts, lockedUntil, unlockSuccess],
  );

  // Back out of PIN entry to the biometric prompt — only offered when
  // biometrics are actually available as the alternative; a device with no
  // biometric unlock has nothing to cancel back to, since PIN is the only
  // way in. Clears whatever was typed so the keypad's next open is fresh, but
  // never touches lockedUntil — cancelling isn't a way to dodge a lockout
  // started on a previous attempt, it just switches which method you're
  // using while it counts down. Also aborts an in-progress PIN reset, so a
  // half-typed new PIN never lingers into the next visit.
  const handleCancelPin = useCallback(() => {
    setPin('');
    setPinError(false);
    setPinResetPhase('idle');
    setNewPin('');
    setNewPinConfirm('');
    setNewPinError(false);
    setShowPin(false);
  }, []);

  /**
   * Forgot PIN. The PIN is a local app-lock, not the wallet's actual signing
   * credential — device biometrics already unlock the app on their own (see
   * triggerBiometrics), so a fresh biometric check here is exactly as strong
   * a proof of "this is the device owner" and is enough to let them set a new
   * one.
   *
   * Offered only while biometric unlock is available and the user hasn't turned
   * it off: someone who opted out did so on purpose (a shared phone, another
   * person enrolled), and a reset must not quietly bring that factor back.
   * Phones with no biometrics have no reset yet; that path is undecided.
   */
  const handleForgotPin = useCallback(async () => {
    // Checked again here: enrolment or the choice may have changed since the
    // screen opened.
    const available =
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync()) &&
      !(await isBiometricUnlockTurnedOff());
    if (!available) {
      setBiometricEnabledForUnlock(false);
      return;
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: "Verify it's you to reset your PIN",
      // The phone's passcode doesn't unlock Latch, so it can't reset the PIN.
      disableDeviceFallback: true,
      cancelLabel: 'Cancel',
    });
    if (!result.success) return;

    setPin('');
    setPinError(false);
    setNewPin('');
    setNewPinConfirm('');
    setNewPinError(false);
    setPinResetPhase('set');
  }, []);

  /**
   * Keypad handler for the reset flow's two steps (set, then confirm) — the
   * same "type it twice" shape as set-pin.tsx, reimplemented locally rather
   * than shared: set-pin.tsx's PIN_LENGTH/handleKey are private to that
   * module and its confirm step always continues into onboarding
   * (collect-email → deploy), which is wrong here.
   */
  const handleResetPinKey = useCallback(
    async (key: string) => {
      const current = pinResetPhase === 'set' ? newPin : newPinConfirm;
      const setCurrent = pinResetPhase === 'set' ? setNewPin : setNewPinConfirm;

      if (key === 'del') {
        setCurrent((p) => p.slice(0, -1));
        setNewPinError(false);
        return;
      }
      if (current.length >= PIN_LENGTH) return;

      const next = current + key;
      setCurrent(next);
      if (next.length !== PIN_LENGTH) return;

      if (pinResetPhase === 'set') {
        setTimeout(() => setPinResetPhase('confirm'), 150);
        return;
      }

      // Confirm step.
      if (next === newPin) {
        await SecureStore.setItemAsync(PIN_KEY, hashPin(newPin));
        setAttempts(0);
        setLockedUntil(null);
        setPinResetPhase('idle');
        unlockSuccess();
      } else {
        Vibration.vibrate(400);
        setNewPinError(true);
        setTimeout(() => {
          setNewPinConfirm('');
          setNewPinError(false);
        }, 500);
      }
    },
    [pinResetPhase, newPin, newPinConfirm, unlockSuccess],
  );

  // ─── Unlock UI ────────────────────────────────────────────────────────────

  if (isUnlockMode && !hasPin) {
    if (hasPin === null || !phoneLock) return <Box flex={1} backgroundColor="surfaceBase" />;
    const noLock = phoneLock === 'none';
    const byBiometric = phoneLock === 'biometric';
    const method = byBiometric
      ? biometricLabel
      : Platform.OS === 'ios'
        ? 'iPhone passcode'
        : 'screen lock';
    // "with Face ID", but "with your fingerprint".
    const withMethod = method.endsWith(' ID') ? method : `your ${method}`;
    return (
      <Box
        flex={1}
        backgroundColor="surfaceBase"
        style={{ paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 24) }}
      >
        <StatusBar style={statusBarStyle} />
        <Box alignItems="center">
          <Image
            source={require('@/src/assets/images/logoLoading.png')}
            style={styles.logo}
            resizeMode="contain"
          />
        </Box>
        <Box flex={1} justifyContent="center" alignItems="center" px="l">
          <Box
            alignItems="center"
            justifyContent="center"
            backgroundColor="inputBox"
            borderColor="inputOutline"
            borderWidth={1}
            style={styles.biometricCard}
          >
            {byBiometric && biometricIcon === 'scan' ? (
              <Image
                source={require('@/src/assets/images/face_id.png')}
                style={styles.unlockGlyph}
                resizeMode="contain"
              />
            ) : (
              <Ionicons
                name={byBiometric ? 'finger-print' : 'lock-closed'}
                size={byBiometric ? 64 : 48}
                color="#FFC508"
              />
            )}
          </Box>
          <Text
            fontSize={20}
            lineHeight={28}
            {...font('medium')}
            color="textPrimary"
            textAlign="center"
            style={styles.unlockTitle}
          >
            {noLock ? 'Set a screen lock first' : 'Welcome back'}
          </Text>
          <Text fontSize={16} lineHeight={24} color="textSubheading" textAlign="center" mt="xs">
            {noLock
              ? 'Latch opens with this phone’s lock, and it’s turned off. Turn it on in Settings, then come back.'
              : `Unlock Latch with ${withMethod}.`}
          </Text>
        </Box>
        <Box px="l">
          {noLock ? (
            <SetupButton label="Open Settings" onPress={openScreenLockSettings} />
          ) : (
            <SetupButton label={`Use ${method}`} onPress={unlockWithPhone} />
          )}
        </Box>
      </Box>
    );
  }

  if (isUnlockMode) {
    const resetting = pinResetPhase !== 'idle';
    const activeLen = !resetting
      ? pin.length
      : (pinResetPhase === 'set' ? newPin : newPinConfirm).length;
    const activeError = !resetting ? pinError : newPinError;

    const renderBiometricGlyph = (size: number) =>
      biometricIcon === 'finger-print' ? (
        <Ionicons name="finger-print" size={size} color="#FFC508" />
      ) : (
        <Image
          source={require('@/src/assets/images/face_id.png')}
          style={{ width: size, height: size, tintColor: '#FFC508' }}
          resizeMode="contain"
        />
      );

    return (
      <Box
        flex={1}
        backgroundColor="surfaceBase"
        style={{ paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 24) }}
      >
        <StatusBar style={statusBarStyle} />

        <Box flexDirection="row" alignItems="center" justifyContent="space-between" px="l">
          {showPin && biometricEnabledForUnlock ? (
            <RoundBackButton onPress={handleCancelPin} />
          ) : (
            <Box width={40} height={40} />
          )}
          <Image
            source={require('@/src/assets/images/logoLoading.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <Box width={40} />
        </Box>

        {showPin ? (
          <>
            <Box alignItems="center" px="l" style={styles.pinTitle}>
              <Text fontSize={20} lineHeight={28} {...font('medium')} color="textPrimary" textAlign="center">
                {pinResetPhase === 'set'
                  ? 'Set a new PIN'
                  : pinResetPhase === 'confirm'
                    ? 'Confirm new PIN'
                    : 'Welcome back'}
              </Text>
              <Text
                fontSize={16}
                lineHeight={24}
                color={(resetting ? newPinError : !!lockedUntil) ? 'danger900' : 'textSubheading'}
                textAlign="center"
                mt="s"
              >
                {resetting
                  ? newPinError
                    ? "PINs don't match. Try again."
                    : pinResetPhase === 'set'
                      ? 'Choose a new 4-digit PIN'
                      : 'Enter it once more to confirm'
                  : lockedUntil
                    ? `Too many attempts. Try again in ${lockoutSecondsLeft}s`
                    : 'Enter your PIN to unlock'}
              </Text>
            </Box>

            <Box flexDirection="row" justifyContent="center" style={styles.pinBoxes}>
              {Array.from({ length: PIN_LENGTH }).map((_, i) => (
                <Box
                  key={i}
                  width={48}
                  height={48}
                  borderRadius={16}
                  borderWidth={1}
                  alignItems="center"
                  justifyContent="center"
                  backgroundColor="inputBox"
                  borderColor={activeError ? 'danger900' : 'inputOutline'}
                >
                  {i < activeLen && (
                    <Box
                      style={styles.pinMask}
                      backgroundColor={activeError ? 'danger900' : 'textPrimary'}
                    />
                  )}
                </Box>
              ))}
            </Box>

            <Box flex={1} justifyContent="flex-end" px="m" gap="sm">
              {!resetting && biometricEnabledForUnlock && (
                <TouchableOpacity
                  accessibilityRole="button"
                  activeOpacity={0.6}
                  onPress={handleForgotPin}
                  hitSlop={12}
                  style={styles.forgotPin}
                >
                  <Text fontSize={14} lineHeight={22} {...font('medium')} color="textSubheading">
                    Forgot PIN?
                  </Text>
                </TouchableOpacity>
              )}
              {KEYPAD_ROWS.map((row, rIdx) => (
                <Box key={rIdx} flexDirection="row" justifyContent="space-between">
                  {row.map((key, kIdx) => {
                    if (key === '') {
                      // Biometric shortcut — only on the normal unlock keypad. Reset
                      // entry got here BY biometric auth already succeeding, so
                      // there's nothing to shortcut to.
                      return !resetting && biometricEnabledForUnlock ? (
                        <TouchableOpacity
                          key={kIdx}
                          accessibilityRole="button"
                          accessibilityLabel={`Unlock with ${biometricLabel}`}
                          activeOpacity={0.6}
                          onPress={triggerBiometrics}
                          style={[styles.key, { borderColor: theme.colors.inputOutline, backgroundColor: theme.colors.inputBox }, { width: keySize }]}
                        >
                          {renderBiometricGlyph(26)}
                        </TouchableOpacity>
                      ) : (
                        <Box key={kIdx} style={{ width: keySize, height: 64 }} />
                      );
                    }

                    return (
                      <TouchableOpacity
                        key={kIdx}
                        accessibilityRole="button"
                        accessibilityLabel={key === 'del' ? 'Delete' : key}
                        activeOpacity={0.6}
                        onPress={() => (!resetting ? handlePinKey(key) : handleResetPinKey(key))}
                        style={[styles.key, { borderColor: theme.colors.inputOutline, backgroundColor: theme.colors.inputBox }, { width: keySize }]}
                      >
                        {key === 'del' ? (
                          <Ionicons name="backspace-outline" size={26} color={theme.colors.textPrimary} />
                        ) : (
                          <Text fontSize={24} lineHeight={30} {...font('medium')} color="textPrimary">
                            {key}
                          </Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </Box>
              ))}
            </Box>
          </>
        ) : (
          <>
            <Box flex={1} justifyContent="center" alignItems="center" px="l">
              <Box
                alignItems="center"
                justifyContent="center"
                backgroundColor="inputBox"
                borderColor="inputOutline"
                borderWidth={1}
                style={styles.biometricCard}
              >
                {renderBiometricGlyph(64)}
              </Box>
              <Text
                fontSize={20}
                lineHeight={28}
                {...font('medium')}
                color="textPrimary"
                textAlign="center"
                style={styles.unlockTitle}
              >
                Unlock with {biometricLabel}
              </Text>
              <Text fontSize={16} lineHeight={24} color="textSubheading" textAlign="center" mt="xs">
                Your wallet is locked. Verify it&apos;s you to continue.
              </Text>
            </Box>

            <Box px="l" gap="sm">
              <SetupButton label={`Use ${biometricLabel}`} onPress={triggerBiometrics} />
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={0.8}
                onPress={() => setShowPin(true)}
                style={[styles.secondaryButton, { backgroundColor: theme.colors.inputBox, borderColor: theme.colors.inputOutline }]}
              >
                <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
                  Use PIN instead
                </Text>
              </TouchableOpacity>
            </Box>
          </>
        )}
      </Box>
    );
  }

  // ─── Setup UI ─────────────────────────────────────────────────────────────

  if (!phoneLock) {
    return <Box flex={1} backgroundColor="surfaceBase" />;
  }

  const isNewWallet = from === 'new-wallet';

  // O-03 · Passkey not saved
  if (setupFailure) {
    return (
      <Box flex={1} backgroundColor="surfaceBase">
        <StatusBar style={statusBarStyle} />
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.setupContent, { paddingTop: insets.top + 12 }]}
        >
          <RoundBackButton onPress={() => setSetupFailure(null)} disabled={isProcessing} />
          <ExpoImage
            source={require('@/src/assets/images/onboarding/v2/mascot-error.svg')}
            contentFit="contain"
            style={styles.mascot}
            accessibilityIgnoresInvertColors
          />
          <SetupHeading
            title="Passkey not saved"
            subtitle={`Your phone couldn’t save the passkey. Most often ${PASSKEY_STORE_NAME} is turned off.`}
          />
          <Box style={styles.setupStack}>
            <Card>
              <Text variant="p6" lineHeight={22} letterSpacing={0} {...font('medium')} color="textPrimary">
                Try this first
              </Text>
              <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading" mt="xs">
                {PASSKEY_FIX_STEPS}
              </Text>
            </Card>
            <Text variant="p8" letterSpacing={0} color="textSubheading" selectable>
              Details: {setupFailure}
            </Text>
          </Box>
        </ScrollView>
        <Box px="l" pt="m" style={{ paddingBottom: Math.max(insets.bottom, 24) }}>
          <SetupButton label="Try again" busy={isProcessing} onPress={retryPasskey} />
        </Box>
      </Box>
    );
  }

  // O-02 · Create your passkey, or what to do first on a phone with no lock
  const needsScreenLock = phoneLock === 'none';
  const usesScreenLock = phoneLock === 'screenLock';
  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.setupContent, { paddingTop: insets.top + 12 }]}
      >
        <RoundBackButton
          onPress={() => {
            if (router.canGoBack()) router.back();
          }}
          disabled={isProcessing}
        />
        {isNewWallet && (
          <Box style={styles.setupStep}>
            <StepIndicator step={1} total={2} />
          </Box>
        )}
        <Box style={isNewWallet ? styles.setupTitleAfterStep : styles.setupTitle}>
          {needsScreenLock ? (
            <SetupTitle title="Set a screen lock first">
              It keeps your passkey safe on this phone.
            </SetupTitle>
          ) : (
            <SetupTitle title="Create your passkey">
              {usesScreenLock
                ? SCREEN_LOCK_COPY.subtitle
                : `Your phone will ask to save it for Latch. Confirm with ${biometricLabel}.`}
            </SetupTitle>
          )}
        </Box>
        {needsScreenLock ? (
          <Box style={styles.setupStack}>
            {Platform.OS === 'ios' ? (
              <IconPoint icon="lock" title="Add a passcode">
                {`In your iPhone’s Settings, open ${biometricLabel === 'Touch ID' ? 'Touch ID' : 'Face ID'} & Passcode. Then come back here.`}
              </IconPoint>
            ) : (
              <IconPoint icon="lock" title="Add a PIN, pattern or password">
                Find it under Security in your phone’s Settings. Then come back here.
              </IconPoint>
            )}
            <Note icon="key" title="It protects your passkey">
              No one can use it without unlocking this phone first.
            </Note>
          </Box>
        ) : (
          <Box style={styles.setupStack}>
            {usesScreenLock && (
              <IconPoint icon="lock" title={SCREEN_LOCK_COPY.title}>
                {SCREEN_LOCK_COPY.hint}
              </IconPoint>
            )}
            <IconPoint
              icon="devices"
              title={usesScreenLock ? SCREEN_LOCK_COPY.devicesTitle : `Works on ${OTHER_DEVICES}`}
            >
              {usesScreenLock ? SCREEN_LOCK_COPY.devicesHint : OTHER_DEVICES_HINT}
            </IconPoint>
            {isNewWallet && (
              <Note icon="key" title="It’s also your account’s first key">
                It approves every payment. You can add a backup key later.
              </Note>
            )}
          </Box>
        )}
      </ScrollView>
      <Box px="l" pt="m" style={{ paddingBottom: Math.max(insets.bottom, 24) }}>
        {needsScreenLock ? (
          <SetupButton label="Open Settings" onPress={openScreenLockSettings} />
        ) : (
          <SetupButton label="Create passkey" busy={isProcessing} onPress={provisionAndContinue} />
        )}
      </Box>
    </Box>
  );
};

const styles = StyleSheet.create({
  setupContent: {
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  setupStep: {
    marginTop: 56,
  },
  setupTitle: {
    marginTop: 56,
  },
  setupTitleAfterStep: {
    marginTop: 32,
  },
  setupStack: {
    marginTop: 24,
    gap: 24,
  },
  mascot: {
    width: 150,
    height: 150,
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 16,
  },
  logo: {
    width: 35,
    height: 35,
  },
  pinTitle: {
    marginTop: 40,
  },
  pinBoxes: {
    gap: 14,
    marginTop: 32,
  },
  pinMask: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  key: {
    height: 64,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  biometricCard: {
    width: 115,
    height: 115,
    borderRadius: 24,
  },
  unlockGlyph: {
    width: 64,
    height: 64,
    tintColor: '#FFC508',
  },
  unlockTitle: {
    marginTop: 32,
  },
  forgotPin: {
    alignSelf: 'center',
    paddingVertical: 4,
    marginBottom: 8,
  },
  secondaryButton: {
    height: 48,
    borderRadius: 100,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default Biometrics;
