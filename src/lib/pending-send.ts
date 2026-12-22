/**
 * pending-send.ts — finds out for certain whether a payment went through when
 * the server never gave a clear answer.
 *
 * Every approval carries a one-time code (the auth entry's nonce) and a ledger
 * it expires at. The network records the code in the same step that moves the
 * money, so:
 *  - code recorded: it was sent.
 *  - approval expired, with no code and no transaction using it: it was not
 *    sent, and never can be.
 * Anything else, including a failed lookup, is not an answer yet.
 *
 * The payment is saved before it is submitted, so closing the app can't lose it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Address, xdr } from '@stellar/stellar-sdk';

import { ledgerKeyToBase64, sorobanCall, toBase64 } from '@/src/api/soroban-rpc';
import type { NetworkFee } from '@/src/api/transaction-build';

export interface Approval {
  /** The auth entry's nonce, as a decimal string. */
  nonce: string;
  /** Last ledger the approval can be used in. */
  expiresAt: number;
  networkFee: NetworkFee;
}

/** What the network check needs. pending-swap.ts adds a swap's own details. */
export interface PendingTx extends Approval {
  account: string;
  network: string;
  /** The token leaving the account. */
  token: { sacContractId: string };
}

export interface PendingSend<
  Token extends { sacContractId: string } = { sacContractId: string },
> extends PendingTx {
  token: Token;
  recipient: { address: string; label?: string };
  amount: string;
}

export type SendResult =
  | { outcome: 'sent'; hash?: string }
  | { outcome: 'not-sent' }
  /** Older than the network's records, so there is nothing left to check. */
  | { outcome: 'too-old' };

/** Reads the one-time code from the entry being signed, not from what the server says about it. */
export function readApproval(
  entry: xdr.SorobanAuthorizationEntry,
  networkFee: NetworkFee,
): Approval {
  const credentials = entry.credentials().address();
  return {
    nonce: credentials.nonce().toString(),
    expiresAt: credentials.signatureExpirationLedger(),
    networkFee,
  };
}

// ─── Checking the network ────────────────────────────────────────────────────

/** Approvals last 60 ledgers. Looking back an hour leaves plenty of room. */
const LOOK_BACK_LEDGERS = 720;
const MAX_EVENTS = 200;

const encode = (value: xdr.ScVal) => toBase64(new Uint8Array(value.toXDR()));

function nonceKey(account: string, nonce: string): string {
  return ledgerKeyToBase64(
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(account).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyNonce(
          new xdr.ScNonceKey({ nonce: xdr.Int64.fromString(nonce) }),
        ),
        durability: xdr.ContractDataDurability.temporary(),
      }),
    ),
  );
}

const toBinary = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

/**
 * Looks for the approval's exact bytes (account, one-time code, expiry) rather
 * than decoding the whole transaction. The network adds value types before the
 * SDK knows them: SDK 15 can't decode a swap at all, and one swap in the
 * account's history would leave the answer stuck.
 */
function usesApproval(envelopeXdr: string, { account, nonce, expiresAt }: PendingTx): boolean {
  if (!envelopeXdr) throw new Error('Transaction unavailable');
  const approval = [
    new Address(account).toScAddress().toXDR(),
    xdr.Int64.fromString(nonce).toXDR(),
    xdr.ScVal.scvU32(expiresAt).toXDR().subarray(4), // after the type tag
  ];
  return atob(envelopeXdr).includes(approval.map(toBinary).join(''));
}

/**
 * The transaction that used this approval, or null if there isn't one. Throws
 * when the search was incomplete, so "couldn't look" never reads as "not there".
 */
async function findTransaction(rpcUrl: string, send: PendingTx): Promise<string | null> {
  const from = encode(new Address(send.account).toScVal());
  const transfer = [encode(xdr.ScVal.scvSymbol('transfer')), from, '*'];
  const found = await sorobanCall(rpcUrl, 'getEvents', {
    startLedger: send.expiresAt - LOOK_BACK_LEDGERS,
    endLedger: send.expiresAt + 1,
    filters: [
      {
        type: 'contract',
        // The fee moves in the same transaction, so its token finds it too.
        contractIds: [...new Set([send.token.sacContractId, send.networkFee.token])],
        topics: [[...transfer, '*'], transfer],
      },
    ],
    pagination: { limit: MAX_EVENTS },
  });
  if (!Array.isArray(found?.events) || found.events.length >= MAX_EVENTS) {
    throw new Error('Incomplete event search');
  }

  const hashes = new Set<string>(found.events.map((event: { txHash: string }) => event.txHash));
  for (const hash of hashes) {
    const tx = await sorobanCall(rpcUrl, 'getTransaction', { hash });
    if (tx?.status !== 'SUCCESS') throw new Error('Transaction unavailable');
    if (usesApproval(tx.envelopeXdr, send)) return hash;
  }
  if (!(found.latestLedger > send.expiresAt)) throw new Error('Event search is behind');
  return null;
}

/** One look at the network. Null means there is no certain answer yet. */
export async function checkSend(rpcUrl: string, send: PendingTx): Promise<SendResult | null> {
  const recorded = await sorobanCall(rpcUrl, 'getLedgerEntries', {
    keys: [nonceKey(send.account, send.nonce)],
  });
  if (!Array.isArray(recorded?.entries)) return null;
  if (recorded.entries.length > 0) {
    // Certain already; the transaction is only for the receipt.
    const hash = await findTransaction(rpcUrl, send).catch(() => null);
    return { outcome: 'sent', hash: hash ?? undefined };
  }
  if (!(recorded.latestLedger > send.expiresAt)) return null;

  // The code's own record is cleared after a while, so its absence alone isn't
  // proof. The payment must be missing from the transactions too.
  const { oldestLedger } = await sorobanCall(rpcUrl, 'getHealth', {});
  if (typeof oldestLedger !== 'number') return null;
  if (send.expiresAt - LOOK_BACK_LEDGERS < oldestLedger) return { outcome: 'too-old' };
  const hash = await findTransaction(rpcUrl, send);
  return hash ? { outcome: 'sent', hash } : { outcome: 'not-sent' };
}

/** Keeps looking until the answer is certain. Null only when cancelled. */
export async function settleSend(
  rpcUrl: string,
  send: PendingTx,
  {
    intervalMs = 3000,
    isCancelled = () => false,
  }: { intervalMs?: number; isCancelled?: () => boolean } = {},
): Promise<SendResult | null> {
  while (!isCancelled()) {
    const result = await checkSend(rpcUrl, send).catch(() => null);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return null;
}

// ─── Remembering it ──────────────────────────────────────────────────────────

/** One unfinished transaction per account and network, kept on the phone. */
export function pendingStore<T extends PendingTx>(savedUnder: string) {
  const keyFor = (account: string, network: string) => `${network}:${account}`;
  const readAll = async (): Promise<Record<string, T>> => {
    try {
      const saved = JSON.parse((await AsyncStorage.getItem(savedUnder)) ?? '{}');
      return saved && typeof saved === 'object' ? saved : {};
    } catch {
      return {};
    }
  };
  return {
    get: async (account: string, network: string): Promise<T | null> =>
      (await readAll())[keyFor(account, network)] ?? null,
    save: async (tx: T): Promise<void> => {
      const saved = await readAll();
      saved[keyFor(tx.account, tx.network)] = tx;
      await AsyncStorage.setItem(savedUnder, JSON.stringify(saved));
    },
    clear: async (account: string, network: string): Promise<void> => {
      const saved = await readAll();
      delete saved[keyFor(account, network)];
      await AsyncStorage.setItem(savedUnder, JSON.stringify(saved));
    },
    forget: () => AsyncStorage.removeItem(savedUnder),
  };
}

const sends = pendingStore<PendingSend>('latch.pending-sends.v1');

export const getPendingSend = async <Token extends { sacContractId: string }>(
  account: string,
  network: string,
) => (await sends.get(account, network)) as PendingSend<Token> | null;
export const savePendingSend = sends.save;
export const clearPendingSend = sends.clear;
export const forgetPendingSends = sends.forget;
