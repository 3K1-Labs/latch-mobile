/**
 * network-fee.ts — tells the network fee apart from the payments it rides with.
 *
 * The wallet pays its own fee: every send or swap also transfers a little to the
 * fee contract, which looks just like a payment to a stranger. That contract
 * announces each charge with a `fee_collected` event, so fees are recognised by
 * that record and never guessed from their size.
 */
import { Address, scValToNative, xdr } from '@stellar/stellar-sdk';

import { sorobanCall } from '@/src/api/soroban-rpc';
import type { NetworkFee } from '@/src/api/transaction-build';
import type { StellarPayment } from '@/src/hooks/use-stellar-transactions';

export const FEE_EVENT = 'fee_collected';

/**
 * Any contract can emit an event with this name, so a larger amount always stays
 * visible as a payment. Same limit as the most we sign for (verify-built-auth).
 */
const MOST_A_FEE_CAN_BE = 5;
const FEE_CODES = ['XLM', 'USDC'];

const decode = (b64: string) => xdr.ScVal.fromXDR(b64, 'base64');

export interface CollectedFee {
  payer: string;
  token: string;
  amountRaw: bigint;
}

function readFee(topics: xdr.ScVal[], value: xdr.ScVal): CollectedFee | null {
  if (topics.length < 2 || scValToNative(topics[0]) !== FEE_EVENT) return null;
  const data = scValToNative(value);
  if (typeof data?.amount !== 'bigint' || typeof data?.token !== 'string') return null;
  return {
    payer: Address.fromScVal(topics[1]).toString(),
    token: data.token,
    amountRaw: data.amount,
  };
}

/** Reads a getEvents entry; null for anything that isn't a fee charge. */
export function parseFeeEvent(topics: string[], value: string): CollectedFee | null {
  try {
    return readFee(topics.map(decode), decode(value));
  } catch {
    return null;
  }
}

/** Raw 7-decimal units → "0.0034996". */
export function formatFeeAmount(raw: bigint): string {
  const digits = raw.toString().padStart(8, '0');
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, '');
}

/**
 * One row per action: the fee is taken out of the list and carried on the payment
 * it belongs to. A fee with no payment beside it (a settings change) stays, marked.
 */
export function foldNetworkFees(
  payments: StellarPayment[],
  account: string,
  feeContracts: ReadonlySet<string>,
): StellarPayment[] {
  const isFee = (p: StellarPayment) =>
    !!p.transactionHash &&
    p.from === account &&
    feeContracts.has(p.to) &&
    FEE_CODES.includes(p.assetCode ?? 'XLM') &&
    Number(p.amount) <= MOST_A_FEE_CAN_BE;

  const fees = new Map<string, StellarPayment>();
  const withPayment = new Set<string>();
  for (const p of payments) {
    if (isFee(p)) fees.set(p.transactionHash, p);
    else withPayment.add(p.transactionHash);
  }

  return payments.flatMap((p): StellarPayment[] => {
    const fee = fees.get(p.transactionHash);
    if (!fee) return [{ ...p, isNetworkFee: false }];
    const networkFee = { amount: fee.amount, code: fee.assetCode ?? 'XLM' };
    if (!isFee(p)) return [{ ...p, isNetworkFee: false, networkFee }];
    return withPayment.has(p.transactionHash) ? [] : [{ ...p, isNetworkFee: true, networkFee }];
  });
}

/**
 * What a confirmed transaction actually charged, in place of the most it could
 * have. Null when it can't be read, or doesn't fit what the user approved.
 */
export async function fetchChargedFee(
  rpcUrl: string,
  hash: string,
  account: string,
  approved: NetworkFee,
  { attempts = 5, intervalMs = 1500 }: { attempts?: number; intervalMs?: number } = {},
): Promise<string | null> {
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, intervalMs));
    const tx = await sorobanCall(rpcUrl, 'getTransaction', { hash }).catch(() => null);
    if (tx?.status !== 'SUCCESS') continue;
    const events: string[] = (tx.events?.contractEventsXdr ?? []).flat();
    for (const encoded of events) {
      const fee = readContractEvent(encoded);
      if (
        fee?.payer === account &&
        fee.token === approved.token &&
        fee.amountRaw <= BigInt(approved.maxAmountRaw)
      ) {
        return formatFeeAmount(fee.amountRaw);
      }
    }
    return null;
  }
  return null;
}

function readContractEvent(encoded: string): CollectedFee | null {
  try {
    const body = xdr.ContractEvent.fromXDR(encoded, 'base64').body().v0();
    return readFee(body.topics(), body.data());
  } catch {
    return null;
  }
}
