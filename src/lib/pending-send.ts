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

export interface PendingSend<Token extends { sacContractId: string } = { sacContractId: string }>
  extends Approval {
  account: string;
  network: string;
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

function usesApproval(envelopeXdr: string, account: string, nonce: string): boolean {
  const envelope = xdr.TransactionEnvelope.fromXDR(envelopeXdr, 'base64');
  const tx =
    envelope.switch().name === 'envelopeTypeTxFeeBump'
      ? envelope.feeBump().tx().innerTx().v1().tx()
      : envelope.v1().tx();
  return tx.operations().some((op) => {
    if (op.body().switch().name !== 'invokeHostFunction') return false;
    return op
      .body()
      .invokeHostFunctionOp()
      .auth()
      .some((entry) => {
        if (entry.credentials().switch().name !== 'sorobanCredentialsAddress') return false;
        const credentials = entry.credentials().address();
        return (
          Address.fromScAddress(credentials.address()).toString() === account &&
          credentials.nonce().toString() === nonce
        );
      });
  });
}

/**
 * The transaction that used this approval, or null if there isn't one. Throws
 * when the search was incomplete, so "couldn't look" never reads as "not there".
 */
async function findTransaction(rpcUrl: string, send: PendingSend): Promise<string | null> {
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
    if (usesApproval(tx.envelopeXdr, send.account, send.nonce)) return hash;
  }
  if (!(found.latestLedger > send.expiresAt)) throw new Error('Event search is behind');
  return null;
}

/** One look at the network. Null means there is no certain answer yet. */
export async function checkSend(rpcUrl: string, send: PendingSend): Promise<SendResult | null> {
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
  send: PendingSend,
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

const STORAGE_KEY = 'latch.pending-sends.v1';
const keyFor = (account: string, network: string) => `${network}:${account}`;

async function readAll(): Promise<Record<string, PendingSend>> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

export async function getPendingSend<Token extends { sacContractId: string }>(
  account: string,
  network: string,
): Promise<PendingSend<Token> | null> {
  return ((await readAll())[keyFor(account, network)] as PendingSend<Token>) ?? null;
}

export async function savePendingSend(send: PendingSend): Promise<void> {
  const saved = await readAll();
  saved[keyFor(send.account, send.network)] = send;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
}

export async function clearPendingSend(account: string, network: string): Promise<void> {
  const saved = await readAll();
  delete saved[keyFor(account, network)];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
}

export const forgetPendingSends = () => AsyncStorage.removeItem(STORAGE_KEY);
