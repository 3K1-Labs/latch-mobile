import * as SecureStore from 'expo-secure-store';

import { switchPasskeyFor } from '../switch-passkey';

const OLD = { id: 'aaaa', keyData: `04${'11'.repeat(64)}aaaa` };
const NEW = { id: 'bbbb', keyData: `04${'22'.repeat(64)}bbbb` };

const mockSignIn = jest.fn();
const mockStore = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockRemember = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockSetAccountPasskey = jest.fn((..._args: unknown[]) => Promise.resolve());
let mockAccounts: { smartAccountAddress: string }[] = [];

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn() }));
jest.mock('@/src/constants/config', () => ({ PASSKEY_RP_ID: 'latch.test' }));
jest.mock('@/src/lib/wallet-auth', () => ({
  signInToExistingWalletWithPlatformPasskey: (...a: unknown[]) => mockSignIn(...a),
}));
jest.mock('@/src/lib/passkey-webauthn', () => ({
  storePlatformPasskeyCredentialAtIndex: (...a: unknown[]) => mockStore(...a),
  rememberPasskeyOnOtherDevice: (...a: unknown[]) => mockRemember(...a),
}));
jest.mock('@/src/store/wallet', () => ({
  getPasskeyStorageKeys: () => ({ credentialId: 'id', keyDataHex: 'keyData', rpId: 'rp' }),
  useWalletStore: {
    getState: () => ({ accounts: mockAccounts, setAccountPasskey: mockSetAccountPasskey }),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAccounts = [{ smartAccountAddress: 'COTHER' }, { smartAccountAddress: 'CMINE' }];
  (SecureStore.getItemAsync as jest.Mock).mockImplementation((key: string) =>
    Promise.resolve({ id: OLD.id, keyData: OLD.keyData, rp: 'latch.test' }[key] ?? null),
  );
});

const choose = (p: { id: string; keyData: string }) =>
  mockSignIn.mockResolvedValue({ credentialId: p.id, keyDataHex: p.keyData });

const expectNothingSaved = () => {
  expect(mockStore).not.toHaveBeenCalled();
  expect(mockSetAccountPasskey).not.toHaveBeenCalled();
};

it('saves an approved passkey for that account only', async () => {
  choose(NEW);
  expect(await switchPasskeyFor('CMINE')).toBe('switched');
  // Any passkey may be offered, so no id is passed.
  expect(mockSignIn).toHaveBeenCalledWith('CMINE');
  const saved = { credentialId: NEW.id, keyDataHex: NEW.keyData };
  expect(mockStore).toHaveBeenCalledWith(saved, 1, 'latch.test');
  expect(mockSetAccountPasskey).toHaveBeenCalledWith(1, saved);
  expect(mockRemember).not.toHaveBeenCalled();
});

it.each([
  ['cancelled', { error: 'UserCancelled' }],
  ['not-approved', Object.assign(new Error('bad signature'), { status: 401 })],
  ['failed', Object.assign(new Error('server'), { status: 503 })],
  ['failed', Object.assign(new Error('too many tries'), { status: 429 })],
  ['failed', new Error('Network error')],
])('changes nothing when the result is %s', async (result, error) => {
  mockSignIn.mockRejectedValue(error);
  expect(await switchPasskeyFor('CMINE')).toBe(result);
  expectNothingSaved();
});

it('refuses when the signer found is not the passkey that was used', async () => {
  mockSignIn.mockResolvedValue({ credentialId: NEW.id, keyDataHex: OLD.keyData });
  expect(await switchPasskeyFor('CMINE')).toBe('not-approved');
  expectNothingSaved();
});

it('saves nothing if the account was removed while the prompt was open', async () => {
  mockSignIn.mockImplementation(async () => {
    mockAccounts = [];
    return { credentialId: NEW.id, keyDataHex: NEW.keyData };
  });
  expect(await switchPasskeyFor('CMINE')).toBe('failed');
  expectNothingSaved();
});

it('remembers that the same passkey is on another device', async () => {
  choose(OLD);
  expect(await switchPasskeyFor('CMINE')).toBe('switched');
  expect(mockRemember).toHaveBeenCalledWith(OLD.id);
});

it('puts the old passkey back if saving fails part way', async () => {
  choose(NEW);
  mockSetAccountPasskey.mockRejectedValueOnce(new Error('disk'));
  expect(await switchPasskeyFor('CMINE')).toBe('failed');
  expect(mockStore).toHaveBeenLastCalledWith(
    { credentialId: OLD.id, keyDataHex: OLD.keyData },
    1,
    'latch.test',
  );
});
