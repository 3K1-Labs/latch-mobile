import { buildSend, TransactionBuildError } from '@/src/api/transaction-build';

jest.mock('@/src/constants/config', () => ({ getNetworkId: () => 'testnet' }));
jest.mock('@/src/constants/api-host', () => ({ apiBaseUrl: () => 'https://api.test' }));
jest.mock('@/src/api/transaction-relay', () => ({ accessToken: jest.fn(async () => 'token') }));

const realXHR = (global as any).XMLHttpRequest;
afterAll(() => {
  (global as any).XMLHttpRequest = realXHR;
});

// A stand-in XMLHttpRequest that answers every request with one reply.
function replyWith(status: number, body: unknown) {
  (global as any).XMLHttpRequest = class {
    status = status;
    responseText = JSON.stringify(body);
    timeout = 0;
    onload: () => void = () => {};
    onerror: () => void = () => {};
    ontimeout: () => void = () => {};
    open() {}
    setRequestHeader() {}
    send() {
      this.onload();
    }
  };
}

const params = {
  smartAccountAddress: 'C',
  signerType: 'passkey' as const,
  assetId: 'native',
  destination: 'C',
  amount: '1',
} as unknown as Parameters<typeof buildSend>[0];

async function codeFor(status: number, code: string) {
  replyWith(status, { error: { code, message: 'server message' } });
  const err = await buildSend(params).catch((e) => e);
  expect(err).toBeInstanceOf(TransactionBuildError);
  return (err as TransactionBuildError).code;
}

describe('build-send error codes', () => {
  it('reads NETWORK_FEE_TOO_HIGH from the server', async () => {
    expect(await codeFor(503, 'NETWORK_FEE_TOO_HIGH')).toBe('NETWORK_FEE_TOO_HIGH');
  });

  it('keeps INSUFFICIENT_FEE_BALANCE distinct', async () => {
    expect(await codeFor(400, 'INSUFFICIENT_FEE_BALANCE')).toBe('INSUFFICIENT_FEE_BALANCE');
  });

  it('treats a code it does not know as UNKNOWN', async () => {
    expect(await codeFor(503, 'SOMETHING_NEW')).toBe('UNKNOWN');
  });
});
