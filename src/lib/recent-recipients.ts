import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Who each account has sent to from this phone, newest first.
 *
 * Remembered at send time because chain history can't be trusted for this: the
 * wallet pays its own network fee, so every transfer also moves a little to the
 * fee contract, and the two look alike. Offering that contract as a recent
 * recipient would invite someone to send it real money.
 */
const SAVED_UNDER = 'latch.recent-recipients.v1';
const KEEP = 10;

type Saved = Record<string, string[]>;

async function read(): Promise<Saved> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(SAVED_UNDER)) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

export async function getRecentRecipients(account: string): Promise<string[]> {
  const list = (await read())[account];
  return Array.isArray(list) ? list : [];
}

export async function rememberRecipient(account: string, recipient: string): Promise<void> {
  const saved = await read();
  const others = (saved[account] ?? []).filter((a) => a !== recipient);
  saved[account] = [recipient, ...others].slice(0, KEEP);
  await AsyncStorage.setItem(SAVED_UNDER, JSON.stringify(saved));
}

export const forgetRecentRecipients = () => AsyncStorage.removeItem(SAVED_UNDER);

interface Transfer {
  transactionHash: string;
  txType: string;
  from: string;
  to: string;
  isNetworkFee?: boolean;
}

/**
 * Remembered recipients first, then any from chain history that are certain:
 * transactions where money left the account exactly once, so there was no fee
 * payment to mistake for a person.
 */
export function pickRecentRecipients(
  account: string,
  remembered: string[],
  history: Transfer[],
): string[] {
  const outgoing = new Map<string, number>();
  for (const t of history) {
    if (t.from === account) {
      outgoing.set(t.transactionHash, (outgoing.get(t.transactionHash) ?? 0) + 1);
    }
  }
  const certain = history
    .filter((t) => t.txType === 'send' && !t.isNetworkFee && t.from === account && t.transactionHash)
    .filter((t) => outgoing.get(t.transactionHash) === 1)
    .map((t) => t.to);
  return [...new Set([...remembered, ...certain])].filter((a) => a !== account);
}
