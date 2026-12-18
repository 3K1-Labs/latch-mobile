/**
 * DeployAccount — deploys the user's passkey-backed Soroban smart account.
 *
 * Primary path (passkey): credentials were created on the biometric screen;
 * this screen retrieves them from SecureStore and deploys via the factory contract.
 *
 * Legacy path (import-phrase): mnemonic was saved to SecureStore by set-pin.tsx;
 * this screen reads it from there — no route params needed.
 */

import * as Sentry from '@sentry/react-native';

import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { logout, uploadBackup } from '@/src/api/latch-auth';
import { deploySmartAccount as deploySmartAccountPasskey } from '@/src/api/passkey';
import { deploySmartAccount as deploySmartAccountEd25519 } from '@/src/api/smart-account';
import { discoverMigration } from '@/src/lib/migration';
import { commitPendingAppearance, loadPendingAppearance } from '@/src/lib/wallet-customisation';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { SetupButton, SetupHeading } from '@/src/components/onboarding/SetupChrome';
import { Mascot } from '@/src/components/mascot/Mascot';
import Box from '@/src/components/shared/Box';
import DeployTimeline, { type StepStatus } from '@/src/components/deploy/DeployTimeline';
import { PHONE_ONLY_NAME, usePasskeyHome } from '@/src/lib/passkey-store-name';
import {
  getStoredPasskeyLabel,
  notifyIfDeviceOnly,
  notifyIfWeakBiometricGate,
  provisionPasskeyAtIndex,
} from '@/src/lib/provision-passkey';
import { getNetworkId } from '@/src/constants/config';
import { restoreStellarWallet } from '@/src/lib/seed-wallet';
import {
  ASYNC_KEYS,
  avatarKey,
  SECURE_KEYS,
  useWalletStore,
  type WalletAccount,
} from '@/src/store/wallet';
import * as LocalAuthentication from 'expo-local-authentication';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Stage =
  | 'auth' // verifying credentials / passkey gate
  | 'deploying' // waiting on Soroban RPC
  | 'success' // all done
  | 'error'; // deployment failed

/**
 * Attempt biometric authentication. Returns true if successful, false if unavailable or declined.
 * Never throws — PIN (already verified at unlock) is the fallback.
 */
async function tryBiometricAuth(promptMessage: string): Promise<boolean> {
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  const isEnrolled = await LocalAuthentication.isEnrolledAsync();

  if (!hasHardware || !isEnrolled) {
    return false;
  }

  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    disableDeviceFallback: false,
    cancelLabel: 'Use PIN',
  });

  return result.success;
}

/**
 * Return passkey credentials from SecureStore.
 * Credentials are created on the biometric setup screen, so by the time we reach
 * this screen they should always exist.
 * If for some reason they are missing (e.g. direct deep-link or retry after wipe),
 * we re-create them with the appropriate auth gate for this device:
 *   - Biometric devices  → require Face ID / Touch ID before re-creating
 *   - PIN-only devices   → no extra prompt (device passcode is the boundary;
 *                          the user's app PIN was already verified at unlock)
 * keyDataHex = uncompressed P-256 pubkey (65 bytes, 130 hex) + credentialId (16 bytes, 32 hex)
 */
async function getOrCreatePasskeyCredentials(): Promise<{
  credentialId: string;
  keyDataHex: string;
  /** The name provisioning computed for this passkey, if known — see getStoredPasskeyLabel. Undefined only for a slot that predates this being stored. */
  passkeyName?: string;
  seq?: number;
}> {
  const existingCredId = await SecureStore.getItemAsync(SECURE_KEYS.CREDENTIAL_ID);
  const existingKeyData = await SecureStore.getItemAsync(SECURE_KEYS.KEY_DATA_HEX);

  if (existingCredId && existingKeyData) {
    // Credentials were created on the biometric screen, in a separate call to
    // provisionPasskeyAtIndex — read back the name it computed then rather
    // than recomputing, which would bump the seq counter again and disagree
    // with whatever the OS sheet actually showed the user.
    const stored = await getStoredPasskeyLabel(0);
    return {
      credentialId: existingCredId,
      keyDataHex: existingKeyData,
      passkeyName: stored?.passkeyName,
      seq: stored?.seq,
    };
  }

  // Credentials missing — re-create, preferring biometrics if the device supports them.
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  const isEnrolled = await LocalAuthentication.isEnrolledAsync();
  const useBiometric = hasHardware && isEnrolled;

  if (useBiometric) {
    await tryBiometricAuth('Authenticate to create your secure passkey');
  }

  // Prefer a real platform passkey (synced via Google Password Manager /
  // iCloud Keychain), same as the biometric setup screen — this path only runs
  // as a fallback for credentials missing at deploy time (direct deep-link,
  // retry after wipe). See provision-passkey.ts.
  const provisioned = await provisionPasskeyAtIndex(0, { requireBiometric: useBiometric });
  notifyIfDeviceOnly(provisioned);
  notifyIfWeakBiometricGate(provisioned);

  return {
    credentialId: provisioned.credentialId,
    keyDataHex: provisioned.keyDataHex,
    passkeyName: provisioned.passkeyName,
    seq: provisioned.seq,
  };
}

const DeployAccount = () => {
  const statusBarStyle = useStatusBarStyle();
  const passkeyHome = usePasskeyHome();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // `flow === 'shared'` means this is a multisig onboarding: deploy the creator's
  // personal account here, then continue into the shared-wallet build screens
  // (create-shared) rather than landing on the dashboard.
  const { flow } = useLocalSearchParams<{ flow?: string }>();
  const { setActiveWallet, setSmartAccountAddress, accounts } = useWalletStore();

  const [stage, setStage] = useState<Stage>('auth');
  //  const [smartAccountAddress, setLocalSmartAccount] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [isMnemonicPath, setIsMnemonicPath] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  // Track the last in-progress stage so an error can point the timeline at the
  // step that actually failed (auth vs deploying). UI-only — does not touch the
  // deploy flow in the effect below.
  const lastActiveRef = useRef<Stage>('auth');
  useEffect(() => {
    if (stage === 'auth' || stage === 'deploying') lastActiveRef.current = stage;
  }, [stage]);

  // Respect the system reduced-motion setting for the active-step indicator.
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => mounted && setReduceMotion(v));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  // Run deployment on mount and on each retry
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        // ── Step 1: determine deploy path from SecureStore ────────────────────
        const storedMnemonic = await SecureStore.getItemAsync(SECURE_KEYS.MNEMONIC);

        if (cancelled) return;

        // ── Step 2: deploy smart account ──────────────────────────────────────
        // The root span for the whole operation. `passkeyKind` is the dimension
        // worth slicing on: 'platform' means the OS ceremony ran and the
        // credential lives with whatever provider the device uses (Google
        // Password Manager on most Android, iCloud Keychain on iOS); 'local'
        // means it fell back to a device-only key. WebAuthn never tells us the
        // provider by name, so this plus Sentry's own os/device tags is as
        // close to "GPM devices" as the platform allows.
        const deployedAddress = await Sentry.startSpan(
          {
            name: 'deploy.account',
            op: 'app.deploy',
            attributes: { flow: flow ?? 'personal', network: getNetworkId() },
          },
          async (span): Promise<string | null> => {
            if (storedMnemonic) {
              // Import-wallet path: derive Ed25519 pubkey from mnemonic and deploy.
              // No biometric auth needed — the mnemonic itself proves ownership.
              span.setAttribute('signer', 'ed25519');
              setIsMnemonicPath(true);
              setStage('deploying');
              const wallet = restoreStellarWallet(storedMnemonic);
              const result = await deploySmartAccountEd25519(wallet.publicKeyHex);
              return result.smartAccountAddress;
            }
            // New-wallet path: passkey / biometric credential created on the
            // biometric setup screen; retrieve it and deploy with WebAuthn signer.
            span.setAttribute('signer', 'passkey');
            setStage('auth');
            const { credentialId, keyDataHex, passkeyName, seq } = await Sentry.startSpan(
              { name: 'passkey.provision', op: 'passkey.ceremony' },
              () => getOrCreatePasskeyCredentials(),
            );
            span.setAttribute(
              'passkeyKind',
              (await SecureStore.getItemAsync(SECURE_KEYS.PASSKEY_KIND)) ?? 'local',
            );
            // Returning null rather than bailing out of run() directly: this is
            // a callback now, so a bare `return` would only end the span.
            if (cancelled) return null;
            setStage('deploying');
            const result = await deploySmartAccountPasskey(
              credentialId,
              keyDataHex,
              false,
              passkeyName,
              seq,
            );
            if (result.error) throw new Error(result.error);
            return result.smartAccountAddress;
          },
        );

        if (cancelled || deployedAddress === null) return;

        // ── Step 2.5: clear any stale session before this wallet takes over ────
        // A previous session's tokens can still be sitting in SecureStore here
        // (e.g. iCloud Keychain persistence after reinstall — same class of
        // staleness Step 4 below already handles for wallet data). Left alone,
        // the backup upload a few lines down would silently run under a
        // previous identity's access token.
        const staleRefreshToken = await SecureStore.getItemAsync(SECURE_KEYS.REFRESH_TOKEN);
        if (staleRefreshToken) {
          await logout();
          await Promise.all([
            SecureStore.deleteItemAsync(SECURE_KEYS.ACCESS_TOKEN),
            SecureStore.deleteItemAsync(SECURE_KEYS.REFRESH_TOKEN),
            SecureStore.deleteItemAsync(SECURE_KEYS.USER_EMAIL),
            SecureStore.deleteItemAsync(SECURE_KEYS.WALLET_ACCESS_TOKEN),
            SecureStore.deleteItemAsync(SECURE_KEYS.WALLET_REFRESH_TOKEN),
          ]);
        }

        if (cancelled) return;

        // ── Step 3: persist smart account address ─────────────────────────────
        await SecureStore.setItemAsync(SECURE_KEYS.SMART_ACCOUNT, deployedAddress);

        // ── Step 4: unconditionally write/overwrite account 0 and reset active index.
        // Stale SecureStore data (e.g. iCloud Keychain persistence after reinstall) can
        // leave accounts and activeAccountIndex pointing at a previous session. Always
        // anchoring to index 0 here prevents the signing key from drifting out of sync
        // with the deployed contract.
        const appearance = flow === 'new-wallet' ? await loadPendingAppearance() : null;
        let account0: WalletAccount;
        if (storedMnemonic) {
          const wallet = restoreStellarWallet(storedMnemonic);
          account0 = {
            index: 0,
            name: appearance?.name ?? accounts[0]?.name ?? 'Account 1',
            gAddress: wallet.gAddress,
            publicKeyHex: wallet.publicKeyHex,
            smartAccountAddress: deployedAddress,
            image: accounts[0]?.image ?? null,
          };
        } else {
          account0 = {
            index: -1,
            name: appearance?.name ?? accounts[0]?.name ?? 'Account 1',
            gAddress: '',
            publicKeyHex: '',
            smartAccountAddress: deployedAddress,
            image: accounts[0]?.image ?? null,
          };
        }
        // Preserve any additional accounts beyond slot 0 (edge case: re-onboarding
        // with existing multi-account data). Account 0 is always the onboarding account.
        const freshAccounts = [account0, ...accounts.slice(1)];
        await SecureStore.setItemAsync(SECURE_KEYS.ACCOUNTS, JSON.stringify(freshAccounts));
        await SecureStore.setItemAsync(SECURE_KEYS.ACTIVE_ACCOUNT_INDEX, '0');
        if (appearance?.image) {
          // The app reads avatars from this store, not from the wallet appearance.
          const raw = await AsyncStorage.getItem(ASYNC_KEYS.AVATARS);
          const avatars = {
            ...(raw ? (JSON.parse(raw) as Record<string, string>) : {}),
            [avatarKey(account0)]: appearance.image,
          };
          await AsyncStorage.setItem(ASYNC_KEYS.AVATARS, JSON.stringify(avatars));
          useWalletStore.setState({ avatars });
        }
        if (appearance) await commitPendingAppearance(deployedAddress, appearance);

        // ── Step 5: mark onboarding complete and hydrate store ────────────────
        await AsyncStorage.setItem('latch_onboarding_complete', 'true');
        if (storedMnemonic) {
          const wallet = restoreStellarWallet(storedMnemonic);
          setActiveWallet(wallet);
        }
        setSmartAccountAddress(deployedAddress);

        // ── Step 5: upload encrypted backup ───────────────────────────────────
        // Skip for the shared flow: uploadBackup consumes and deletes the
        // recovery-password session, and the multisig doesn't exist yet. The
        // single backup is deferred to shared-wallet-review, which runs once
        // both the personal and multisig accounts are in ACCOUNTS.
        //
        // Awaited (not fire-and-forget): the user is about to be told setup
        // succeeded, so a failed upload must be known before that happens.
        // We still let them proceed to the dashboard either way — the wallet
        // itself deployed fine — but a failure here leaves a durable flag so
        // the dashboard can prompt a retry via BackupSheet, since this screen
        // navigates away and can't show a retry action itself. See BACKUP_PENDING.
        if (flow !== 'shared') {
          try {
            await uploadBackup();
          } catch (err: any) {
            __DEV__ && console.log('[backup] upload failed:', err?.message);
            await AsyncStorage.setItem(ASYNC_KEYS.BACKUP_PENDING, 'true');
          }
        }

        if (!cancelled) {
          // Let the last row tick, then move on to the ready screen.
          setStage('success');
          setTimeout(() => goToDashboard(deployedAddress), 700);
        }
      } catch (err: any) {
        __DEV__ && console.log(err);
        // This catch is where a deployment failure stops — it is shown to the
        // user and goes no further, so without a capture here the whole flow is
        // invisible in Sentry. `stage` is the useful part: it separates a failed
        // passkey ceremony ('auth') from a failed deploy call ('deploying'),
        // which are different bugs with the same message on screen.
        Sentry.captureException(err instanceof Error ? err : new Error(String(err?.message ?? err)), {
          tags: {
            scope: 'deploy-account',
            stage,
            flow: flow ?? 'personal',
            network: getNetworkId(),
            ...(typeof err?.status === 'number' ? { httpStatus: String(err.status) } : {}),
          },
        });
        if (!cancelled) {
          setStage('error');
        }
      }
    };

    run();
    return () => {
      cancelled = true;
    };
    // retryCount is the only trigger that changes — all other deps are stable route params/store setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryCount]);

  const goToDashboard = async (address: string) => {
    // Shared-wallet onboarding: the personal account is now deployed and backed
    // up. Continue into the multisig build screens instead of the dashboard; the
    // shared wallet will be appended as a second account in shared-wallet-review.
    if (flow === 'shared') {
      router.replace('/(onboarding)/create-shared');
      return;
    }

    if (flow === 'new-wallet') {
      router.replace({
        pathname: '/(onboarding)/wallet-ready',
        params: { accountAddress: address },
      });
      return;
    }

    // Mnemonic users: check if their G-address has assets to sweep before going to dashboard.
    if (isMnemonicPath) {
      try {
        const storedMnemonic = await SecureStore.getItemAsync(SECURE_KEYS.MNEMONIC);
        if (storedMnemonic) {
          const wallet = restoreStellarWallet(storedMnemonic);
          const account = {
            index: 0,
            name: 'Account 1',
            gAddress: wallet.gAddress,
            publicKeyHex: wallet.publicKeyHex,
            smartAccountAddress: address,
          };
          const discovery = await discoverMigration(account as WalletAccount);
          if (discovery.state === 'not_started') {
            router.replace('/(migration)');
            return;
          }
        }
      } catch {
        // If discovery fails, proceed normally — migration banner will show on home
      }
    }

    router.replace({
      pathname: '/(auth)/thank-you',
      params: {
        title: 'Your Smart Account is Ready',
        subtext: 'Start using your secure Stellar wallet today',
        buttonLabel: 'Go to Dashboard',
        imageSource: 'success',
        accountAddress: address,
      },
    });
  };

  const retry = () => {
    setStage('auth');
    setRetryCount((c) => c + 1);
  };

  // Derive per-step status from the current stage. On error, point at the step
  // that was in progress when it failed (auth vs deploying).
  const stepStatuses = (): [StepStatus, StepStatus, StepStatus] => {
    if (stage === 'success') return ['done', 'done', 'done'];
    if (stage === 'error') {
      return lastActiveRef.current === 'auth'
        ? ['error', 'pending', 'pending']
        : ['done', 'error', 'pending'];
    }
    // Mnemonic path skips the auth stage entirely (goes straight to deploying),
    // so step 1 reads as done once we're deploying.
    if (stage === 'deploying') return ['done', 'active', 'pending'];
    return ['active', 'pending', 'pending'];
  };

  const statuses = stepStatuses();
  const steps: { label: string; caption?: string; status: StepStatus }[] = [
    isMnemonicPath
      ? { label: 'Wallet imported', status: statuses[0] }
      : { label: 'Passkey saved', caption: passkeyHome === PHONE_ONLY_NAME ? 'On this phone only' : `In ${passkeyHome}`, status: statuses[0] },
    {
      label: 'Creating your account',
      caption: 'Free. Latch pays the fee.',
      status: statuses[1],
    },
    {
      label: isMnemonicPath ? 'Finishing up' : 'Connecting your passkey',
      caption: isMnemonicPath ? undefined : 'So it can approve payments',
      status: statuses[2],
    },
  ];

  // Success keeps the working heading: the last row ticks, then the
  // "Your account is ready" screen does the celebrating.
  const heading = stage === 'error' ? 'Setup didn’t finish' : 'Setting up your account';
  // The raw error goes to Sentry above; people get a plain sentence.
  const subheading =
    stage === 'error'
      ? 'Something went wrong. Your passkey is safe, so you can try again.'
      : 'Usually a few seconds. Keep the app open.';

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />

      <Box
        flex={1}
        paddingHorizontal="l"
        style={{ paddingTop: insets.top + 124, paddingBottom: Math.max(insets.bottom, 24) }}
      >
        {/* O-05 · Hero */}
        <SetupHeading title={heading} subtitle={subheading} />

        {/* O-05 · Progress */}
        <Box style={{ marginTop: 32 }}>
          <DeployTimeline steps={steps} reduceMotion={reduceMotion} />
        </Box>

        <Box flex={1} alignItems="center" justifyContent="center">
          {stage !== 'error' && (
            <Mascot mood={stage === 'success' ? 'success' : 'working'} reduceMotion={reduceMotion} />
          )}
        </Box>

        {/* Error recovery — bottom anchored */}
        {stage === 'error' && <SetupButton label="Try again" onPress={retry} />}
      </Box>
    </Box>
  );
};

export default DeployAccount;
