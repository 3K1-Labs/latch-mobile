import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { PASSKEY_RP_ID } from '@/src/constants/config';
import { requestDiscoveryAfterRestore } from '@/src/lib/membership';
import { storePlatformPasskeyCredentialAtIndex } from '@/src/lib/passkey-webauthn';
import { storePasskeyLabel } from '@/src/lib/provision-passkey';
import type { NewDevicePasskeySignInResult } from '@/src/lib/wallet-auth';
import { getPasskeyStorageKeys, SECURE_KEYS, useWalletStore } from '@/src/store/wallet';

interface PendingSignIn {
  smartAccountAddress: string;
  result: NewDevicePasskeySignInResult;
  discovered?: { label: string; seq: number };
}

/**
 * A finished passkey sign-in waiting for its PIN. Memory only: if the app is
 * closed before the PIN is set, nothing is left on the phone and the user signs
 * in again, instead of being locked out of an account that has no PIN.
 */
let pending: PendingSignIn | null = null;

export async function holdSignIn(signIn: PendingSignIn): Promise<void> {
  // The ceremony has already saved its session. Take it back until the PIN is
  // set, or an account created after an abandoned sign-in would reuse it.
  await Promise.all([
    SecureStore.deleteItemAsync(SECURE_KEYS.WALLET_ACCESS_TOKEN),
    SecureStore.deleteItemAsync(SECURE_KEYS.WALLET_REFRESH_TOKEN),
  ]);
  pending = signIn;
}

export const hasHeldSignIn = (): boolean => pending !== null;

/** Saves the signed-in account to this phone. Call only once the PIN is saved. */
export async function saveHeldSignIn(): Promise<void> {
  if (!pending) throw new Error('No sign-in to save');
  const { smartAccountAddress, result, discovered } = pending;
  const { accounts, appendAccount } = useWalletStore.getState();
  const listIndex = accounts.length;

  await Promise.all([
    SecureStore.setItemAsync(SECURE_KEYS.WALLET_ACCESS_TOKEN, result.tokens.accessToken),
    SecureStore.setItemAsync(SECURE_KEYS.WALLET_REFRESH_TOKEN, result.tokens.refreshToken),
  ]);
  // signInToExistingWalletWithPlatformPasskey ran its ceremony under
  // PASSKEY_RP_ID, so that is the RP this credential answers to.
  await storePlatformPasskeyCredentialAtIndex(
    { credentialId: result.credentialId, keyDataHex: result.keyDataHex },
    listIndex,
    PASSKEY_RP_ID,
  );
  if (discovered?.label) {
    await storePasskeyLabel(getPasskeyStorageKeys(listIndex), discovered.label, discovered.seq);
  }
  await appendAccount(
    {
      index: -1,
      name: discovered?.label || `Account ${listIndex + 1}`,
      gAddress: '',
      publicKeyHex: '',
      smartAccountAddress,
      image: null,
      credentialId: result.credentialId,
      network: result.network,
    },
    true,
  );
  await AsyncStorage.setItem('latch_onboarding_complete', 'true');
  await requestDiscoveryAfterRestore();
  pending = null;
}
