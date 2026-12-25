import { TransactionBuildError } from '@/src/api/transaction-build';
import { TransactionRelayError } from '@/src/api/transaction-relay';
import {
  describeFeeError,
  notSentMessage,
  SendUnconfirmedError,
  trackSubmit,
} from '../send-outcome';

jest.mock('@/src/api/transaction-relay', () => ({
  TransactionRelayError: class extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));
jest.mock('@/src/api/transaction-build', () => ({
  TransactionBuildError: class extends Error {
    code: string;
    status: number;
    constructor(message: string, code: string, status: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
}));
jest.mock('@/src/lib/tx-errors', () => ({ friendlyTxError: () => 'friendly' }));

const submitFailing = (err: unknown) => trackSubmit(() => Promise.reject(err));

describe('trackSubmit', () => {
  it('passes a successful submit through', async () => {
    await expect(trackSubmit(async () => ({ hash: 'abc' }))).resolves.toEqual({ hash: 'abc' });
  });

  // Every one of these can follow a transfer that went through.
  it.each([
    ['the connection dropped', new Error('Network error')],
    ['the reply timed out', new Error('Transaction submission timed out')],
    ['503, which also means "still settling"', new TransactionRelayError('unavailable', 503)],
    ['a gateway timeout', new TransactionRelayError('', 504)],
    ['a request timeout', new TransactionRelayError('', 408)],
    ['a success with no transaction id', new TransactionRelayError('', 200)],
    ['something unrecognised', 'boom'],
  ])('treats it as unknown when %s', async (_, err) => {
    await expect(submitFailing(err)).rejects.toBeInstanceOf(SendUnconfirmedError);
  });

  it.each([
    ['the server rejected it', new TransactionRelayError('rejected', 400)],
    ['there was no session', new Error('Not authenticated')],
    [
      'the passkey sheet was closed',
      Object.assign(new Error('x'), { cause: { error: 'UserCancelled' } }),
    ],
  ])('keeps the original error when %s', async (_, err) => {
    await expect(submitFailing(err)).rejects.toBe(err);
  });
});

describe('messages', () => {
  it('never says a transfer may go through when it was not submitted', () => {
    expect(notSentMessage(new Error('Request timed out'))).toMatch(/nothing was sent/);
  });

  it('explains a whole-balance send that leaves no fee', () => {
    expect(describeFeeError(new Error('x'), 'XLM', true)).toEqual({
      error: expect.stringMatching(/leaves no XLM/),
      changeAmount: true,
    });
    expect(describeFeeError(new Error('x'), 'XLM', false)).toEqual({
      error: 'friendly',
      changeAmount: false,
    });
    expect(describeFeeError(new Error('x'), 'ABC', true)).toEqual({
      error: 'friendly',
      changeAmount: false,
    });
  });

  it('does not blame the amount when the fee itself is too high', () => {
    const tooHigh = new TransactionBuildError('fees high', 'NETWORK_FEE_TOO_HIGH', 503);
    for (const code of ['XLM', 'USDC']) {
      expect(describeFeeError(tooHigh, code, true)).toEqual({
        error: 'friendly',
        changeAmount: false,
      });
    }
  });
});
