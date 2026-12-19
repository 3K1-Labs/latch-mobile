import * as LocalAuthentication from 'expo-local-authentication';

/**
 * How this phone will confirm a passkey:
 * - `biometric`: Face ID, Touch ID or a fingerprint is set up.
 * - `screenLock`: no biometrics, so the phone's passcode, PIN or pattern does it.
 * - `none`: the phone has no lock at all, so it can't hold a passkey.
 */
export type PhoneLock = 'biometric' | 'screenLock' | 'none';

export async function getPhoneLock(): Promise<PhoneLock> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  if (level === LocalAuthentication.SecurityLevel.NONE) return 'none';
  if (level === LocalAuthentication.SecurityLevel.SECRET) return 'screenLock';
  return 'biometric';
}
