/**
 * use-stellar-transactions.ts — Activity feed for the active Latch account.
 *
 * Two interchangeable sources, chosen at build time:
 *
 *   1. fetchStellarPayments — Horizon + Soroban RPC + bundler ops stitched
 *      client-side (the default).
 *   2. fetchStellarPaymentsViaWalletBackend — paginated wallet-backend GraphQL
 *      (EXPO_PUBLIC_USE_WALLET_BACKEND_HISTORY=true). Needs a deployed backend
 *      with ingest at the network tip; see docs/phase-3-wallet-auth-and-history.md.
 *
 * Both resolve to the same StellarPayment[] so the screens and the persisted
 * snapshot are source-agnostic.
 */

import { Address, Asset, scValToNative, xdr } from '@stellar/stellar-sdk';
import { bundlerAddress } from '../api/transaction-relay';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import {
  HORIZON_URL,
  STELLAR_NETWORK_PASSPHRASE,
} from '../constants/config';
import { fetchAccountHistory, GraphQLError } from '../api/wallet-backend';
import { getWellKnownTokens } from '../constants/known-tokens';
import { assetInfoFromIdentities, mapHistoryToPayments } from '../lib/history-mapping';
import { FEE_EVENT, foldNetworkFees, parseFeeEvent } from '../lib/network-fee';
import { withoutHiddenPayments } from '../lib/hidden-tokens';
import { foldSwaps } from '@/src/lib/fold-swaps';
import { writeSnapshot } from '../lib/dashboard-snapshot';
import { sorobanRpc } from '../lib/soroban-rpc';
import { identifyTokens, knownTokens, type TokenIdentity } from '../lib/token-identity';
import { rememberSacTransfers, sacPaymentKey } from '../lib/sac-transfer-cache';
import { ensureWalletSession, reSignInWallet } from '../lib/wallet-auth';
import { useDashboardPrefsStore } from '../store/dashboard-prefs';
import { useWalletStore, type WalletAccount } from '../store/wallet';
import { useSnapshotSeed } from './use-snapshot-seed';
import { useTokenList } from './use-token-list';
import { useTrackedTokens } from './use-tracked-tokens';

// Resolved per call (not module load) so it follows switchActiveNetwork() —
// the bundler G-address differs between testnet and mainnet. Fetched from
// latch-api, which owns the keypair; history is best-effort, so a failure
// here degrades to "no bundler-sourced payments" rather than an error.
async function getBundlerGAddress(): Promise<string | null> {
  try {
    return await bundlerAddress();
  } catch {
    return null;
  }
}

export interface StellarPayment {
  id: string;
  transactionHash: string;
  /** Raw Horizon/Soroban operation type */
  type: string;
  /** Derived semantic type — used by the UI for display */
  txType: 'send' | 'receive' | 'swap' | 'bridge' | 'unknown';
  from: string;
  to: string;
  amount: string;
  assetType: string;
  assetCode?: string;
  /** Absent for XLM, custom tokens, and rows saved before this was recorded. */
  assetIssuer?: string;
  /**
   * The token contract that moved, where it was read from the chain. The only
   * way to tell a custom contract calling itself USDC or XLM from the real one.
   */
  assetContract?: string;
  createdAt: string;
  /** This row is the wallet paying its network fee, not a payment to someone. */
  isNetworkFee?: boolean;
  /** What the wallet paid in network fees for this transaction. */
  networkFee?: { amount: string; code: string };
  /** Both sides of a swap, once its two payments are shown as one row. */
  swap?: Record<
    'from' | 'to',
    { code: string; issuer?: string; contract?: string; amount: string }
  >;
}

// ─── Shared XHR helpers ──────────────────────────────────────────────────────

// Resolves for 2xx, and for 404 — a Horizon "Resource Missing" is a real answer
// (an unfunded account genuinely has no operations). Everything else — transport
// error, timeout, 429/5xx, unparseable body — REJECTS.
//
// Resolving null for all of those was indistinguishable from "no history", and
// callers turned it into an empty list. See fetchStellarPayments for why a
// source that *failed* must never be reported as a source that returned nothing.
function horizonGet(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 12000;
    xhr.onload = () => {
      let body: any;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        reject(new Error(`Horizon ${xhr.status}: unparseable response`));
        return;
      }
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 404) {
        resolve(body);
        return;
      }
      reject(new Error(`Horizon ${xhr.status}: ${body?.title ?? 'request failed'}`));
    };
    xhr.onerror = () => reject(new Error('Horizon request failed'));
    xhr.ontimeout = () => reject(new Error('Horizon request timed out'));
    xhr.send();
  });
}

function scValB64(val: xdr.ScVal): string {
  const bytes = new Uint8Array(val.toXDR());
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

// ─── G-address Horizon: ops → asset_balance_changes (+ effects fallback) ─────
//
// Confirmed via live Horizon testnet:
//   `/accounts/{gAddress}/operations` → each invoke_host_function op has
//   `asset_balance_changes` entries with `from`/`to` set to the C-address.
//
// Also processes classic `payment` ops (external senders may use classic
// Stellar payments to the user's G-address). G-address is mapped to C-address
// in the result so the existing send/receive classifier works correctly.
//
// NOTE: `/accounts/{C-addr}/operations` returns HTTP 400 — Horizon only accepts
// G-addresses on the /accounts path. Use SAC events for passkey users.

// Newest first; entries without a timestamp sort last instead of breaking the comparator.
const timeOf = (p: StellarPayment) => {
  const t = new Date(p.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
};

async function fetchGAddressOps(gAddress: string, cAddress: string): Promise<StellarPayment[]> {
  const resp = await horizonGet(
    `${HORIZON_URL}/accounts/${encodeURIComponent(gAddress)}/operations?limit=50&order=desc&include_failed=false`,
  );

  const allOps = (resp?._embedded?.records ?? []) as any[];

  if (__DEV__) {
    const invokeCount = allOps.filter((r: any) => r.type === 'invoke_host_function').length;
    const paymentCount = allOps.filter((r: any) => r.type === 'payment').length;
    console.log(
      '[G-addr] ops:',
      allOps.length,
      '| invoke:',
      invokeCount,
      '| payment:',
      paymentCount,
      '| error:',
      resp?.title ?? null,
    );
  }

  if (allOps.length === 0) return [];

  const results: StellarPayment[] = [];

  // Classic payment ops — external wallets may send XLM/tokens to the user's G-address
  // Map gAddress → cAddress so classifyTxTypes works correctly
  const paymentOps = allOps.filter((r: any) => r.type === 'payment');
  for (const op of paymentOps) {
    results.push({
      id: op.id,
      transactionHash: op.transaction_hash ?? '',
      type: 'payment',
      txType: 'unknown',
      from: op.from === gAddress ? cAddress : op.from,
      to: op.to === gAddress ? cAddress : op.to,
      amount: op.amount ?? '0',
      assetType: op.asset_type ?? 'native',
      assetCode: op.asset_code,
      assetIssuer: op.asset_issuer,
      createdAt: op.created_at ?? '',
    });
  }

  // create_account ops — friendbot (and account-creation flows) fund the G-address this way
  const createOps = allOps.filter((r: any) => r.type === 'create_account');
  for (const op of createOps) {
    results.push({
      id: op.id,
      transactionHash: op.transaction_hash ?? '',
      type: 'create_account',
      txType: 'unknown',
      from: op.funder ?? '',
      to: op.account === gAddress ? cAddress : op.account,
      amount: op.starting_balance ?? '0',
      assetType: 'native',
      assetCode: undefined,
      createdAt: op.created_at ?? '',
    });
  }

  const invokeOps = allOps.filter((r: any) => r.type === 'invoke_host_function');
  const needEffects: any[] = [];

  for (const op of invokeOps) {
    const changes: any[] = op.asset_balance_changes ?? [];
    const matched = changes.filter((c: any) => c.from === cAddress || c.to === cAddress);

    if (matched.length > 0) {
      matched.forEach((change, ci) => {
        results.push({
          id: matched.length > 1 ? `${op.id}_${ci}` : op.id,
          transactionHash: op.transaction_hash ?? '',
          type: 'invoke_host_function',
          txType: 'unknown',
          from: change.from ?? '',
          to: change.to ?? '',
          amount: change.amount ?? '0',
          assetType: change.asset_type === 'native' ? 'native' : 'credit_alphanum4',
          assetCode: change.asset_code,
          assetIssuer: change.asset_issuer,
          createdAt: op.created_at ?? '',
        });
      });
    } else {
      needEffects.push(op);
    }
  }

  // Effects fallback for the rare op where balance_changes is absent
  if (needEffects.length > 0) {
    const effectsBatch = await Promise.all(
      needEffects.map((op: any) =>
        horizonGet(`${HORIZON_URL}/operations/${op.id}/effects`).then(
          (r) => (r?._embedded?.records ?? []) as any[],
        ),
      ),
    );

    if (__DEV__) {
      console.log('[G-addr] effects fallback for', needEffects.length, 'ops');
    }

    for (let i = 0; i < needEffects.length; i++) {
      const op = needEffects[i];
      const effects: any[] = effectsBatch[i];

      // C-address is in effect.contract (effect.account holds the G-addr)
      const matchesCAddr = (e: any) => e.contract === cAddress || e.account === cAddress;
      const creditEffect = effects.find(
        (e: any) => e.type === 'contract_credited' && matchesCAddr(e),
      );
      const debitEffect = effects.find(
        (e: any) => e.type === 'contract_debited' && matchesCAddr(e),
      );

      if (!creditEffect && !debitEffect) continue;

      const isIncoming = !!creditEffect;
      const effect = (creditEffect ?? debitEffect) as any;

      results.push({
        id: op.id,
        transactionHash: op.transaction_hash ?? '',
        type: 'invoke_host_function',
        txType: 'unknown',
        from: isIncoming ? op.source_account : cAddress,
        to: isIncoming ? cAddress : op.source_account,
        amount: effect.amount ?? '0',
        assetType: effect.asset_type === 'native' ? 'native' : 'credit_alphanum4',
        assetCode: effect.asset_code,
        assetIssuer: effect.asset_issuer,
        createdAt: op.created_at ?? '',
      });
    }
  }

  if (__DEV__) console.log('[G-addr] total results:', results.length);
  return results;
}

// ─── Bundler Horizon: ops for passkey users ──────────────────────────────────
//
// Passkey users have no G-address — the bundler is the outer transaction signer
// for ALL their operations. Querying the bundler's op history and filtering
// asset_balance_changes by the user's C-address finds both sends AND receives
// (Latch-to-Latch transfers go through the same bundler on both sides).

async function fetchBundlerOps(cAddress: string): Promise<StellarPayment[]> {
  const bundlerGAddress = await getBundlerGAddress();
  if (!bundlerGAddress) return [];

  const resp = await horizonGet(
    `${HORIZON_URL}/accounts/${bundlerGAddress}/operations?limit=200&order=desc&include_failed=false`,
  );

  const allOps = (resp?._embedded?.records ?? []) as any[];
  const invokeOps = allOps.filter((r: any) => r.type === 'invoke_host_function');

  if (__DEV__) {
    console.log(
      '[bundler] ops:',
      allOps.length,
      '| invoke:',
      invokeOps.length,
      '| error:',
      resp?.title ?? null,
    );
  }

  const results: StellarPayment[] = [];

  for (const op of invokeOps) {
    const changes: any[] = op.asset_balance_changes ?? [];
    const matched = changes.filter((c: any) => c.from === cAddress || c.to === cAddress);

    matched.forEach((change, ci) => {
      results.push({
        id: matched.length > 1 ? `${op.id}_${ci}` : op.id,
        transactionHash: op.transaction_hash ?? '',
        type: 'invoke_host_function',
        txType: 'unknown',
        from: change.from ?? '',
        to: change.to ?? '',
        amount: change.amount ?? '0',
        assetType: change.asset_type === 'native' ? 'native' : 'credit_alphanum4',
        assetCode: change.asset_code,
        assetIssuer: change.asset_issuer,
        createdAt: op.created_at ?? '',
      });
    });
  }

  if (__DEV__) console.log('[bundler] matched for cAddress:', results.length);
  return results;
}

// ─── Soroban RPC: SAC transfer events (last several hours) ──────────────────
//
// Catches: incoming transfers from ANY sender (external wallets, other Latch
// users, passkey accounts). Queries ALL contracts — no contractIds filter —
// so any SAC (including custom tokens) is covered.
//
// getEvents has no end-ledger parameter — every call scans from `startLedger`
// to the CURRENT chain tip, so its cost is purely a function of how far back
// startLedger reaches, regardless of filters or how many events actually
// match. That means there is no way to page further into the past: an
// earlier "chunk" doesn't scan a separate, cheaper window — it scans a wider
// one (further start, same tip), so it costs *more*, not the same. Verified
// live against mainnet.sorobanrpc.com: a wildcard-topic query passes at an
// 8,000-ledger reach and fails with "request exceeded processing limit
// threshold" at 12,000; scoping to a single known contractId (native XLM
// SAC) does not change this — the cost is the ledger range, not the filter.
// A prior version of this function tried to walk further back in chunks;
// every chunk after the first re-scans from an even earlier start to the
// same tip, so it reliably fails once the cumulative reach passes the
// threshold. There is no client-side way around this on this RPC — anything
// older than the safe reach below needs a proper indexer (see the
// commented-out wallet-backend GraphQL path atop this file), not a client
// scan.

let sacContractInfoCache: Map<string, { code: string; assetType: string }> | null = null;

// Contract ids are network-specific — a switch (src/lib/network-switch.ts)
// must drop this memoized cache or it keeps resolving the old network's ids.
export function resetSacContractInfoCache(): void {
  sacContractInfoCache = null;
}

function getSacContractInfo(): Map<string, { code: string; assetType: string }> {
  if (sacContractInfoCache) return sacContractInfoCache;

  const map = new Map<string, { code: string; assetType: string }>();
  try {
    map.set(Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE), {
      code: 'XLM',
      assetType: 'native',
    });
  } catch {}

  for (const t of getWellKnownTokens()) {
    try {
      const id =
        t.sacContractId ?? new Asset(t.code, t.issuer!).contractId(STELLAR_NETWORK_PASSPHRASE);
      map.set(id, { code: t.code, assetType: 'credit_alphanum4' });
    } catch {}
  }

  sacContractInfoCache = map;
  return map;
}

// Largest reach that clears mainnet's processing-limit error for a
// wildcard-topic query (verified live: 8,000 passes, 12,000 fails) — kept a
// margin below that since the limit tracks total ledger range, which is a
// hard ceiling on this RPC regardless of chunking (see comment above).
const SAC_EVENTS_REACH_LEDGERS = 6_000;
const SAC_EVENTS_MIN_REACH_LEDGERS = 500;

// Wall-clock ceiling for one direction's scan. The halving sequence
// (6000→3000→1500→750→500) is up to five sequential getEvents calls, each with
// its own 15s transport timeout, so an RPC that is slow rather than erroring
// could hold the history query for over a minute before the reach floor was
// even reached — and React Query's retry then paid it a second time.
//
// The budget bounds that. It is checked before starting another attempt, never
// mid-flight, so a call already in progress is always allowed to finish.
const SAC_EVENTS_SCAN_BUDGET_MS = 25_000;

/**
 * Fetches one direction of transfer events, shrinking the reach on a
 * processing-limit error. Only ever shrinks from SAC_EVENTS_REACH_LEDGERS —
 * never grows past it — since a wider startLedger costs more, not less.
 */
async function fetchTransferEvents(
  buildParams: (start: number) => object,
  latestLedger: number,
): Promise<any[]> {
  let reach = SAC_EVENTS_REACH_LEDGERS;
  const deadline = Date.now() + SAC_EVENTS_SCAN_BUDGET_MS;

  for (;;) {
    const start = Math.max(1, latestLedger - reach);
    const resp = await sorobanRpc('getEvents', buildParams(start));

    if (resp?.error) {
      if (reach <= SAC_EVENTS_MIN_REACH_LEDGERS) {
        if (__DEV__) console.warn('[SAC events] giving up at min reach:', resp.error);
        // Throw, don't return [] — a JSON-RPC error is never a valid empty
        // result, and swallowing it here drops every incoming transfer from an
        // external wallet while looking like a clean fetch.
        throw new Error(`getEvents failed at min reach: ${resp.error?.message ?? 'unknown error'}`);
      }
      // Out of budget mid-shrink. Same reasoning as above: give up loudly.
      // The caller keeps the last known history on screen and shows a retry.
      if (Date.now() >= deadline) {
        throw new Error(
          `getEvents exceeded the ${SAC_EVENTS_SCAN_BUDGET_MS}ms scan budget at reach ${reach}`,
        );
      }
      reach = Math.max(SAC_EVENTS_MIN_REACH_LEDGERS, Math.floor(reach / 2));
      continue;
    }

    return resp?.result?.events ?? [];
  }
}

async function fetchSacTransferEvents(cAddress: string): Promise<StellarPayment[]> {
  const latestLedgerResp = await sorobanRpc('getLatestLedger', {});
  const latestLedger: number = latestLedgerResp?.result?.sequence ?? 0;
  // No sequence in a 200 body means the RPC answered but we can't anchor the
  // scan window — an unusable answer, not an empty history.
  if (latestLedger === 0) throw new Error('getLatestLedger returned no sequence');

  const transferSym = scValB64(xdr.ScVal.scvSymbol('transfer'));
  const cAddressVal = scValB64(new Address(cAddress).toScVal());
  const wildcard = '*';

  if (__DEV__) {
    console.log('[SAC events] cAddress:', cAddress, '| latestLedger:', latestLedger);
  }

  const feeSym = scValB64(xdr.ScVal.scvSymbol(FEE_EVENT));

  // No contractIds filter — catches transfers from any SAC, including unknown tokens
  const buildParams = (topics: string[][], limit: number) => (start: number) => ({
    startLedger: start,
    filters: [{ type: 'contract', topics }],
    pagination: { limit },
  });

  // Fee charges are read with the outgoing transfers they explain, in the same
  // call: an extra one would cost the RPC another full ledger scan.
  const [incoming, outgoingAndFees] = await Promise.all([
    fetchTransferEvents(
      buildParams([[transferSym, wildcard, cAddressVal, wildcard]], 200),
      latestLedger,
    ),
    fetchTransferEvents(
      buildParams(
        [
          [transferSym, cAddressVal, wildcard, wildcard],
          [feeSym, cAddressVal, wildcard],
        ],
        300,
      ),
      latestLedger,
    ),
  ]);

  const topicsOf = (event: any): string[] => event.topic ?? event.topicXdr ?? event.topics ?? [];
  const fees = new Set<string>();
  const outgoing = outgoingAndFees.filter((event) => {
    const fee = parseFeeEvent(topicsOf(event), event.value ?? event.valueXdr ?? '');
    if (fee) fees.add(`${event.txHash}|${event.contractId}`);
    return !fee;
  });

  if (__DEV__) {
    console.log('[SAC events] incoming:', incoming.length, '| outgoing:', outgoing.length);
  }

  const raw = [...incoming, ...outgoing];
  const contractIds = raw.map((event) => event.contractId);
  // One slow lookup must not fail all of Activity: go with the tokens already
  // known. A transfer of a new one is picked up by a later fetch, since saved
  // history only ever grows (sac-transfer-cache.ts).
  const identities = await identifyTokens(contractIds).catch(() => knownTokens(contractIds));
  // Transactions this account really paid in, which takes its own approval.
  const approvedTxs = new Set(
    outgoing
      .filter((e) => identities.has(e.contractId) && !identities.get(e.contractId)?.custom)
      .map((e) => e.txHash),
  );

  const mapEvent = (event: any): StellarPayment | null => {
    try {
      // stellar-rpc names this `topic` (singular). `topicXdr`/`topics` are
      // accepted too so a provider using either spelling still decodes —
      // reading the wrong key silently drops every event (see the mapped-count
      // warning below, which exists to make that failure loud).
      const topics = topicsOf(event);
      if (topics.length < 3) return null;

      const fnNameScVal = xdr.ScVal.fromXDR(topics[0], 'base64');
      const fromScVal = xdr.ScVal.fromXDR(topics[1], 'base64');
      const toScVal = xdr.ScVal.fromXDR(topics[2], 'base64');

      if (scValToNative(fnNameScVal).toString() !== 'transfer') return null;

      const from = Address.fromScVal(fromScVal).toString();
      const to = Address.fromScVal(toScVal).toString();

      const rawAmountXdr: string | undefined = event.value ?? event.valueXdr;
      if (!rawAmountXdr) return null;
      const value = scValToNative(xdr.ScVal.fromXDR(rawAmountXdr, 'base64'));
      // A payment to a muxed address carries its id beside the amount.
      const amountRaw = value?.amount ?? value;
      const rawValue = typeof amountRaw === 'bigint' ? amountRaw : BigInt(amountRaw ?? 0);

      const token = identities.get(event.contractId);
      if (!token) return null;
      // A custom contract can announce transfers that never happened, so it may
      // only show a payment out of this account in a transaction the account
      // really paid in, such as a swap. One coming in is kept, and Activity hides
      // it unless the token is trusted or the person chose to show it
      // (withoutHiddenPayments).
      if (token.custom && !approvedTxs.has(event.txHash) && to !== cAddress) return null;

      return {
        id: event.id ?? event.txHash,
        transactionHash: event.txHash ?? '',
        type: 'invoke_host_function',
        txType: 'unknown',
        from,
        to,
        amount: (Number(rawValue) / 10_000_000).toFixed(7),
        assetType: token.issuer || token.custom ? 'credit_alphanum4' : 'native',
        assetCode: token.issuer || token.custom ? token.code : undefined,
        assetIssuer: token.issuer,
        assetContract: event.contractId,
        // No timestamp: leave empty (shown under "Unknown") rather than claim it happened now.
        createdAt: event.ledgerClosedAt ?? '',
        isNetworkFee: from === cAddress && fees.has(`${event.txHash}|${to}`),
      };
    } catch (err) {
      if (__DEV__) console.error('[SAC events] parse error:', err);
      return null;
    }
  };

  const mapped = raw.map(mapEvent);

  if (__DEV__ && raw.length > 0 && mapped.every((tx) => tx === null)) {
    console.warn(
      '[SAC events] fetched',
      raw.length,
      'events but mapped 0 — event shape may have changed. Keys:',
      Object.keys(raw[0] ?? {}).join(','),
    );
  }

  const seen = new Set<string>();
  return mapped.filter((tx): tx is StellarPayment => {
    if (!tx) return false;
    const key = sacPaymentKey(tx);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ─── Transaction type classification ─────────────────────────────────────────
//
// Group by transaction hash — a single tx that moves two different assets for
// the same C-address is a swap. Otherwise it's a plain send or receive.

function classifyTxTypes(payments: StellarPayment[], cAddress: string): StellarPayment[] {
  const byHash = new Map<string, StellarPayment[]>();
  for (const p of payments) {
    const key = p.transactionHash || p.id;
    const group = byHash.get(key) ?? [];
    group.push(p);
    byHash.set(key, group);
  }

  return payments.map((p) => {
    const key = p.transactionHash || p.id;
    const group = byHash.get(key) ?? [p];

    const hasOutgoing = group.some((g) => g.from === cAddress);
    const hasIncoming = group.some((g) => g.to === cAddress);
    const distinctAssets = new Set(group.map((g) => g.assetCode ?? 'XLM')).size;

    let txType: StellarPayment['txType'];
    if (hasOutgoing && hasIncoming && distinctAssets > 1) {
      txType = 'swap';
    } else if (p.from === cAddress) {
      txType = 'send';
    } else if (p.to === cAddress) {
      txType = 'receive';
    } else {
      txType = 'unknown';
    }

    return { ...p, txType };
  });
}

// ─── Merge + deduplicate ──────────────────────────────────────────────────────
//
// G-addr ops: outgoing + all G-addr-signed txs (full history via asset_balance_changes)
// SAC events: incoming from other users, passkey accounts, last several hours only —
// see the reach-limit comment on fetchSacTransferEvents
//
// Dedup key: composite of hash+from+to+asset — preserves swap legs (different
// assets in the same tx) while dropping true duplicates across sources.

export async function fetchStellarPayments(
  cAddress: string,
  gAddress?: string | null,
): Promise<StellarPayment[]> {
  const [gAddrResult, bundlerResult, sacResult] = await Promise.allSettled([
    gAddress ? fetchGAddressOps(gAddress, cAddress) : Promise.resolve([]),
    fetchBundlerOps(cAddress),
    fetchSacTransferEvents(cAddress),
  ]);

  // A source that failed is not a source that returned nothing. Substituting []
  // for a rejection is what made externally-sent transfers vanish: SAC events are
  // the ONLY source for incoming transfers from non-Latch wallets, so a single
  // flaky poll dropped that whole category and React Query cached the result as a
  // complete, successful history until the next refetch happened to succeed.
  //
  // allSettled (not all) so every failing source is named in one message rather
  // than just whichever rejected first. Throwing is what the screens want:
  // placeholderData: keepPreviousData holds the last good list on screen while
  // isError drives the existing retry banner.
  const failures = (
    [
      ['G-address', gAddrResult],
      ['bundler', bundlerResult],
      ['SAC events', sacResult],
    ] as const
  )
    .filter(([, result]) => result.status === 'rejected')
    .map(([name, result]) => `${name}: ${(result as PromiseRejectedResult).reason?.message}`);

  if (failures.length > 0) {
    throw new Error(`Transaction history incomplete — ${failures.join('; ')}`);
  }

  const gAddrTxs = gAddrResult.status === 'fulfilled' ? gAddrResult.value : [];
  const bundlerTxs = bundlerResult.status === 'fulfilled' ? bundlerResult.value : [];
  const sacTxs = sacResult.status === 'fulfilled' ? sacResult.value : [];

  // Reached only when every source succeeded (the throw above), so this scan is
  // real evidence and not an empty list standing in for a failure. Returns every
  // transfer ever observed for this account, which is what keeps incoming
  // transfers alive past the ~8h reach of the scan window.
  const durableSacTxs = await rememberSacTransfers(cAddress, sacTxs);

  if (__DEV__) {
    console.log(
      '[merge] G-addr:',
      gAddrTxs.length,
      '| bundler:',
      bundlerTxs.length,
      '| SAC events:',
      sacTxs.length,
      '| durable SAC:',
      durableSacTxs.length,
    );
  }

  const seen = new Set<string>();

  // G-addr / bundler first (full Horizon history), then SAC transfers — incoming
  // from non-Latch wallets, live scan plus everything previously observed.
  const merged = [...gAddrTxs, ...bundlerTxs, ...durableSacTxs].filter((tx) => {
    const key = sacPaymentKey(tx);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (__DEV__) console.log('[merge] final after dedup:', merged.length);

  const sorted = merged.sort(
    (a, b) => timeOf(b) - timeOf(a),
  );

  // The other sources and older saved rows don't say which payments are fees, so
  // learn the fee contract from the rows that do.
  const feeContracts = new Set(durableSacTxs.filter((tx) => tx.isNetworkFee).map((tx) => tx.to));

  return classifyTxTypes(foldNetworkFees(sorted, cAddress, feeContracts), cAddress);
}

const USE_WB_HISTORY = process.env.EXPO_PUBLIC_USE_WALLET_BACKEND_HISTORY === 'true';

const WB_HISTORY_PAGE_SIZE = 50;
const WB_HISTORY_MAX_PAGES = 4;

async function fetchWalletBackendHistoryPage(
  account: WalletAccount,
  cAddress: string,
  cursor: string | undefined,
) {
  const token = await ensureWalletSession(account);
  try {
    return await fetchAccountHistory(cAddress, WB_HISTORY_PAGE_SIZE, cursor, token);
  } catch (err) {
    if (err instanceof GraphQLError && err.code === 'UNAUTHORIZED') {
      return fetchAccountHistory(
        cAddress,
        WB_HISTORY_PAGE_SIZE,
        cursor,
        await reSignInWallet(account),
      );
    }
    throw err;
  }
}

// Indexes the C-address only, and loads at most WB_HISTORY_MAX_PAGES pages, so
// the feed is the most recent WB_HISTORY_PAGE_SIZE * WB_HISTORY_MAX_PAGES
// balance changes. A failed page throws rather than returning a short list, for
// the same reason fetchStellarPayments does: a failed source is not an empty one.
export async function fetchStellarPaymentsViaWalletBackend(
  account: WalletAccount,
  cAddress: string,
): Promise<StellarPayment[]> {
  const edges: Parameters<typeof mapHistoryToPayments>[0] = [];
  let cursor: string | undefined;
  for (let page = 0; page < WB_HISTORY_MAX_PAGES; page++) {
    const conn = await fetchWalletBackendHistoryPage(account, cAddress, cursor);
    edges.push(...conn.edges);
    if (!conn.pageInfo.hasNextPage || !conn.pageInfo.endCursor) break;
    cursor = conn.pageInfo.endCursor;
  }

  // Read each token from the chain, as the RPC scan does, so spam can be told
  // from the real thing and hidden here too.
  const tokenIds = [
    ...new Set(edges.map(({ node }) => node.tokenId).filter((id): id is string => !!id)),
  ];
  const identities: Map<string, TokenIdentity> = await identifyTokens(tokenIds).catch(() =>
    knownTokens(tokenIds),
  );
  const payments = mapHistoryToPayments(
    edges,
    cAddress,
    assetInfoFromIdentities(identities, getSacContractInfo()),
  );

  const sorted = payments.sort(
    (a, b) => timeOf(b) - timeOf(a),
  );
  return classifyTxTypes(sorted, cAddress);
}

// Only the recent slice is worth persisting — it exists to fill the screen on
// the next launch, not to be a second history store (sac-transfer-cache.ts is
// the durable one).
const SNAPSHOT_ENTRIES = 50;

export function useStellarTransactions(cAddress: string | null) {
  const { accounts, activeAccountIndex } = useWalletStore();
  const account = accounts[activeAccountIndex];
  const gAddress = account?.gAddress || null;
  const snapshot = useSnapshotSeed<StellarPayment[]>('history', cAddress);

  const query = useQuery({
    queryKey: ['stellar-transactions', cAddress, gAddress],
    queryFn: () =>
      USE_WB_HISTORY && account
        ? fetchStellarPaymentsViaWalletBackend(account, cAddress!)
        : fetchStellarPayments(cAddress!, gAddress),
    enabled: !!cAddress,
    // Previous data first, then the persisted snapshot on a cold start, so the
    // activity list is populated before the scan finishes instead of showing a
    // skeleton (or worse, "No transactions found") on every launch.
    placeholderData: (previous) => previous ?? snapshot?.data,
    staleTime: 30_000,
    retry: 1,
  });

  const { data, isPlaceholderData } = query;

  useEffect(() => {
    if (!cAddress || isPlaceholderData || !data) return;
    void writeSnapshot('history', cAddress, data.slice(0, SNAPSHOT_ENTRIES));
  }, [cAddress, data, isPlaceholderData]);

  const { data: tokenList } = useTokenList();
  const { tokens: trackedTokens } = useTrackedTokens();
  const visibility = useDashboardPrefsStore((s) => s.tokenVisibility);
  const shown = useMemo(
    () =>
      data &&
      foldSwaps(withoutHiddenPayments(data, tokenList, visibility, trackedTokens), cAddress ?? ''),
    [data, tokenList, visibility, trackedTokens, cAddress],
  );

  return {
    ...query,
    data: shown,
    /** When showing the persisted snapshot, when it was captured — else null. */
    snapshotAt: isPlaceholderData ? (snapshot?.updatedAt ?? null) : null,
  };
}
