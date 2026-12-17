// Resolving who signs for a shared wallet must not change the active account:
// a retry after a failed shared-wallet send would spend from the personal one.

import { getMySignerKeyForWallet, pickSignerForWallet } from '../cosign-packet-flow';

const mockFetchRule = jest.fn();
const mockSwitchAccount = jest.fn();
const mockState = {
  accounts: [
    { index: 0, gAddress: 'GA', publicKeyHex: 'aa', smartAccountAddress: 'C1' },
    { index: 1, gAddress: 'GB', publicKeyHex: 'bb', smartAccountAddress: 'C2' },
    { index: -1, gAddress: '', isMultisig: true, smartAccountAddress: 'CSHARED' },
  ],
  activeAccountIndex: 2,
  switchAccount: mockSwitchAccount,
};

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn() }));
jest.mock('@/src/api/account-admin', () => ({
  fetchDefaultContextRule: () => mockFetchRule(),
  fetchRuleThreshold: jest.fn(),
}));
jest.mock('@/src/constants/config', () => ({}));
jest.mock('@/src/lib/cosign-packet', () => ({}));
jest.mock('@/src/lib/multisig-send', () => ({}));
jest.mock('@/src/store/wallet', () => ({
  getPasskeyStorageKeys: jest.fn(),
  useWalletStore: { getState: () => mockState },
}));

describe('pickSignerForWallet', () => {
  beforeEach(() => {
    mockState.activeAccountIndex = 2;
    mockFetchRule.mockResolvedValue({ signers: [{ keyDataHex: 'BB' }] });
  });

  it('finds the registered signer without switching the active account', async () => {
    expect((await pickSignerForWallet('CSHARED')).listIndex).toBe(1);
    expect(await getMySignerKeyForWallet('CSHARED')).toBe('bb');
    expect(mockSwitchAccount).not.toHaveBeenCalled();
  });

  it('prefers the active account when it is registered', async () => {
    mockState.activeAccountIndex = 1;
    mockFetchRule.mockResolvedValue({ signers: [{ keyDataHex: 'aa' }, { keyDataHex: 'bb' }] });
    expect((await pickSignerForWallet('CSHARED')).listIndex).toBe(1);
  });

  it('throws when no local account is registered', async () => {
    mockFetchRule.mockResolvedValue({ signers: [{ keyDataHex: 'cc' }] });
    await expect(pickSignerForWallet('CSHARED')).rejects.toThrow('No account on this device');
  });
});
