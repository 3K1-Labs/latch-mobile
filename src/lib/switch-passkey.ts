/**
 * switch-passkey.ts — make this phone sign for an account with a different
 * passkey, when the one it had saved is gone.
 */
import { PASSKEY_RP_ID } from '@/src/constants/config';
import { isPasskeyCancelled } from '@/src/lib/passkey-failure';
import {
  rememberPasskeyOnOtherDevice,
  storePlatformPasskeyCredentialAtIndex,
} from '@/src/lib/passkey-webauthn';
import { signInToExistingWalletWithPlatformPasskey } from '@/src/lib/wallet-auth';
import { getPasskeyStorageKeys, useWalletStore } from '@/src/store/wallet';
import * as SecureStore from 'expo-secure-store';

export type SwitchResult = 'switched' | 'cancelled' | 'not-approved' | 'failed';

const indexOfAccount = (address: string) =>
  useWalletStore.getState().accounts.findIndex((a) => a.smartAccountAddress === address);

/**
 * Asks for any Latch passkey and saves it for `smartAccountAddress`, but only
 * once latch-api has verified its signature and the account itself lists it as
 * a signer. In every other case the saved passkey is left as it was.
 */
export async function switchPasskeyFor(smartAccountAddress: string): Promise<SwitchResult> {
  let chosen;
  try {
    chosen = await signInToExistingWalletWithPlatformPasskey(smartAccountAddress);
  } catch (err) {
    if (isPasskeyCancelled(err)) return 'cancelled';
    const status = (err as { status?: number })?.status;
    // 408 and 429 (timed out, too many tries) say nothing about the passkey.
    const refused = !!status && status >= 400 && status < 500 && status !== 408 && status !== 429;
    return refused ? 'not-approved' : 'failed';
  }

  const { credentialId, keyDataHex } = chosen;
  // Sign-in accepts an account's only signer without comparing ids. This must not.
  if (!keyDataHex.toLowerCase().endsWith(credentialId.toLowerCase())) return 'not-approved';

  // Looked up after the prompt: the list may have changed while it was open.
  const listIndex = indexOfAccount(smartAccountAddress);
  if (listIndex < 0) return 'failed';

  const keys = getPasskeyStorageKeys(listIndex);
  const [oldId, oldKeyData, oldRpId] = await Promise.all([
    SecureStore.getItemAsync(keys.credentialId),
    SecureStore.getItemAsync(keys.keyDataHex),
    SecureStore.getItemAsync(keys.rpId),
  ]);

  try {
    // Same passkey as before, yet this phone couldn't find it: it's on another device.
    if (oldId === credentialId) await rememberPasskeyOnOtherDevice(credentialId);
    await storePlatformPasskeyCredentialAtIndex({ credentialId, keyDataHex }, listIndex, PASSKEY_RP_ID);
    await useWalletStore.getState().setAccountPasskey(listIndex, { credentialId, keyDataHex });
    return 'switched';
  } catch {
    // Never leave half of each passkey saved.
    if (oldId && oldKeyData) {
      await storePlatformPasskeyCredentialAtIndex(
        { credentialId: oldId, keyDataHex: oldKeyData },
        listIndex,
        oldRpId ?? PASSKEY_RP_ID,
      ).catch(() => {});
    }
    return 'failed';
  }
}
