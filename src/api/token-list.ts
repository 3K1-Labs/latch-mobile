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
}

/**
 * Keyed by "CODE:ISSUER" only. The lists supply logos and names and help find
 * older tokens; they never make a token real, so a name alone must never find
 * an entry: a copy would get the real token's logo.
 */
export type TokenMap = Record<string, TokenListItem>;

// Neither list is network-specific; only the stellar.expert one is.
const SHARED_LIST_URLS = [
  'https://lobstr.co/api/v1/sep/assets/curated.json',
  'https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json',
];

// Each list's last good copy, so logos still show while a list is down.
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
  const map = mergeLists(await Promise.all(listUrls().map(fetchList)));
  // Nothing downloaded and nothing saved: fail, so it's tried again soon rather
  // than an empty list being kept for a day.
  if (Object.keys(map).length === 0) throw new Error('No token list could be loaded');
  return map;
}

/** The lists as last saved on this phone, or null if there are none yet. */
export async function readSavedTokenList(): Promise<TokenMap | null> {
  const map = mergeLists(await Promise.all(listUrls().map(readSaved)));
  return Object.keys(map).length > 0 ? map : null;
}

/**
 * One entry per Stellar asset, the first list's copy winning. Contract tokens
 * that aren't Stellar assets have no issuer to tell copies apart by, and are
 * left out, as everywhere else for now.
 */
export function mergeLists(lists: TokenListItem[][]): TokenMap {
  const map: TokenMap = {};
  for (const item of lists.flat()) {
    if (!item?.code || !item.icon || !item.issuer) continue;
    const key = `${item.code.toUpperCase()}:${item.issuer}`;
    if (!map[key]) map[key] = item;
  }
  return map;
}
