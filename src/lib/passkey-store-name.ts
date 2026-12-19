import { getPasskeyProviderName } from '@/src/lib/passkey-provider';
import { SECURE_KEYS } from '@/src/store/wallet';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * The phone's built-in passkey store. Only for help text about turning it on:
 * people can pick another password manager, so never say a passkey is here. Use
 * usePasskeyHome for that.
 */
export const PASSKEY_STORE_NAME =
  Platform.OS === 'ios' ? 'iCloud Keychain' : 'Google Password Manager';

/** How the UI names a phone-only (device-only) key's home. */
export const PHONE_ONLY_NAME = 'This phone only';

/** When we can't tell which app saved the passkey. */
export const UNKNOWN_STORE_NAME = 'Your password manager';

/**
 * Where the primary passkey actually lives, or null until that's known. Reads
 * only the stored kind marker and credential id, never key material.
 */
export const usePasskeyHome = (): string | null => {
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const kind = await SecureStore.getItemAsync(SECURE_KEYS.PASSKEY_KIND);
      if (kind === 'local') return PHONE_ONLY_NAME;
      const credentialId = await SecureStore.getItemAsync(SECURE_KEYS.CREDENTIAL_ID);
      return (await getPasskeyProviderName(credentialId)) ?? UNKNOWN_STORE_NAME;
    })()
      .catch(() => UNKNOWN_STORE_NAME)
      .then((name) => {
        if (alive) setHome(name);
      });
    return () => {
      alive = false;
    };
  }, []);
  return home;
};

/** The same, as a line under a title: "In 1Password". */
export const passkeyHomeCaption = (home: string | null): string | undefined => {
  if (!home) return undefined;
  if (home === PHONE_ONLY_NAME) return 'On this phone only';
  return home === UNKNOWN_STORE_NAME ? 'In your password manager' : `In ${home}`;
};
