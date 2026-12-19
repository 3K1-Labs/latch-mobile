import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Which app saved the account's passkey. The OS lets people pick any password
 * manager, so the platform alone can't tell us. The passkey's AAGUID can: it
 * identifies the provider, not the person or the phone.
 */
const STORAGE_KEY = 'latch.passkey-provider.v1';

// From github.com/passkeydeveloper/passkey-authenticator-aaguids. iOS's own
// save sheet calls iCloud Keychain "Passwords".
const PROVIDER_NAMES: Record<string, string> = {
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'Apple Passwords',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'Apple Passwords',
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane',
  '53414d53-554e-4700-0000-000000000000': 'Samsung Pass',
  '50726f74-6f6e-5061-7373-50726f746f6e': 'Proton Pass',
  'b84e4048-15dc-4dd0-8640-f4f60813c8af': 'NordPass',
  '0ea242b4-43c4-4a1b-8b17-dd6d0b6baec6': 'Keeper',
  'b78a0a55-6ef8-d246-a042-ba0f6d55050c': 'LastPass',
  'f3809540-7f14-49c1-a8b3-8f813b225541': 'Enpass',
  'd3452668-01fd-4c12-926c-83a4204853aa': 'Microsoft Password Manager',
  'eaecdef2-1c31-5634-8639-f1cbd9c00a08': 'KeePassDX',
};

/** Only used for display, so a failed write is ignored. */
export async function savePasskeyProvider(credentialId: string, aaguid?: string): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ credentialId, aaguid }));
  } catch {
    // The screens fall back to "Your password manager".
  }
}

/** The provider's name, or null when it isn't known for this passkey. */
export async function getPasskeyProviderName(credentialId: string | null): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw || !credentialId) return null;
    const saved = JSON.parse(raw) as { credentialId?: string; aaguid?: string };
    // Left over from an earlier passkey: says nothing about this one.
    if (saved.credentialId !== credentialId) return null;
    return PROVIDER_NAMES[saved.aaguid ?? ''] ?? null;
  } catch {
    return null;
  }
}
