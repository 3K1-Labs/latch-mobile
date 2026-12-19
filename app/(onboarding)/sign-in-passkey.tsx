/**
 * SignInPasskey — restore access to an existing smart account on a device
 * that has never used it before, using a synced platform passkey (Google
 * Password Manager / iCloud Keychain).
 *
 * Primary path:
 *   Discovery (handleUseSyncedPasskey) — one WebAuthn ceremony with no
 *   address and no allowCredentials, resolved server-side via
 *   lookupWalletByPasskey (latch-api's passkey-credentials index). No
 *   local SecureStore state is required and nothing is typed.
 *
 * Manual entry fallback:
 *   Commented out per user request; preserved below in comments for reference.
 *
 * Either way, the account itself is only ever trusted from the chain: the
 * OS ceremony locates the credential, and latch-api verifies the resulting
 * assertion against the account's on-chain webauthn signer — never against
 * anything this device claims locally.
 */

import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { RoundBackButton, SetupButton, SetupTitle } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
// import Input from '@/src/components/shared/Input';
import LoadingBlur from '@/src/components/shared/LoadingBlur';
import Text from '@/src/components/shared/Text';
import * as Sentry from '@sentry/react-native';

import { lookupWalletByPasskey, PasskeyCredentialLookupError } from '@/src/api/passkey-credential';
import { getNetworkId } from '@/src/constants/config';
import { holdSignIn } from '@/src/lib/pending-sign-in';
import { isPlatformPasskeySupported } from '@/src/lib/platform-passkey';
import { classifyPasskeyFailure } from '@/src/lib/provision-passkey';
import { signInToExistingWalletWithPlatformPasskey } from '@/src/lib/wallet-auth';
// import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Theme } from '@/src/theme/theme';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';

const isOffline = (e: any) => /network error|timed out/i.test(String(e?.message));
const OFFLINE_MESSAGE = 'We couldn’t connect. Check your internet and try again.';

const SignInPasskey = () => {
  const statusBarStyle = useStatusBarStyle();
  const theme = useTheme<Theme>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [isLoading, setIsLoading] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const platformSupported = isPlatformPasskeySupported();
  const isBusy = isLoading || isDiscovering;

  /*
  // ─── Manual Address Entry (Disabled per request — kept for reference) ────
  const [address, setAddress] = useState('');
  const trimmedAddress = address.trim();
  const isAddressValid = trimmedAddress.startsWith('C') && trimmedAddress.length >= 20;

  const handlePaste = async () => {
    // Trimmed because a copied address routinely carries a trailing newline,
    // and the field is the one thing the user is asked to get exactly right.
    const text = (await Clipboard.getStringAsync()).trim();
    if (!text) return;
    setAddress(text);
    setError(null);
  };

  const handleSignIn = async () => {
    Keyboard.dismiss();
    const trimmed = address.trim();
    if (!trimmed.startsWith('C') || trimmed.length < 20) {
      setError('Enter a valid smart account address (starts with "C").');
      return;
    }
    await completeSignIn(trimmed);
  };
  */

  /**
   * Runs the actual sign-in ceremony once an address is known, however it
   * was found. `discovered` is only present on the no-address path — it's
   * what the passkey-credentials index returned, and is saved with the account
   * the same way provisionPasskeyAtIndex would have, so the account's name
   * survives past this one sign-in rather than starting over as "Account N".
   */
  const completeSignIn = async (
    smartAccountAddress: string,
    discovered?: { label: string; seq: number; credentialIdHex: string },
  ) => {
    setError(null);
    setIsLoading(true);
    try {
      const result = await signInToExistingWalletWithPlatformPasskey(
        smartAccountAddress,
        discovered?.credentialIdHex,
      );

      // Saved to this phone only once a PIN is set (see set-pin.tsx), so closing
      // the app on the PIN page can't leave an account nobody can unlock.
      await holdSignIn({ smartAccountAddress, result, discovered });
      router.push({ pathname: '/(onboarding)/set-pin', params: { from: 'sign-in' } });
    } catch (e: any) {
      if (classifyPasskeyFailure(e) === 'cancelled') return;
      // Same reasoning as deploy-account: this is where a passkey sign-in
      // failure stops. The address is a public C-address, and it is the one
      // thing that makes a report actionable — it says which account the OS
      // could not produce a credential for.
      Sentry.captureException(e instanceof Error ? e : new Error(String(e?.message ?? e)), {
        tags: { scope: 'sign-in-passkey', network: getNetworkId() },
        extra: { smartAccountAddress },
      });
      setError(
        isOffline(e)
          ? OFFLINE_MESSAGE
          : 'We found your wallet but couldn’t confirm your passkey. Please try again.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * The no-address path: one WebAuthn ceremony, no allowCredentials, resolved
   * against latch-api's passkey-credentials index. Every way this can fail —
   * no synced credential for this app, an expired nonce, a bad signature —
   * is reported by the backend identically on purpose (see
   * PasskeyCredentialService in latch-api), so the message here stays
   * generic too.
   */
  const handleUseSyncedPasskey = async () => {
    Keyboard.dismiss();
    setError(null);
    setIsDiscovering(true);
    try {
      const found = await lookupWalletByPasskey();
      // Discovery is done — the loading text below should say "Verifying"
      // for the second ceremony completeSignIn is about to run, not still
      // "Looking for your wallet".
      setIsDiscovering(false);
      await completeSignIn(found.smartAccountAddress, {
        label: found.label,
        seq: found.seq,
        credentialIdHex: found.credentialIdHex,
      });
    } catch (e: any) {
      if (classifyPasskeyFailure(e) === 'cancelled') {
        setIsDiscovering(false);
        return;
      }
      Sentry.captureException(e instanceof Error ? e : new Error(String(e?.message ?? e)), {
        tags: { scope: 'sign-in-passkey-discovery', network: getNetworkId() },
      });
      // The passkey worked but the server has no account for it, for example
      // because its setup was never finished.
      const notLinked = e instanceof PasskeyCredentialLookupError && e.status < 500;
      setError(
        isOffline(e)
          ? OFFLINE_MESSAGE
          : notLinked
            ? 'That passkey isn’t linked to a wallet. If you have another Latch passkey, try that one.'
            : 'We couldn’t find your wallet. Please try again.',
      );
      setIsDiscovering(false);
    }
  };

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 24) },
        ]}
      >
        <RoundBackButton
          onPress={() => router.canGoBack() && router.back()}
          disabled={isBusy}
        />

        <Box style={styles.title}>
          <SetupTitle title="Sign in with your passkey">
            {platformSupported
              ? 'We’ll look for it in your password manager.'
              : 'This phone can’t use passkeys, so it can’t open your wallet.'}
          </SetupTitle>
        </Box>

        {error && (
          <Box
            flexDirection="row"
            alignItems="flex-start"
            gap="s"
            borderWidth={1}
            borderColor="danger900"
            style={styles.errorBox}
          >
            <Ionicons name="alert-circle" size={20} color={theme.colors.danger900} />
            <Text flex={1} fontSize={14} lineHeight={20} color="danger900">
              {error}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Dismiss error"
              onPress={() => setError(null)}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={theme.colors.danger900} />
            </TouchableOpacity>
          </Box>
        )}

        {/*
        // ─── Manual Address Entry UI (Disabled per request — kept for reference) ────
        // {platformSupported && (
        //   <Box
        //     backgroundColor="bg11"
        //     borderRadius={18}
        //     borderWidth={1}
        //     borderColor="gray800"
        //     padding="m"
        //     mb="m"
        //   >
        //     <Box flexDirection="row" alignItems="center" gap="s" mb="xs">
        //       <Box
        //         width={36}
        //         height={36}
        //         borderRadius={10}
        //         alignItems="center"
        //         justifyContent="center"
        //         style={{ backgroundColor: 'rgba(255, 255, 255, 0.06)' }}
        //       >
        //         <Ionicons name="wallet-outline" size={18} color={theme.colors.textPrimary} />
        //       </Box>
        //       <Box flex={1}>
        //         <Text variant="h10" color="textPrimary" fontWeight="700">
        //           Smart Account Address
        //         </Text>
        //         <Text variant="p8" color="textSecondary">
        //           Enter the contract address starting with "C"
        //         </Text>
        //       </Box>
        //     </Box>
        //     <Box mt="s">
        //       <Input
        //         placeholder="C..."
        //         value={address}
        //         onChangeText={(t) => {
        //           setAddress(t);
        //           setError(null);
        //         }}
        //         autoCapitalize="characters"
        //         autoCorrect={false}
        //         status={error ? 'danger' : 'basic'}
        //         rightElement={
        //           address.length > 0 ? (
        //             <TouchableOpacity
        //               activeOpacity={0.7}
        //               onPress={() => {
        //                 setAddress('');
        //                 setError(null);
        //               }}
        //               hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        //             >
        //               <Ionicons name="close-circle" size={20} color={theme.colors.gray600} />
        //             </TouchableOpacity>
        //           ) : (
        //             <TouchableOpacity activeOpacity={0.7} onPress={handlePaste}>
        //               <Box
        //                 backgroundColor="primary"
        //                 paddingHorizontal="m"
        //                 paddingVertical="xs"
        //                 borderRadius={8}
        //               >
        //                 <Text variant="p8" color="black" fontWeight="700">
        //                   Paste
        //                 </Text>
        //               </Box>
        //             </TouchableOpacity>
        //           )
        //         }
        //       />
        //     </Box>
        //     {trimmedAddress.length > 0 && (
        //       <Box flexDirection="row" alignItems="center" gap="xs" mt="s">
        //         <Ionicons
        //           name={isAddressValid ? 'checkmark-circle' : 'information-circle-outline'}
        //           size={14}
        //           color={isAddressValid ? theme.colors.primary700 : theme.colors.gray500}
        //         />
        //         <Text
        //           variant="caption"
        //           fontSize={12}
        //           color={isAddressValid ? 'primary700' : 'textSecondary'}
        //         >
        //           {isAddressValid
        //             ? 'Valid contract address format'
        //             : 'Must be a valid Soroban address starting with C'}
        //         </Text>
        //       </Box>
        //     )}
        //     <Box mt="m">
        //       <Button
        //         label={isLoading ? 'Verifying Passkey…' : 'Sign In With Address'}
        //         variant={isAddressValid ? 'primary' : 'disabled'}
        //         onPress={handleSignIn}
        //         bg={isAddressValid ? 'primary700' : 'btnDisabled'}
        //         labelColor={isAddressValid ? 'black' : 'gray600'}
        //         disabled={!isAddressValid || isBusy}
        //         loading={isLoading}
        //         leftIcon={
        //           isAddressValid && !isLoading ? (
        //             <Ionicons name="key-outline" size={18} color="black" />
        //           ) : undefined
        //         }
        //       />
        //     </Box>
        //   </Box>
        // )}
        */}

        <Box flex={1} />

        {platformSupported && (
          <Box style={styles.actions}>
            <SetupButton
              label={isDiscovering ? 'Looking for your passkey…' : 'Find my wallet'}
              onPress={handleUseSyncedPasskey}
              busy={isBusy}
            />
          </Box>
        )}
      </ScrollView>

      <LoadingBlur
        visible={isBusy}
        text={isDiscovering ? 'Looking for your wallet…' : 'Verifying your passkey…'}
      />
    </Box>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
  },
  title: {
    marginTop: 56,
  },
  errorBox: {
    marginTop: 24,
    borderRadius: 16,
    padding: 16,
    backgroundColor: 'rgba(254,95,56,0.08)',
  },
  actions: {
    marginTop: 32,
  },
});

export default SignInPasskey;
