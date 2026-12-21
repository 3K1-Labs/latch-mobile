/**
 * received-tokens.ts — finds every Stellar asset an account has been sent.
 *
 * The network can report a balance for a token you name, but can't list the
 * tokens a contract address holds. So incoming transfers are scanned instead and
 * the assets they moved are remembered. The network keeps about 7 days of
 * events: the first scan covers all of it, later ones only what is new.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Address, xdr } from '@stellar/stellar-sdk';

import { ACTIVE_NETWORK } from '../constants/config';
import type { TokenConfig } from '../constants/known-tokens';
import { sorobanRpc, xdrBase64 } from './soroban-rpc';
import { identifyTokens } from './token-identity';

const KEY_PREFIX = 'latch.receivedTokens.v1:';

// Same reach as the history scan, which is sized to mainnet's processing limit.
const CHUNK_LEDGERS = 6_000;
const MIN_CHUNK_LEDGERS = 500;
const EVENTS_PER_CALL = 1_000;

interface Stored {
  tokens: TokenConfig[];
  /** Last ledger already searched. */
  scannedTo: number;
}

// Network-specific, so read per call: ACTIVE_NETWORK changes on a live switch.
const storageKey = (cAddress: string) => `${KEY_PREFIX}${ACTIVE_NETWORK.network}:${cAddress}`;

async function read(key: string): Promise<Stored> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(key)) ?? '');
    if (Array.isArray(parsed?.tokens) && Number.isFinite(parsed.scannedTo)) return parsed;
  } catch {
    // nothing stored, or unreadable: start over
  }
  return { tokens: [], scannedTo: 0 };
}

/** What earlier scans found, without asking the network. */
export async function readReceivedTokens(cAddress: string): Promise<TokenConfig[]> {
  return (await read(storageKey(cAddress))).tokens;
}

/** Forgets every account's received tokens, on log out. */
export async function clearReceivedTokens(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(KEY_PREFIX)));
  } catch {
    // best-effort
  }
}

function incomingFilter(cAddress: string) {
  const symbol = (s: string) => xdrBase64(xdr.ScVal.scvSymbol(s));
  const me = xdrBase64(new Address(cAddress).toScVal());
  // A payment straight from the issuer is recorded as a mint, not a transfer.
  return {
    type: 'contract',
    topics: [
      [symbol('transfer'), '*', me, '*'],
      [symbol('transfer'), '*', me],
      [symbol('mint'), me, '*'],
      [symbol('mint'), '*', me, '*'],
    ],
  };
}

/** Scans for anything received since the last scan and returns the full list. */
export async function findReceivedTokens(cAddress: string): Promise<TokenConfig[]> {
  const key = storageKey(cAddress);
  const stored = await read(key);

  const health = (await sorobanRpc('getHealth', {}))?.result;
  if (!health?.latestLedger) throw new Error('getHealth returned no ledger');
  const latest: number = health.latestLedger;
  const oldest: number = health.oldestLedger ?? Math.max(1, latest - CHUNK_LEDGERS);

  const filters = [incomingFilter(cAddress)];
  let { tokens, scannedTo } = stored;
  let chunk = CHUNK_LEDGERS;
  // The oldest ledgers are dropped while we read, so stay just clear of them.
  let start = Math.max(scannedTo + 1, oldest + 20);

  while (start <= latest) {
    const end = Math.min(start + chunk, latest + 1); // exclusive
    const first = await sorobanRpc('getEvents', {
      startLedger: start,
      endLedger: end,
      filters,
      pagination: { limit: EVENTS_PER_CALL },
    });
    if (first?.error || !first?.result) {
      if (chunk <= MIN_CHUNK_LEDGERS) {
        throw new Error(`getEvents: ${first?.error?.message ?? 'no result'}`);
      }
      chunk = Math.max(MIN_CHUNK_LEDGERS, Math.floor(chunk / 2));
      continue;
    }

    // A full page means there may be more in this range: follow the RPC's cursor
    // to the end of it, so no ledger is ever skipped however busy it was. The RPC
    // won't take a range with a cursor, so stop at the first event past it.
    const contractIds = new Set<string>();
    let page = first.result;
    for (;;) {
      const events: { contractId: string; ledger: number }[] = page.events ?? [];
      const inRange = events.filter((e) => e.ledger < end);
      for (const e of inRange) contractIds.add(e.contractId);
      if (events.length < EVENTS_PER_CALL || inRange.length < events.length || !page.cursor) break;
      const next = await sorobanRpc('getEvents', {
        filters,
        pagination: { cursor: page.cursor, limit: EVENTS_PER_CALL },
      });
      if (next?.error || !next?.result) {
        throw new Error(`getEvents: ${next?.error?.message ?? 'no result'}`);
      }
      page = next.result;
    }

    const identities = await identifyTokens([...contractIds]);
    for (const [sacContractId, { code, issuer, custom }] of identities) {
      if (custom || !issuer || tokens.some((t) => t.sacContractId === sacContractId)) continue;
      tokens = [...tokens, { code, issuer, sacContractId, name: code }];
    }
    scannedTo = end - 1;
    start = end;
    // Saved as it goes, so an interrupted first scan picks up where it stopped.
    await AsyncStorage.setItem(key, JSON.stringify({ tokens, scannedTo })).catch(() => {});
  }
  return tokens;
}
