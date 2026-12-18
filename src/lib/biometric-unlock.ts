import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The "Unlock with Face ID" choice from the PIN step (onboarding v2,
 * latch-mobile#95). Only an explicit 'false' turns biometric unlock off:
 * installs from before this choice existed have no value, or 'true', and keep
 * the behaviour they had — biometric unlock whenever the device supports it.
 *
 * Turning it off only removes a shortcut: the PIN is still required.
 */
export const BIOMETRIC_ENABLED_KEY = 'latch_biometric_enabled';

export const saveBiometricUnlockChoice = (on: boolean) =>
  AsyncStorage.setItem(BIOMETRIC_ENABLED_KEY, on ? 'true' : 'false');

export const isBiometricUnlockTurnedOff = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(BIOMETRIC_ENABLED_KEY)) === 'false';
  } catch {
    return false;
  }
};
