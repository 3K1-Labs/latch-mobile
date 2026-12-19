import { SECURE_KEYS } from '@/src/store/wallet';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

/**
 * The Latch PIN is optional. Without one, the phone's own lock opens the app:
 * Face ID or fingerprint, with the phone's passcode as the fallback.
 */

/** A failed read counts as having a PIN, so it never swaps a PIN for the phone's lock. */
export async function hasAppPin(): Promise<boolean> {
  try {
    return !!(await SecureStore.getItemAsync(SECURE_KEYS.PIN));
  } catch {
    return true;
  }
}

/**
 * Asks for Face ID, a fingerprint or the phone's passcode. Only for people with
 * no Latch PIN: the phone's passcode must never stand in for one. A phone with
 * no lock, a cancelled prompt and an error all count as no.
 */
export async function confirmWithPhoneLock(promptMessage: string): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      disableDeviceFallback: false,
      cancelLabel: 'Cancel',
    });
    return result.success;
  } catch {
    return false;
  }
}
