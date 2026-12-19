import { confirmWithPhoneLock, hasAppPin } from '@/src/lib/app-pin';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

jest.mock('@/src/store/wallet', () => ({ SECURE_KEYS: { PIN: 'latch_pin' } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn() }));
jest.mock('expo-local-authentication', () => ({ authenticateAsync: jest.fn() }));

const getItem = jest.mocked(SecureStore.getItemAsync);
const authenticate = jest.mocked(LocalAuthentication.authenticateAsync);

describe('hasAppPin', () => {
  it('follows what is stored', async () => {
    getItem.mockResolvedValue('hash');
    expect(await hasAppPin()).toBe(true);
    getItem.mockResolvedValue(null);
    expect(await hasAppPin()).toBe(false);
  });

  it('keeps asking for the PIN when the read fails', async () => {
    getItem.mockRejectedValue(new Error('keychain unavailable'));
    expect(await hasAppPin()).toBe(true);
  });
});

describe('confirmWithPhoneLock', () => {
  it('passes only when the phone says so', async () => {
    authenticate.mockResolvedValue({ success: true });
    expect(await confirmWithPhoneLock('Unlock')).toBe(true);
    authenticate.mockResolvedValue({ success: false, error: 'user_cancel' });
    expect(await confirmWithPhoneLock('Unlock')).toBe(false);
  });

  it('fails when the prompt errors', async () => {
    authenticate.mockRejectedValue(new Error('no activity'));
    expect(await confirmWithPhoneLock('Unlock')).toBe(false);
  });
});
