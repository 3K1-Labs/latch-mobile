import { SECURE_KEYS } from '@/src/store/wallet';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Where the OS saves a synced passkey, in the platform's own words. Copy that
 * tells users where their passkey lives should name the store they will
 * actually see in Settings (latch-mobile#95).
 */
export const PASSKEY_STORE_NAME =
  Platform.OS === 'ios' ? 'iCloud Keychain' : 'Google Password Manager';

/** How the UI names a phone-only (device-only) key's home. */
export const PHONE_ONLY_NAME = 'This phone only';

/**
 * Where the primary passkey actually lives: the synced store, or this phone
 * only when the user chose a device-only key. Reads only the stored kind
 * marker ('platform' | 'local'), never key material.
 */
export const usePasskeyHome = (): string => {
  const [home, setHome] = useState(PASSKEY_STORE_NAME);
  useEffect(() => {
    let alive = true;
    SecureStore.getItemAsync(SECURE_KEYS.PASSKEY_KIND)
      .then((kind) => {
        if (alive && kind === 'local') setHome(PHONE_ONLY_NAME);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return home;
};
