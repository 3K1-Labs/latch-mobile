import { TransactionBuildError } from '@/src/api/transaction-build';
import { friendlyTxError } from '@/src/lib/tx-errors';

jest.mock('@/src/constants/config', () => ({ getNetworkId: () => 'testnet' }));
jest.mock('@/src/constants/api-host', () => ({ apiBaseUrl: () => 'https://api.test' }));
jest.mock('@/src/api/transaction-relay', () => ({ accessToken: jest.fn() }));
jest.mock('@/src/services/verify-built-auth', () => ({
  BuiltTransactionMismatchError: class extends Error {},
}));

const built = (code: ConstructorParameters<typeof TransactionBuildError>[1], status = 400) =>
  new TransactionBuildError('server message', code, status);

describe('fee error messages', () => {
  it('says fees are high, not that the wallet needs funds, when the fee is too high to price', () => {
    const msg = friendlyTxError(built('NETWORK_FEE_TOO_HIGH', 503));
    expect(msg).toBe('Network fees are unusually high right now. Please try again later.');
    expect(msg).not.toMatch(/add|xlm|usdc/i);
  });

  it('still asks for funds only when the wallet is actually short', () => {
    expect(friendlyTxError(built('INSUFFICIENT_FEE_BALANCE'))).toBe(
      'Add XLM or USDC to pay the network fee.',
    );
  });

  it('never names who pays the fee', () => {
    for (const code of [
      'NETWORK_FEE_TOO_HIGH',
      'BAD_GATEWAY',
      'INSUFFICIENT_FEE_BALANCE',
      'UNKNOWN',
    ] as const) {
      expect(friendlyTxError(built(code))).not.toMatch(/relayer|sponsor|someone|gasless/i);
    }
  });
});
