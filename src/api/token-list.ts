import AsyncStorage from '@react-native-async-storage/async-storage';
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

// Each list's last good copy. Without it, a list being down would make real
// tokens look unverified and hide them.
const savedKey = (url: string) => `latch.tokenList.v1:${url}`;

async function readSaved(url: string): Promise<TokenListItem[]> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(savedKey(url))) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

async function fetchList(url: string): Promise<TokenListItem[]> {
  try {
    const { data } = await axios.get<{ assets: TokenListItem[] }>(url, { timeout: 10_000 });
    if (!Array.isArray(data?.assets) || data.assets.length === 0) return readSaved(url);
    AsyncStorage.setItem(savedKey(url), JSON.stringify(data.assets)).catch(() => {});
    return data.assets;
  } catch {
    return readSaved(url);
  }
}

const listUrls = () => [`${getExplorerApiUrl()}/asset-list/top50`, ...SHARED_LIST_URLS];

export async function fetchTokenList(): Promise<TokenMap> {
  return mergeLists(await Promise.all(listUrls().map(fetchList)));
}

/** The lists as last saved on this phone, or null if there are none yet. */
export async function readSavedTokenList(): Promise<TokenMap | null> {
  const lists = await Promise.all(listUrls().map(readSaved));
  return lists.slice(1).some((list) => list.length > 0) ? mergeLists(lists) : null;
}

/** `lists` in the order of `listUrls`: the first is ranked by activity and checked by nobody. */
export function mergeLists(lists: TokenListItem[][]): TokenMap {
  const curatedKeys = new Set(lists.slice(1).flat().map(keyOf));
  const map: TokenMap = {};
  for (const item of lists.flat()) {
    if (!item.code || !item.icon) continue;
    const codeKey = item.code.toUpperCase();
    const fullKey = keyOf(item);
    const t = { ...item, curated: curatedKeys.has(fullKey) };
    if (!map[fullKey]) map[fullKey] = t;
    if (!map[codeKey]) map[codeKey] = t; // symbol-only fallback, first occurrence wins
  }
  return map;
}
