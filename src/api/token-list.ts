import axios from 'axios';
import { getExplorerApiUrl } from '../constants/config';

export interface TokenListItem {
  code: string;
  issuer: string;
  contract?: string;
  icon: string;
  name?: string;
  decimals?: number;
  /** On a hand-checked list, so its issuer is the real one for this code. */
  curated?: boolean;
}

// Keyed by symbol (e.g. "USDC") for fast O(1) lookup.
// Also keyed by "SYMBOL:ISSUER" for issuer-precise lookups.
// First-occurrence wins within each key (highest-ranked list takes priority).
export type TokenMap = Record<string, TokenListItem>;

// Neither list is network-specific; only the stellar.expert one is.
const SHARED_LIST_URLS = [
  'https://lobstr.co/api/v1/sep/assets/curated.json',
  'https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json',
];

const keyOf = (t: TokenListItem) => `${t.code?.toUpperCase()}:${t.issuer ?? ''}`;

export async function fetchTokenList(): Promise<TokenMap> {
  const urls = [`${getExplorerApiUrl()}/asset-list/top50`, ...SHARED_LIST_URLS];

  const settled = await Promise.allSettled(
    urls.map((url) =>
      axios
        .get<{ assets: TokenListItem[] }>(url, { timeout: 10_000 })
        .then((res) => (Array.isArray(res.data?.assets) ? res.data.assets : [])),
    ),
  );

  // The top-50 list is ranked by activity and checked by nobody.
  const curatedKeys = new Set<string>();
  const combined: TokenListItem[] = [];
  settled.forEach((result, i) => {
    if (result.status !== 'fulfilled') return;
    combined.push(...result.value);
    if (i > 0) for (const t of result.value) curatedKeys.add(keyOf(t));
  });

  const map: TokenMap = {};
  for (const item of combined) {
    if (!item.code || !item.icon) continue;
    const codeKey = item.code.toUpperCase();
    const fullKey = keyOf(item);
    const t = { ...item, curated: curatedKeys.has(fullKey) };
    if (!map[fullKey]) map[fullKey] = t;
    if (!map[codeKey]) map[codeKey] = t; // symbol-only fallback, first occurrence wins
  }
  return map;
}
