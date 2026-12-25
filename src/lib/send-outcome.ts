/**
 * send-outcome.ts — what actually happened to a transfer once it was handed to
 * the server.
 *
 * The distinction that matters is "definitely not sent" against "can't tell".
 * Offering Try again for the second can pay someone twice, because every
 * attempt builds and signs a new transaction. pending-send.ts then finds out.
 */
import { TransactionBuildError } from '@/src/api/transaction-build';
import { TransactionRelayError } from '@/src/api/transaction-relay';
import { findPasskeyMissing, isPasskeyCancelled } from '@/src/lib/passkey-failure';
import { friendlyTxError } from '@/src/lib/tx-errors';

/** The transfer was handed over, but nothing came back to say whether it landed. */
export class SendUnconfirmedError extends Error {
  constructor(cause: unknown) {
    super(`Submitted, outcome unknown: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'SendUnconfirmedError';
    this.cause = cause;
  }
}

/**
 * True only when the submit call certainly moved no money. A 5xx is not proof:
 * latch-api answers 503 both when it couldn't submit and when the transfer is
 * still settling. Anything unrecognised counts as unknown.
 */
function certainlyNotSent(err: unknown): boolean {
  if (err instanceof TransactionRelayError) {
    return err.status >= 400 && err.status < 500 && err.status !== 408;
  }
  // Both happen while getting a session, before the request is made.
  if (isPasskeyCancelled(err) || findPasskeyMissing(err)) return true;
  return err instanceof Error && err.message === 'Not authenticated';
}

/** Runs the submit call, turning an unclear failure into SendUnconfirmedError. */
export async function trackSubmit<T>(submit: () => Promise<T>): Promise<T> {
  try {
    return await submit();
  } catch (err) {
    if (certainlyNotSent(err)) throw err;
    throw new SendUnconfirmedError(err);
  }
}

const isConnectionError = (err: unknown) =>
  err instanceof Error && /network error|network request failed|timed out/i.test(err.message);

/** For failures before submitting. friendlyTxError's "may still go through" is wrong there. */
export function notSentMessage(err: unknown): string {
  if (isConnectionError(err)) {
    return 'We couldn’t connect, so nothing was sent. Check your internet and try again.';
  }
  return friendlyTxError(err);
}

/** Why the network fee couldn't be worked out. `leavesNothing`: the amount is the whole balance. */
export function describeFeeError(
  err: unknown,
  code: string,
  leavesNothing: boolean,
): { error: string; changeAmount: boolean } {
  if (isConnectionError(err)) {
    return {
      error: 'We couldn’t connect. Check your internet and try again.',
      changeAmount: false,
    };
  }
  // The server says the fee itself is too high: lowering the amount won't help.
  if (err instanceof TransactionBuildError && err.code === 'NETWORK_FEE_TOO_HIGH') {
    return { error: friendlyTxError(err), changeAmount: false };
  }
  if (leavesNothing && (code === 'XLM' || code === 'USDC')) {
    return {
      error: `This leaves no ${code} for the network fee. Tap Max to send the most you can.`,
      changeAmount: true,
    };
  }
  return { error: friendlyTxError(err), changeAmount: false };
}
