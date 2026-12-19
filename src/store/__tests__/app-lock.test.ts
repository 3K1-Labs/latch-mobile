import * as SecureStore from 'expo-secure-store';

import { canShowWhileLocked, hydrateAppLock, useAppLockStore } from '../app-lock';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn() }));
jest.mock('@/src/store/wallet', () => ({ SECURE_KEYS: { SMART_ACCOUNT: 'latch_smart_account' } }));

const getItem = SecureStore.getItemAsync as jest.Mock;
const state = () => useAppLockStore.getState();

beforeEach(() => state().lock());

describe('app lock', () => {
  it('starts locked when there is an account', async () => {
    getItem.mockResolvedValue('CACCOUNT');
    await hydrateAppLock();
    expect(state().locked).toBe(true);
  });

  it('starts unlocked when there is no account', async () => {
    getItem.mockResolvedValue(null);
    await hydrateAppLock();
    expect(state().locked).toBe(false);
  });

  it('stays locked when storage cannot be read', async () => {
    getItem.mockRejectedValue(new Error('keychain'));
    await hydrateAppLock();
    expect(state().locked).toBe(true);
  });

  it('shows only the splash and the unlock screen while locked', () => {
    expect(canShowWhileLocked('index')).toBe(true);
    expect(canShowWhileLocked('(auth)/biometric', { mode: 'unlock' })).toBe(true);
    // Without the mode this is the passkey setup screen.
    expect(canShowWhileLocked('(auth)/biometric')).toBe(false);
    for (const name of ['(onboarding)/set-pin', '(tabs)', 'settings', 'wc-session-request']) {
      expect(canShowWhileLocked(name, { mode: 'unlock' })).toBe(false);
    }
  });

  it('remembers a dApp request but not other blocked pages', () => {
    state().noteBlocked('wc-session-request');
    state().noteBlocked('(onboarding)/set-pin');
    expect(state().resume).toBe('wc-session-request');
    state().unlock();
    expect(state().resume).toBeNull();
  });
});
