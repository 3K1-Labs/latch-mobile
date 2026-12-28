import AsyncStorage from '@react-native-async-storage/async-storage';

import { isDepositIntentExpired, type DepositIntent } from '@/src/api/latch-auth';

const KEY_PREFIX = 'latch.exchangeAddress.v1:';
const keyFor = (network: string, account: string) => `${KEY_PREFIX}${network}:${account}`;

/**
 * The shared G-address and memo an exchange can pay into, saved so someone can
 * leave the app to paste them and come back to the same ones. An expired memo is
 * never returned: money sent with one isn't credited to the person.
 */
export async function loadExchangeAddress(
  network: string,
  account: string,
): Promise<DepositIntent | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(network, account));
    const saved = raw ? (JSON.parse(raw) as DepositIntent) : null;
    if (!saved?.memo_id || !saved.pool_address || isDepositIntentExpired(saved.expires_at)) {
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

export async function saveExchangeAddress(
  network: string,
  account: string,
  intent: DepositIntent,
): Promise<void> {
  await AsyncStorage.setItem(keyFor(network, account), JSON.stringify(intent)).catch(() => {});
}

export async function forgetExchangeAddresses(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(KEY_PREFIX)));
  } catch {}
}

const HOUR = 60 * 60 * 1000;

/** "7 days", "1 day", "5 hours", "1 hour": what's left before the memo stops working. */
export const timeLeft = (iso: string, now = Date.now()) => {
  const ms = Math.max(0, new Date(iso).getTime() - now);
  if (ms >= 24 * HOUR) {
    // Down, never up: "2 days" must not show when only a day and a half is left.
    // The minute's grace keeps a memo issued just now at "7 days", not "6 days".
    const days = Math.floor((ms + 60 * 1000) / (24 * HOUR));
    return `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  const hours = Math.max(1, Math.ceil(ms / HOUR));
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};
