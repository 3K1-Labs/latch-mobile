/**
 * SetRecoveryPassword — collects and confirms the recovery password.
 *
 * mode=set (onboarding): user creates a new recovery password.
 *   Stores it temporarily in SECURE_KEYS.RECOVERY_PASSWORD_SESSION then
 *   navigates to deploy-account where it is consumed by uploadBackup().
 *
 * mode=enter (recovery): user enters their existing recovery password.
 *   Fetches the encrypted backup blob and decrypts it client-side, then
 *   navigates to set-pin so the user can set a new PIN.
 */

import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { fetchAndRestoreBackup, LatchAPIError, uploadBackup } from '@/src/api/latch-auth';
import {
  RoundBackButton,
  SetupButton,
  SetupHeading,
  SetupTitle,
} from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { useSecureScreen } from '@/src/hooks/use-secure-screen';
import { SECURE_KEYS } from '@/src/store/wallet';
import { Theme } from '@/src/theme/theme';
import { shortenAddress } from '@/src/utils';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '@shopify/restyle';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { Formik } from 'formik';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TextInput,
  TouchableOpacity,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Yup from 'yup';

const setSchema = Yup.object({
  password: Yup.string().min(8, 'Must be at least 8 characters').required('Required'),
  confirm: Yup.string()
    .oneOf([Yup.ref('password')], 'Passwords do not match')
    .required('Required'),
});

const enterSchema = Yup.object({
  password: Yup.string().min(8, 'Must be at least 8 characters').required('Required'),
  confirm: Yup.string(),
});

const EXPIRED_MESSAGE = 'Your code has expired. Get a new one to carry on.';

const SetRecoveryPassword = () => {
  // The password can be shown on this screen, so keep it out of screenshots.
  useSecureScreen();

  const theme = useTheme<Theme>();
  const statusBarStyle = useStatusBarStyle();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const { mode, recoveryToken, flow } = useLocalSearchParams<{
    mode?: string;
    recoveryToken?: string;
    flow?: string;
  }>();

  const isEnter = mode === 'enter';
  const schema = isEnter ? enterSchema : setSchema;

  // Set only when the account has more than one wallet (GET /recovery/blob
  // 400 VALIDATION_ERROR with a `wallets` list) — the password form is
  // replaced with a picker until the user chooses one.
  const [walletChoices, setWalletChoices] = useState<string[] | null>(null);
  const [pendingPassword, setPendingPassword] = useState('');
  const [pickerError, setPickerError] = useState('');
  const [isRestoringChoice, setIsRestoringChoice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // The recovery token lasts 15 minutes; after that only a new code helps.
  const [expired, setExpired] = useState(false);

  const title = walletChoices
    ? 'Choose an account'
    : isEnter
      ? 'Enter your recovery password'
      : 'Create Recovery Password';
  const subtitle = walletChoices
    ? 'This email has more than one backup.'
    : isEnter
      ? 'The one you chose when you backed up Latch.'
      : 'This password encrypts your wallet backup. Write it down — if you forget it, your backup cannot be recovered.';

  const isExpired = (err: unknown) => err instanceof LatchAPIError && err.status === 401;

  const finishRecovery = async () => {
    await AsyncStorage.setItem('latch_onboarding_complete', 'true');
    // The account is already saved, so drop the earlier screens — going back
    // from the PIN page would skip it and lock this phone out later.
    if (router.canDismiss()) router.dismissAll();
    router.replace({ pathname: '/(onboarding)/set-pin', params: { from: 'recovery' } });
  };

  const getNewCode = () =>
    router.replace({ pathname: '/(onboarding)/collect-email', params: { mode: 'recovery' } });

  const restoreWithWallet = async (address: string) => {
    if (!recoveryToken) return;
    setIsRestoringChoice(true);
    setPickerError('');
    try {
      await fetchAndRestoreBackup(recoveryToken, pendingPassword, address);
      await finishRecovery();
    } catch (err: any) {
      if (isExpired(err)) {
        setExpired(true);
        return;
      }
      setPickerError(err?.message ?? 'Something went wrong. Please try again.');
    } finally {
      setIsRestoringChoice(false);
    }
  };

  const handleSubmit = async (
    values: { password: string; confirm: string },
    { setSubmitting, setFieldError }: any,
  ) => {
    try {
      if (isEnter) {
        if (!recoveryToken) {
          setExpired(true);
          return;
        }
        try {
          await fetchAndRestoreBackup(recoveryToken, values.password);
        } catch (err) {
          if (err instanceof LatchAPIError && err.code === 'VALIDATION_ERROR' && err.wallets?.length) {
            setPendingPassword(values.password);
            setWalletChoices(err.wallets);
            return;
          }
          if (isExpired(err)) {
            setExpired(true);
            return;
          }
          throw err;
        }
        await finishRecovery();
      } else {
        await SecureStore.setItemAsync(SECURE_KEYS.RECOVERY_PASSWORD_SESSION, values.password);
        if (flow === 're-anchor') {
          // Re-anchoring an already-deployed wallet to a (re-)registered email —
          // deploy-account unconditionally redeploys and overwrites account 0, so
          // it must never run here. uploadBackup() consumes the session password.
          await uploadBackup();
          router.replace('/(tabs)');
          return;
        }
        // Both flows deploy the creator's personal account first via deploy-account.
        // For the shared flow we carry `flow` through so deploy-account continues
        // into the multisig build screens (create-shared) instead of the dashboard.
        router.replace({
          pathname: '/(onboarding)/deploy-account',
          params: flow === 'shared' ? { flow: 'shared' } : undefined,
        });
      }
    } catch (err: any) {
      const msg = err?.message ?? 'Something went wrong. Please try again.';
      setFieldError(
        'password',
        msg.includes('Incorrect') || msg.includes('password')
          ? msg
          : 'Something went wrong. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAwareScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surfaceBase }}
      contentContainerStyle={{ flexGrow: 1 }}
      bottomOffset={16}
      keyboardShouldPersistTaps="handled"
    >
      <Box
        flex={1}
        backgroundColor="surfaceBase"
        paddingHorizontal="l"
        style={{ paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 24) }}
      >
        <StatusBar style={statusBarStyle} />

        {/* Header */}
        <Box mb="m">
          <RoundBackButton onPress={() => router.back()} />
        </Box>

        {/* Title */}
        {isEnter ? (
          <Box mb="xl" style={styles.recoveryTitle}>
            <SetupTitle title={title}>{subtitle}</SetupTitle>
          </Box>
        ) : (
          <Box mt="l" mb="xxl">
            <SetupHeading title={title} subtitle={subtitle} />
          </Box>
        )}

        {expired && (
          <Text variant="body" color="danger900" mb="m">
            {EXPIRED_MESSAGE}
          </Text>
        )}

        {walletChoices ? (
          <Box flex={1}>
            {walletChoices.map((address) => (
              <TouchableOpacity
                key={address}
                onPress={() => restoreWithWallet(address)}
                disabled={isRestoringChoice || expired}
                activeOpacity={0.7}
              >
                <Box
                  backgroundColor="inputBox"
                  borderWidth={1}
                  borderColor="inputOutline"
                  borderRadius={16}
                  paddingHorizontal="m"
                  height={56}
                  justifyContent="center"
                  mb="s"
                >
                  <Text variant="body" color="textPrimary">
                    {shortenAddress(address)}
                  </Text>
                </Box>
              </TouchableOpacity>
            ))}

            {pickerError !== '' && (
              <Text variant="body" color="danger900" mb="m">
                {pickerError}
              </Text>
            )}

            {isRestoringChoice && (
              <Box alignItems="center" mt="m">
                <ActivityIndicator color={theme.colors.primary700} />
              </Box>
            )}

            {expired && (
              <Box mt="auto">
                <SetupButton label="Get a new code" onPress={getNewCode} />
              </Box>
            )}
          </Box>
        ) : (
          <Formik
            initialValues={{ password: '', confirm: '' }}
            validationSchema={schema}
            onSubmit={handleSubmit}
          >
          {({
            handleChange,
            handleBlur,
            handleSubmit: submit,
            values,
            errors,
            touched,
            isSubmitting,
          }) => (
            <Box flex={1}>
              {/* Password field */}
              <Box
                backgroundColor="inputBox"
                borderWidth={1}
                borderColor="inputOutline"
                borderRadius={16}
                paddingHorizontal="m"
                height={56}
                flexDirection="row"
                alignItems="center"
                mb="s"
              >
                <TextInput
                  value={values.password}
                  onChangeText={handleChange('password')}
                  onBlur={handleBlur('password')}
                  placeholder="Recovery password"
                  placeholderTextColor={theme.colors.textSecondary}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType={isEnter ? 'done' : 'next'}
                  onSubmitEditing={isEnter ? () => submit() : undefined}
                  style={[styles.input, { color: theme.colors.textPrimary }]}
                />
                {isEnter && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    hitSlop={12}
                    onPress={() => setShowPassword((shown) => !shown)}
                  >
                    <Image
                      source={
                        showPassword
                          ? require('@/src/assets/images/home/eye-off.svg')
                          : require('@/src/assets/images/home/eye.svg')
                      }
                      contentFit="contain"
                      tintColor={theme.colors.textSecondary}
                      style={styles.eye}
                    />
                  </TouchableOpacity>
                )}
              </Box>

              {touched.password && errors.password ? (
                <Text variant="body" color="danger900" mb="s" ml="xs">
                  {errors.password}
                </Text>
              ) : null}

              {/* Confirm field — only for set mode */}
              {!isEnter && (
                <>
                  <Box
                    backgroundColor="inputBox"
                    borderWidth={1}
                    borderColor="inputOutline"
                    borderRadius={16}
                    paddingHorizontal="m"
                    height={56}
                    justifyContent="center"
                    mb="s"
                    mt="s"
                  >
                    <TextInput
                      value={values.confirm}
                      onChangeText={handleChange('confirm')}
                      onBlur={handleBlur('confirm')}
                      placeholder="Confirm password"
                      placeholderTextColor={theme.colors.textSecondary}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      // returnKeyType="done"
                      onSubmitEditing={() => submit()}
                      style={[styles.input, { color: theme.colors.textPrimary }]}
                    />
                  </Box>

                  {touched.confirm && errors.confirm ? (
                    <Text variant="body" color="danger900" mb="s" ml="xs">
                      {errors.confirm}
                    </Text>
                  ) : null}
                </>
              )}

              <Box mt="auto">
                <SetupButton
                  label={
                    isSubmitting
                      ? ''
                      : expired
                        ? 'Get a new code'
                        : isEnter
                          ? 'Recover account'
                          : 'Continue'
                  }
                  busy={isSubmitting}
                  onPress={expired ? getNewCode : () => submit()}
                />
                {isSubmitting && (
                  <Box
                    position="absolute"
                    top={0}
                    bottom={0}
                    left={0}
                    right={0}
                    justifyContent="center"
                    alignItems="center"
                  >
                    <ActivityIndicator color={theme.colors.primary700} />
                  </Box>
                )}
              </Box>
            </Box>
          )}
          </Formik>
        )}
      </Box>
    </KeyboardAwareScrollView>
  );
};

const styles = StyleSheet.create({
  // Lines up with the other "I already have a wallet" screens.
  recoveryTitle: {
    marginTop: 40,
  },
  eye: {
    width: 22,
    height: 22,
    marginLeft: 12,
  },
  input: {
    fontSize: 16,
    flex: 1,
    padding: 0,
  },
});

export default SetRecoveryPassword;
