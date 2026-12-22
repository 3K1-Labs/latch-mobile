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
import { tokenContractId } from './token-trust';

// v1 rows were saved before tokens were read from the chain, when every
// unknown token was called XLM. They stay unshown until checked in the
// background, and only a clear answer moves or drops one (see checkOlderRows).
const SAC_TRANSFER_CACHE_KEY = 'latch.sacTransfers.v2';
const LEGACY_CACHE_KEY = 'latch.sacTransfers.v1';
const LEGACY_CHECKS_AT_ONCE = 4;
const LEGACY_CHECK_TIMEOUT_MS = 10_000;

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
 *
 * The token is its contract, not its code: two tokens can share a code, and a
 * copy must never stand in for the real one. A row from Horizon has the issuer
 * instead, which gives the same contract.
 */
export function sacPaymentKey(tx: StellarPayment): string {
  const token =
    tx.assetType === 'native' || !tx.assetCode
      ? 'XLM'
      : (tokenContractId({
          code: tx.assetCode,
          issuer: tx.assetIssuer,
          sacContractId: tx.assetContract,
        }) ?? tx.assetCode);
  return `${tx.transactionHash || tx.id}|${tx.from}|${tx.to}|${token}`;
}

// Contract ids are network-specific, so testnet and mainnet rows must never mix.
// ACTIVE_NETWORK is a live binding reassigned by switchActiveNetwork(), so this
// is read per call, never memoized at module load.
function scopeKey(cAddress: string): string {
  return `${ACTIVE_NETWORK.network}:${cAddress}`;
}

const cAddressOf = (scope: string) => scope.slice(scope.indexOf(':') + 1);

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

/** What the network says about an old row: moved as `row`, a clear "no", or no answer. */
type Verdict = { row: StellarPayment } | 'not-a-payment' | 'unclear';

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LEGACY_CHECK_TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What a v1 row really moved, from the network's own record of the
 * transaction. Only a record that's there and shows no such payment is a
 * clear "no" (a custom contract's claim). A missing record, an error or a
 * timeout is no answer, and the row is kept, unshown.
 */
async function checkLegacyRow(tx: StellarPayment): Promise<Verdict> {
  if (!tx.transactionHash) return 'unclear';
  let body: any;
  try {
    const res = await fetchWithTimeout(
      `${HORIZON_URL}/transactions/${tx.transactionHash}/operations?limit=200`,
    );
    if (!res.ok) return 'unclear';
    body = await res.json();
  } catch {
    return 'unclear';
  }
  const records = body?._embedded?.records;
  if (!Array.isArray(records)) return 'unclear';
  const changes: BalanceChange[] = records.flatMap(
    (op: { asset_balance_changes?: BalanceChange[] }) => op.asset_balance_changes ?? [],
  );
  const match = changes.find(
    (c) => c.from === tx.from && c.to === tx.to && Number(c.amount) === Number(tx.amount),
  );
  if (!match) {
    // Only a record that lists balance changes can say this payment isn't one.
    const reported = records.some((op: { asset_balance_changes?: unknown }) =>
      Array.isArray(op.asset_balance_changes),
    );
    return reported ? 'not-a-payment' : 'unclear';
  }
  if (match.asset_type === 'native') {
    return { row: { ...tx, assetType: 'native', assetCode: undefined, assetIssuer: undefined } };
  }
  return {
    row: {
      ...tx,
      assetType: match.asset_type ?? 'credit_alphanum4',
      assetCode: match.asset_code,
      assetIssuer: match.asset_issuer,
    },
  };
}

/**
 * v1 rows labelled with a token we ship were read from our own list by
 * contract, so they are what they say and only need the issuer. Rows labelled
 * XLM may be anything and are looked up.
 */
function checkOne(tx: StellarPayment, ours: Map<string, string>): Promise<Verdict> | Verdict {
  const issuer = tx.assetCode ? ours.get(tx.assetCode) : undefined;
  return issuer ? { row: { ...tx, assetIssuer: issuer } } : checkLegacyRow(tx);
}

// Reads and writes of saved rows take turns, so the background check and a
// fetch never overwrite each other's rows.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => {});
  return run;
}

// Bumped on log out, so a check or fetch still running can't write the last
// wallet's rows back.
let generation = 0;

/** Take this when a fetch starts and pass it to rememberSacTransfers. */
export function sacCacheGeneration(): number {
  return generation;
}
// At most one check per account per launch: rows with no answer wait for the
// next launch rather than being asked about on every fetch.
const checkedThisLaunch = new Set<string>();

/**
 * Merges rows into this account's saved set. Never throws. Where a payment is
 * in both, the newer copy wins: `rows` from a scan, the saved one over a row
 * from an older version.
 */
async function addRows(
  scope: string,
  rows: StellarPayment[],
  rowsAreNewer: boolean,
): Promise<StellarPayment[]> {
  const cache = await readCache();
  const stored = Array.isArray(cache[scope]) ? cache[scope] : [];
  const seen = new Set<string>();
  const merged = (rowsAreNewer ? [...rows, ...stored] : [...stored, ...rows])
    .filter((tx) => {
      const key = sacPaymentKey(tx);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    // A row with no time sorts last, so the cap never cuts a recent one.
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .slice(0, MAX_ENTRIES_PER_ACCOUNT);
  try {
    await AsyncStorage.setItem(SAC_TRANSFER_CACHE_KEY, JSON.stringify({ ...cache, [scope]: merged }));
  } catch {
    // best-effort — the merged list is still returned, it just won't outlive
    // this session
  }
  return merged;
}

/**
 * Checks this account's v1 rows in the background. A confirmed row joins the
 * saved history; a clear "no" is dropped; a row with no answer stays in v1,
 * unshown, for the next launch. Never throws, never deletes on no answer.
 * Calls `onAdded` when rows were added, so Activity can show them.
 */
async function checkOlderRows(scope: string, onAdded?: () => void): Promise<void> {
  if (checkedThisLaunch.has(scope)) return;
  checkedThisLaunch.add(scope);
  const startedIn = generation;
  // Rows are stamped with this network's tokens and saved under this scope, so
  // a network switch midway abandons the check.
  const stillValid = () => generation === startedIn && scopeKey(cAddressOf(scope)) === scope;
  const ours = new Map(
    getWellKnownTokens().flatMap((t) => (t.issuer ? [[t.code, t.issuer] as const] : [])),
  );
  try {
    const legacy = (await readCache(LEGACY_CACHE_KEY))[scope];
    if (!Array.isArray(legacy) || legacy.length === 0) return;

    const verdicts: Verdict[] = [];
    for (let i = 0; i < legacy.length; i += LEGACY_CHECKS_AT_ONCE) {
      if (!stillValid()) return;
      const batch = legacy.slice(i, i + LEGACY_CHECKS_AT_ONCE);
      verdicts.push(...(await Promise.all(batch.map((tx) => checkOne(tx, ours)))));
    }
    const confirmed = verdicts.flatMap((v) => (typeof v === 'object' ? [v.row] : []));
    const waiting = legacy.filter((_, i) => verdicts[i] === 'unclear');

    await inTurn(async () => {
      if (!stillValid()) return;
      if (confirmed.length > 0) await addRows(scope, confirmed, false);
      // Re-read: only this account's entry changes.
      const all = await readCache(LEGACY_CACHE_KEY);
      if (waiting.length > 0) all[scope] = waiting;
      else delete all[scope];
      if (Object.keys(all).length === 0) await AsyncStorage.removeItem(LEGACY_CACHE_KEY);
      else await AsyncStorage.setItem(LEGACY_CACHE_KEY, JSON.stringify(all));
    });
    if (confirmed.length > 0 && stillValid()) onAdded?.();
  } catch {
    // best-effort: anything not yet written is checked again next launch
  }
}

/**
 * Merges a completed scan's transfers into the stored set and returns everything
 * known for this account, newest first. Rows saved by an older version are
 * checked in the background and never hold this up (`onOlderRowsAdded` says
 * when some were added). `startedIn` is sacCacheGeneration() from when the
 * fetch began: if the person logged out since, nothing is saved.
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
  onOlderRowsAdded?: () => void,
  startedIn = generation,
): Promise<StellarPayment[]> {
  const scope = scopeKey(cAddress);
  // A fetch that finishes after log out must not save the last wallet's rows.
  const merged = await inTurn(() =>
    generation === startedIn ? addRows(scope, fresh, true) : Promise.resolve(fresh),
  );
  if (generation === startedIn) void checkOlderRows(scope, onOlderRowsAdded);
  return merged;
}

/** Full wipe — used on logout / account removal alongside the SecureStore keys. */
export async function clearSacTransferCache(): Promise<void> {
  generation += 1;
  checkedThisLaunch.clear();
  await clearReceivedTokens();
  // Which tokens to show is the last wallet's choice, not the next one's.
  useDashboardPrefsStore.getState().forgetTokenVisibility();
  await inTurn(async () => {
    try {
      await AsyncStorage.multiRemove([SAC_TRANSFER_CACHE_KEY, LEGACY_CACHE_KEY]);
    } catch {
      // best-effort
    }
  });
}
