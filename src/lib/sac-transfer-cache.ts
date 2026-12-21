/**
 * sac-transfer-cache.ts — makes SAC transfer history durable.
 *
 * The Soroban RPC scan in use-stellar-transactions.ts is anchored to the chain
 * tip (`startLedger = latestLedger - SAC_EVENTS_REACH_LEDGERS`), so a transfer
 * is not "in history" — it is "recent enough to still be inside the window".
 * Measured on testnet at 5.01s/ledger, a 6,000-ledger reach is ~8.3 hours.
 *
 * That window cannot be widened: getEvents has no end-ledger parameter, so every
 * call scans from startLedger to the current tip and reaching further back costs
 * more, not the same (mainnet rejects ~12,000 ledgers with "request exceeded
 * processing limit threshold"). Incoming transfers from non-Latch wallets have
 * no other source — Horizon G-address ops and bundler ops never see them — so
 * once they age out of the window they disappear from history for good.
 *
 * So the scan is treated as a discovery mechanism rather than the store: every
 * transfer it observes is persisted here and merged back on later fetches. Seen
 * once, kept.
 *
 * This is a client-side stand-in for an indexer. The real fix is the
 * commented-out wallet-backend GraphQL path atop use-stellar-transactions.ts —
 * a server that indexes events and serves real paginated history.
 *
 * Plain AsyncStorage, not SecureStore: these are public on-chain transfers
 * already visible in any block explorer, nothing sensitive.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ACTIVE_NETWORK, HORIZON_URL } from '@/src/constants/config';
import { getWellKnownTokens } from '@/src/constants/known-tokens';
import type { StellarPayment } from '@/src/hooks/use-stellar-transactions';
import { useDashboardPrefsStore } from '../store/dashboard-prefs';
import { clearReceivedTokens } from './received-tokens';

// v1 rows were saved before tokens were read from the chain, when every
// unknown token was called XLM. They are checked once and moved to v2.
const SAC_TRANSFER_CACHE_KEY = 'latch.sacTransfers.v2';
const LEGACY_CACHE_KEY = 'latch.sacTransfers.v1';
const LEGACY_CHECKS_AT_ONCE = 8;

// Per-account ceiling. The cache only ever accumulates, so without a cap a busy
// account would grow the blob unboundedly and slow every fetch's read/parse.
// Oldest entries are dropped first — they are the ones a widened scan could
// never recover anyway.
const MAX_ENTRIES_PER_ACCOUNT = 200;

type TransferCache = Record<string, StellarPayment[]>;

/**
 * Identity of a payment row. Composite rather than just the tx hash so the legs
 * of a swap (same hash, different assets) survive as separate rows. Shared with
 * the merge in fetchStellarPayments — both sides must agree or a cached row
 * would reappear as a duplicate of its live counterpart.
 */
export function sacPaymentKey(tx: StellarPayment): string {
  return `${tx.transactionHash || tx.id}|${tx.from}|${tx.to}|${tx.assetCode ?? 'XLM'}`;
}

// Contract ids are network-specific, so testnet and mainnet rows must never mix.
// ACTIVE_NETWORK is a live binding reassigned by switchActiveNetwork(), so this
// is read per call, never memoized at module load.
function scopeKey(cAddress: string): string {
  return `${ACTIVE_NETWORK.network}:${cAddress}`;
}

async function readCache(key = SAC_TRANSFER_CACHE_KEY): Promise<TransferCache> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as TransferCache) : {};
  } catch {
    return {};
  }
}

type BalanceChange = {
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  from?: string;
  to?: string;
  amount?: string;
};

/**
 * What a v1 row really moved, from the network's own record of the
 * transaction: the same row relabelled, or null when it moved no Stellar asset
 * (a custom contract's claim). Rejects when the network can't be asked.
 */
async function checkLegacyRow(tx: StellarPayment): Promise<StellarPayment | null> {
  if (!tx.transactionHash) return null;
  const res = await fetch(`${HORIZON_URL}/transactions/${tx.transactionHash}/operations?limit=200`);
  // Gone from the network's history (a testnet reset): nothing left to vouch for it.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon ${res.status}`);
  const body = await res.json();
  const changes: BalanceChange[] = (body?._embedded?.records ?? []).flatMap(
    (op: { asset_balance_changes?: BalanceChange[] }) => op.asset_balance_changes ?? [],
  );
  const match = changes.find(
    (c) => c.from === tx.from && c.to === tx.to && Number(c.amount) === Number(tx.amount),
  );
  if (!match) return null;
  if (match.asset_type === 'native') {
    return { ...tx, assetType: 'native', assetCode: undefined, assetIssuer: undefined };
  }
  return {
    ...tx,
    assetType: match.asset_type ?? 'credit_alphanum4',
    assetCode: match.asset_code,
    assetIssuer: match.asset_issuer,
  };
}

/**
 * This account's v1 rows, each checked against the network. Rows labelled with
 * a token of ours were read from our own list and only need its issuer; every
 * other row is looked up. Rejects if any lookup fails, so it is tried again on
 * the next fetch rather than half done.
 */
async function migrateLegacyRows(scope: string): Promise<StellarPayment[]> {
  const legacy = (await readCache(LEGACY_CACHE_KEY))[scope];
  if (!Array.isArray(legacy) || legacy.length === 0) return [];
  const ours = new Map(getWellKnownTokens().map((t) => [t.code, t.issuer]));
  const checked: (StellarPayment | null)[] = [];
  for (let i = 0; i < legacy.length; i += LEGACY_CHECKS_AT_ONCE) {
    const batch = legacy.slice(i, i + LEGACY_CHECKS_AT_ONCE);
    checked.push(
      ...(await Promise.all(
        batch.map((tx) =>
          tx.assetCode && ours.get(tx.assetCode)
            ? { ...tx, assetIssuer: ours.get(tx.assetCode) }
            : checkLegacyRow(tx),
        ),
      )),
    );
  }
  return checked.filter((tx): tx is StellarPayment => tx !== null);
}

async function forgetLegacyRows(scope: string): Promise<void> {
  try {
    const legacy = await readCache(LEGACY_CACHE_KEY);
    if (!(scope in legacy)) return;
    delete legacy[scope];
    if (Object.keys(legacy).length === 0) await AsyncStorage.removeItem(LEGACY_CACHE_KEY);
    else await AsyncStorage.setItem(LEGACY_CACHE_KEY, JSON.stringify(legacy));
  } catch {
    // best-effort: the rows are simply checked again next time
  }
}

/**
 * Merges a completed scan's transfers into the stored set and returns everything
 * known for this account, newest first.
 *
 * Call this ONLY with the result of a scan that actually succeeded — a failed
 * fetch that resolved to an empty array must never be treated as evidence, or
 * the cache stops growing exactly when it is needed most.
 *
 * Never throws: a storage failure degrades to "no durable history", which is the
 * pre-existing behaviour, and must not fail the surrounding fetch.
 */
export async function rememberSacTransfers(
  cAddress: string,
  fresh: StellarPayment[],
): Promise<StellarPayment[]> {
  const scope = scopeKey(cAddress);
  const cache = await readCache();
  let stored = Array.isArray(cache[scope]) ? cache[scope] : null;
  let migrated = false;
  if (!stored) {
    try {
      stored = await migrateLegacyRows(scope);
      migrated = true;
    } catch {
      // The network couldn't be asked. Leave the old rows unshown and unmoved,
      // and try again next time: showing them unchecked is how spam passed as XLM.
      return [...fresh].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }
  }

  // Fresh first so a re-observed transfer keeps the live copy — a stored row
  // could have been written by an older mapping of the same event.
  const seen = new Set<string>();
  const merged = [...fresh, ...stored]
    .filter((tx) => {
      const key = sacPaymentKey(tx);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, MAX_ENTRIES_PER_ACCOUNT);

  try {
    await AsyncStorage.setItem(
      SAC_TRANSFER_CACHE_KEY,
      JSON.stringify({ ...cache, [scope]: merged }),
    );
    if (migrated) await forgetLegacyRows(scope);
  } catch {
    // best-effort — the merged list is still returned, it just won't outlive
    // this session
  }

  return merged;
}

/** Full wipe — used on logout / account removal alongside the SecureStore keys. */
export async function clearSacTransferCache(): Promise<void> {
  await clearReceivedTokens();
  // Which tokens to show is the last wallet's choice, not the next one's.
  useDashboardPrefsStore.getState().forgetTokenVisibility();
  try {
    await AsyncStorage.multiRemove([SAC_TRANSFER_CACHE_KEY, LEGACY_CACHE_KEY]);
  } catch {
    // best-effort
  }
}
