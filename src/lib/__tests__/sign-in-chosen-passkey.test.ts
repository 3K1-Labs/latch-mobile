import { signInToExistingWalletWithPlatformPasskey } from '../wallet-auth';

const mockSign = jest.fn();

jest.mock('expo-secure-store', () => ({}));
jest.mock('@/src/constants/config', () => ({ PASSKEY_RP_ID: 'latch.test' }));
jest.mock('../platform-passkey', () => ({
  signWithPlatformPasskey: (...args: unknown[]) => mockSign(...args),
}));
jest.mock('../account-network', () => ({ findDeployedNetwork: async () => 'testnet' }));
jest.mock('../passkey-webauthn', () => ({}));
jest.mock('../seed-wallet', () => ({}));
jest.mock('@/src/store/wallet', () => ({ SECURE_KEYS: {}, useWalletStore: {} }));
jest.mock('@/src/constants/api-host', () => ({ apiBaseUrl: () => 'https://api.test' }));

// Only the challenge is answered: the ceremony is as far as this test goes.
class MockXHR {
  status = 200;
  responseText = JSON.stringify({ data: { nonce: 'AQID' } });
  onload?: () => void;
  open() {}
  setRequestHeader() {}
  send() {
    this.onload?.();
  }
}

it('asks only for the passkey the person already chose', async () => {
  (global as any).XMLHttpRequest = MockXHR;
  mockSign.mockRejectedValue(new Error('stop here'));

  await expect(signInToExistingWalletWithPlatformPasskey('CABC', 'a1b2')).rejects.toThrow(
    'stop here',
  );

  expect(mockSign).toHaveBeenCalledWith(expect.objectContaining({ allowCredentialIdHex: 'a1b2' }));
});
