// ─── Balance data source ────────────────────────────────────────────────────
//
// This hook has TWO interchangeable balance fetchers:
//
//   1. fetchAllSacBalances              — direct Soroban RPC getLedgerEntries
//                                         (the default; what shipped pre-Phase-3)
//   2. fetchAllSacBalancesViaWalletBackend — wallet-backend GraphQL
//                                            (Phase 3, requires auth)
//
// To switch, set EXPO_PUBLIC_USE_WALLET_BACKEND_BALANCES=true in .env (any
// other value or unset → option 1). Build-time switch; restart Metro after
// changing.
//
// TO REVERT to the legacy RPC behavior:
//   • Unset EXPO_PUBLIC_USE_WALLET_BACKEND_BALANCES, OR
//   • Delete the wallet-backend code path (the constant USE_WB_BALANCES, the
//     function fetchAllSacBalancesViaWalletBackend, and the conditional at
//     the call site around line `chooseSacBalanceFetcher`).
//
// Trustline discovery follows the same flag. History has its own flag,
// EXPO_PUBLIC_USE_WALLET_BACKEND_HISTORY (see use-stellar-transactions.ts and
// docs/phase-3-wallet-auth-and-history.md).

import { Address, Asset, scValToNative, xdr } from '@stellar/stellar-sdk';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { HORIZON_URL, STELLAR_NETWORK_PASSPHRASE, STELLAR_RPC_URL } from '../constants/config';
import { getWellKnownTokens, type TokenConfig } from '../constants/known-tokens';
import type { TokenMap } from '../api/token-list';
import { fetchAccountBalances, GraphQLError } from '../api/wallet-backend';
import { writeSnapshot } from '../lib/dashboard-snapshot';
import { splitHiddenTokens, tokenContractId } from '../lib/hidden-tokens';
import { findReceivedTokens, readReceivedTokens } from '../lib/received-tokens';
import { LEDGER_KEYS_PER_CALL } from '../lib/token-identity';
import { isVerifiedToken, nativeContractId } from '../lib/token-trust';
import { ensureWalletSession, reSignInWallet } from '../lib/wallet-auth';
import { useDashboardPrefsStore } from '../store/dashboard-prefs';
import { useWalletStore } from '../store/wallet';
import { useSnapshotSeed } from './use-snapshot-seed';
import { useTokenList } from './use-token-list';

const USE_WB_BALANCES = process.env.EXPO_PUBLIC_USE_WALLET_BACKEND_BALANCES === 'true';

export interface TokenBalance {
  code: string;
  issuer?: string; // undefined for native XLM
  sacContractId: string;
  amount: string; // human-readable, 7 decimal places
  usdValue: number;
  /** We can't vouch for this token, so it gets no price or logo. See token-trust.ts. */
  unverified?: boolean;
}

function buildLedgerKeyB64(cAddress: string, sacContractId: string): string {
  const ledgerKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(sacContractId).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Balance'), new Address(cAddress).toScVal()]),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const bytes = new Uint8Array(ledgerKey.toXDR());
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function parseBalanceFromXdr(entryXdr: string): string {
  try {
    const entryData = xdr.LedgerEntryData.fromXDR(entryXdr, 'base64');
    // A Stellar asset stores { amount, … }; most custom tokens store the bare number.
    const parsed = scValToNative(entryData.contractData().val()) as { amount: bigint } | bigint;
    const n = Number(typeof parsed === 'bigint' ? parsed : parsed.amount);
    if (!isFinite(n)) return '0';
    return (n / 10_000_000).toFixed(7);
  } catch {
    return '0';
  }
}

/**
 * Fetch all SAC token balances for a C-address in a single getLedgerEntries call.
 * Returns a map of sacId → human-readable balance string.
 * Uses XHR to avoid the Axios Android TLS failure on Soroban JSON-RPC.
 */
function fetchAllSacBalances(cAddress: string, sacIds: string[]): Promise<Record<string, string>> {
  const zero = Object.fromEntries(sacIds.map((id) => [id, '0']));
  if (sacIds.length === 0) return Promise.resolve(zero);

  const keys = sacIds.map((id) => buildLedgerKeyB64(cAddress, id));
  const keyToSacId = new Map(keys.map((k, i) => [k, sacIds[i]]));

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', STELLAR_RPC_URL, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 15000;
    // A transport failure is NOT a balance of zero. Resolving `zero` here meant
    // a slow or unreachable RPC rendered as a confident, fully-loaded empty
    // wallet — indistinguishable from actually having no funds. Rejecting hands
    // React Query an error, which keeps the last known balances on screen (see
    // placeholderData in usePortfolio) and drives the error state instead.
    //
    // A key that is simply absent from `result.entries` is different: the chain
    // has no balance entry for it, which genuinely is zero. That still resolves.
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText);
        if (json.error) {
          reject(new Error(`getLedgerEntries: ${json.error.message ?? 'RPC error'}`));
          return;
        }
        const result = { ...zero };
        for (const entry of json.result?.entries ?? []) {
          const sacId = keyToSacId.get(entry.key);
          if (sacId) result[sacId] = parseBalanceFromXdr(entry.xdr);
        }
        resolve(result);
      } catch {
        reject(new Error('getLedgerEntries: unparseable response'));
      }
    };
    xhr.onerror = () => reject(new Error('getLedgerEntries: network error'));
    xhr.ontimeout = () => reject(new Error('getLedgerEntries: request timed out'));
    xhr.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getLedgerEntries',
        params: { keys },
      }),
    );
  });
}

/**
 * Wallet-backend variant of fetchAllSacBalances. Pulls every balance the
 * server has indexed for cAddress, filters down to the requested sacIds, and
 * returns the same Record<sacId, balanceString> shape.
 *
 * Wallet-backend does not currently index native XLM held by contract
 * addresses (there is no `native_balances` row for a C-address, and the
 * native XLM SAC is not in `contract_tokens`). To avoid showing 0 XLM, we
 * fall back to the direct-RPC fetcher for the native SAC ID. Remove the
 * fallback once wallet-backend indexes contract-held XLM.
 *
 * Requires a wallet-scope JWT; uses ensureWalletSession from
 * src/lib/wallet-auth.ts and re-signs in on 401.
 */
async function fetchWalletBackendBalances(address: string) {
  const account = useWalletStore.getState().accounts[useWalletStore.getState().activeAccountIndex];
  if (!account) throw new Error('wallet-backend balances: no active account');

  const token = await ensureWalletSession(account);
  try {
    return await fetchAccountBalances(address, token);
  } catch (err) {
    if (err instanceof GraphQLError && err.code === 'UNAUTHORIZED') {
      return fetchAccountBalances(address, await reSignInWallet(account));
    }
    // Same reasoning as the RPC fetcher: a failed request is not a zero
    // balance, and must not be cached or rendered as one.
    throw err;
  }
}

async function fetchAllSacBalancesViaWalletBackend(
  cAddress: string,
  sacIds: string[],
): Promise<Record<string, string>> {
  const zero = Object.fromEntries(sacIds.map((id) => [id, '0']));
  if (sacIds.length === 0) return zero;

  const balances = await fetchWalletBackendBalances(cAddress);

  const result = { ...zero };
  for (const b of balances) {
    if (sacIds.includes(b.tokenId)) result[b.tokenId] = b.balance;
  }

  // Native XLM is not tracked by wallet-backend for C-addresses — fetch via RPC.
  const nativeSacId = Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE);
  if (sacIds.includes(nativeSacId)) {
    const xlmOnly = await fetchAllSacBalances(cAddress, [nativeSacId]);
    result[nativeSacId] = xlmOnly[nativeSacId];
  }

  return result;
}

/** The RPC takes a limited number of keys a call, so a long list is split. */
async function fetchAllSacBalancesInBatches(
  cAddress: string,
  sacIds: string[],
): Promise<Record<string, string>> {
  const batches: string[][] = [];
  for (let i = 0; i < sacIds.length; i += LEDGER_KEYS_PER_CALL) {
    batches.push(sacIds.slice(i, i + LEDGER_KEYS_PER_CALL));
  }
  return Object.assign({}, ...(await Promise.all(batches.map((b) => fetchAllSacBalances(cAddress, b)))));
}

const chooseSacBalanceFetcher = USE_WB_BALANCES
  ? fetchAllSacBalancesViaWalletBackend
  : fetchAllSacBalancesInBatches;

/**
 * Every Stellar asset on the token lists, so one received before we started
 * looking is still found. Only for finding balances: being listed makes a token
 * neither real nor shown. Contract tokens that aren't Stellar assets are left
 * out, as everywhere else for now.
 */
function listedTokens(list: TokenMap | undefined): TokenConfig[] {
  return [...new Set(Object.values(list ?? {}))].flatMap((t): TokenConfig[] =>
    t.issuer ? [{ code: t.code, issuer: t.issuer, name: t.code }] : [],
  );
}

/**
 * Tokens this account has been sent: what earlier scans found straight away,
 * then the result of a fresh scan. Never blocks the balances.
 */
function useReceivedTokens(cAddress: string | null) {
  const stored = useQuery({
    queryKey: ['received-tokens', 'stored', cAddress],
    queryFn: () => readReceivedTokens(cAddress!),
    enabled: !!cAddress,
    staleTime: Infinity,
  });
  const scan = useQuery({
    queryKey: ['received-tokens', 'scan', cAddress],
    queryFn: () => findReceivedTokens(cAddress!),
    enabled: !!cAddress,
    staleTime: 30_000,
  });
  return { tokens: scan.data ?? stored.data ?? NO_TOKENS, rescan: scan.refetch };
}

const NO_TOKENS: TokenConfig[] = [];
const NO_BALANCES: TokenBalance[] = [];

/**
 * Assets held by the classic G-address, as extra tokens to price.
 *
 * Deliberately its own request (and its own query — see useTrustlineTokens):
 * discovery only ever *widens* the token set, so awaiting it before fetching
 * balances put a 10s Horizon round trip in front of the XLM balance that never
 * needed it. Rejects rather than returning [] so a flaky Horizon isn't cached
 * as "this account has no trustlines".
 */
function fetchTrustlineTokens(gAddress: string): Promise<TokenConfig[]> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', `${HORIZON_URL}/accounts/${encodeURIComponent(gAddress)}`, true);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 10000;
    xhr.onload = () => {
      try {
        const account = JSON.parse(xhr.responseText);
        const tokens: TokenConfig[] = [];
        for (const b of account.balances ?? []) {
          if (b.asset_type === 'native' || b.asset_type === 'liquidity_pool_shares') continue;
          tokens.push({ code: b.asset_code, issuer: b.asset_issuer, name: b.asset_code });
        }
        resolve(tokens);
      } catch {
        reject(new Error('trustline lookup: unparseable response'));
      }
    };
    xhr.onerror = () => reject(new Error('trustline lookup: network error'));
    xhr.ontimeout = () => reject(new Error('trustline lookup: request timed out'));
    xhr.send();
  });
}

/**
 * Wallet-backend variant of fetchTrustlineTokens, for when Horizon is not
 * wanted. Soroban RPC cannot enumerate an account's trustlines, so the indexer
 * is the only non-Horizon source. fetchAccountBalances reads the first page
 * only, so an account holding more than 50 balances is truncated here.
 */
async function fetchTrustlineTokensViaWalletBackend(gAddress: string): Promise<TokenConfig[]> {
  const balances = await fetchWalletBackendBalances(gAddress);
  return balances.flatMap((b) =>
    b.tokenType === 'CLASSIC' && b.code && b.issuer
      ? [{ code: b.code, issuer: b.issuer, name: b.code }]
      : [],
  );
}

const chooseTrustlineFetcher = USE_WB_BALANCES
  ? fetchTrustlineTokensViaWalletBackend
  : fetchTrustlineTokens;

/**
 * G-address trustline discovery, cached separately from balances.
 *
 * Trustlines change rarely, so this is refetched far less often than balances
 * and — crucially — never blocks them. Its result feeds usePortfolio's query
 * key, so when it does land the balance query refetches in the background with
 * the previous balances still on screen.
 */
export function useTrustlineTokens(gAddress?: string | null) {
  return useQuery({
    queryKey: ['trustline-tokens', gAddress],
    queryFn: () => chooseTrustlineFetcher(gAddress!),
    enabled: !!gAddress,
    staleTime: 5 * 60_000,
  });
}

/**
 * Fetch all token balances for a smart account (C-address).
 *
 * Token discovery strategy (union of all, deduplicated by code+issuer):
 *  1. XLM — always included (native SAC).
 *  2. Well-known tokens — auto-checked; zero-balance ones are filtered out.
 *  3. Tracked tokens — the user's persisted list (managed via useTrackedTokens).
 *  4. G-address trustlines — discovered by useTrustlineTokens and passed in;
 *     absent on the first load, which is the point (see fetchTrustlineTokens).
 *  5. Received tokens — anything this account has been sent (received-tokens.ts).
 *  6. The token lists — catches a listed token received before we started looking.
 *
 * All SAC balance fetches run in parallel. Tokens with zero balance are hidden
 * (except XLM which is always shown).
 */
async function fetchPortfolio(
  cAddress: string,
  trackedTokens: TokenConfig[],
  trustlineTokens: TokenConfig[],
  receivedTokens: TokenConfig[],
  tokenList: TokenMap | undefined,
): Promise<TokenBalance[]> {
  const nativeSacId = Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE);

  // One entry per contract, first occurrence wins: our own list and identities
  // read from the chain come before anything typed in or taken from a list.
  const tokenMap = new Map<string, TokenConfig>();
  for (const t of [
    ...getWellKnownTokens(),
    ...receivedTokens,
    ...trackedTokens,
    ...trustlineTokens,
    ...listedTokens(tokenList),
  ]) {
    const sacId = tokenContractId(t);
    if (sacId && sacId !== nativeSacId && !tokenMap.has(sacId)) tokenMap.set(sacId, t);
  }
  const nonNativeTokens = Array.from(tokenMap, ([sacId, config]) => ({ config, sacId }));

  // Single batched call for all tokens (XLM + non-native). The fetcher is
  // selected once at module load via the EXPO_PUBLIC_USE_WALLET_BACKEND_BALANCES
  // flag (see top-of-file doc block).
  const allSacIds = [nativeSacId, ...nonNativeTokens.map((t) => t.sacId)];
  const balances = await chooseSacBalanceFetcher(cAddress, allSacIds);

  const xlmAmount = balances[nativeSacId];
  const results: TokenBalance[] = [
    {
      code: 'XLM',
      issuer: undefined,
      sacContractId: nativeSacId,
      amount: xlmAmount,
      usdValue: 0,
    },
  ];

  for (const { config: t, sacId } of nonNativeTokens) {
    const amount = balances[sacId];
    if (parseFloat(amount) <= 0) continue;
    results.push({
      code: t.code,
      issuer: t.issuer,
      sacContractId: sacId,
      amount,
      usdValue: 0,
      ...(!isVerifiedToken({ ...t, sacContractId: sacId }) && { unverified: true }),
    });
  }

  // Tokens we can't vouch for go last.
  return results.sort((a, b) => Number(!!a.unverified) - Number(!!b.unverified));
}

export function usePortfolio(
  cAddress: string | null,
  gAddress?: string | null,
  trackedTokens: TokenConfig[] = NO_TOKENS,
) {
  const { data: trustlineTokens } = useTrustlineTokens(gAddress);
  const { tokens: receivedTokens, rescan } = useReceivedTokens(cAddress);
  const { data: tokenList } = useTokenList();
  const snapshot = useSnapshotSeed<TokenBalance[]>('portfolio', cAddress);

  const tokenKey = trackedTokens.map((t) => t.sacContractId ?? `${t.code}:${t.issuer}`).join(',');
  const trustlineKey = (trustlineTokens ?? [])
    .map((t) => t.sacContractId ?? `${t.code}:${t.issuer}`)
    .join(',');
  const receivedKey = receivedTokens.map((t) => t.sacContractId).join(',');
  // Which listed tokens to look for, by content: a list that changes but keeps
  // its size must still be looked at again.
  const listKey = useMemo(
    () =>
      listedTokens(tokenList)
        .map((t) => `${t.code}:${t.issuer}`)
        .sort()
        .join(','),
    [tokenList],
  );

  // An earlier version saved its own idea of which tokens are real: work it
  // out again, and leave out contract tokens that aren't Stellar assets.
  const snapshotData = useMemo(
    () =>
      snapshot?.data
        ?.filter((t) => t.issuer || t.sacContractId === nativeContractId())
        .map(({ unverified: _saved, ...t }) =>
          isVerifiedToken(t) ? t : { ...t, unverified: true as const },
        ),
    [snapshot?.data],
  );

  const query = useQuery({
    queryKey: ['portfolio', cAddress, tokenKey, trustlineKey, receivedKey, listKey],
    queryFn: () =>
      fetchPortfolio(cAddress!, trackedTokens, trustlineTokens ?? [], receivedTokens, tokenList),
    // Previous data first (a token-set change must not blank the screen), then
    // the persisted snapshot on a cold start. Either way the query reports
    // success + isPlaceholderData rather than isLoading, so nothing blocks.
    placeholderData: (previous) => previous ?? snapshotData,
    enabled: !!cAddress,
    staleTime: 30_000,
  });

  const { data, isPlaceholderData, refetch: refetchBalances } = query;

  // A refresh also looks for newly received tokens. A new one changes the query
  // key, which loads its balance by itself.
  const refetch = () => {
    void rescan();
    return refetchBalances();
  };

  useEffect(() => {
    if (!cAddress || isPlaceholderData || !data) return;
    void writeSnapshot('portfolio', cAddress, data);
  }, [cAddress, data, isPlaceholderData]);

  const visibility = useDashboardPrefsStore((s) => s.tokenVisibility);
  // Real tokens are known without the network, so this never waits on a list.
  const { visible, hidden } = useMemo(
    () =>
      splitHiddenTokens(data ?? NO_BALANCES, visibility, [
        ...trackedTokens,
        ...(trustlineTokens ?? []),
      ]),
    [data, visibility, trackedTokens, trustlineTokens],
  );

  return {
    ...query,
    refetch,
    /** Every screen gets this list, so a hidden token can't turn up in one of them. */
    data: data && visible,
    hiddenTokens: hidden,
    /** When showing the persisted snapshot, when it was captured — else null. */
    snapshotAt: isPlaceholderData ? (snapshot?.updatedAt ?? null) : null,
  };
}
