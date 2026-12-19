import { getPhoneLock } from '@/src/lib/phone-lock';
import * as LocalAuthentication from 'expo-local-authentication';

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: jest.fn(),
}));

const { SecurityLevel } = LocalAuthentication;

describe('getPhoneLock', () => {
  it.each([
    [SecurityLevel.NONE, 'none'],
    [SecurityLevel.SECRET, 'screenLock'],
    [SecurityLevel.BIOMETRIC_WEAK, 'biometric'],
    [SecurityLevel.BIOMETRIC_STRONG, 'biometric'],
  ])('maps security level %s to %s', async (level, expected) => {
    jest.mocked(LocalAuthentication.getEnrolledLevelAsync).mockResolvedValue(level);
    expect(await getPhoneLock()).toBe(expected);
  });
});
