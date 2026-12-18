import { hasHeldSignIn, holdSignIn, saveHeldSignIn } from '../pending-sign-in';

const mockStore = new Map<string, string>();
const mockAppend = jest.fn((..._args: unknown[]) => Promise.resolve());

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn((k: string, v: string) => Promise.resolve(void mockStore.set(k, v))),
  deleteItemAsync: jest.fn((k: string) => Promise.resolve(void mockStore.delete(k))),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { setItem: jest.fn(() => Promise.resolve()) },
}));
jest.mock('@/src/constants/config', () => ({ PASSKEY_RP_ID: 'latch.test' }));
jest.mock('@/src/lib/membership', () => ({ requestDiscoveryAfterRestore: jest.fn() }));
jest.mock('@/src/lib/provision-passkey', () => ({ storePasskeyLabel: jest.fn() }));
jest.mock('@/src/lib/passkey-webauthn', () => ({
  storePlatformPasskeyCredentialAtIndex: jest.fn((c: { credentialId: string }) =>
    Promise.resolve(void mockStore.set('credential', c.credentialId)),
  ),
}));
jest.mock('@/src/store/wallet', () => ({
  SECURE_KEYS: { WALLET_ACCESS_TOKEN: 'access', WALLET_REFRESH_TOKEN: 'refresh' },
  getPasskeyStorageKeys: () => ({}),
  useWalletStore: { getState: () => ({ accounts: [], appendAccount: mockAppend }) },
}));

const signIn = {
  smartAccountAddress: 'CACCOUNT',
  result: {
    tokens: { accessToken: 'a', refreshToken: 'r' },
    keyDataHex: '04',
    credentialId: 'cred',
    network: 'testnet' as const,
  },
};

it('leaves nothing on the phone until the PIN is set, then saves the account', async () => {
  // The ceremony stores its session before handing over.
  mockStore.set('access', 'a');
  mockStore.set('refresh', 'r');

  await holdSignIn(signIn);
  expect(mockStore.size).toBe(0);
  expect(mockAppend).not.toHaveBeenCalled();
  expect(hasHeldSignIn()).toBe(true);

  await saveHeldSignIn();
  expect(Object.fromEntries(mockStore)).toEqual({ access: 'a', refresh: 'r', credential: 'cred' });
  expect(mockAppend).toHaveBeenCalledWith(
    expect.objectContaining({ smartAccountAddress: 'CACCOUNT', credentialId: 'cred' }),
    true,
  );
  expect(hasHeldSignIn()).toBe(false);
});

it('keeps the sign-in so saving can be retried after a failure', async () => {
  await holdSignIn(signIn);
  mockAppend.mockRejectedValueOnce(new Error('storage full'));
  await expect(saveHeldSignIn()).rejects.toThrow('storage full');
  expect(hasHeldSignIn()).toBe(true);
  await saveHeldSignIn();
});

it('refuses to save when there is no sign-in', async () => {
  await expect(saveHeldSignIn()).rejects.toThrow('No sign-in to save');
});
