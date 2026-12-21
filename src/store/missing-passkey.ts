import { router } from 'expo-router';
import { create } from 'zustand';

import { findPasskeyMissing, isPasskeyCancelled } from '@/src/lib/passkey-failure';
import { useWalletStore } from '@/src/store/wallet';

interface MissingPasskey {
  smartAccountAddress: string;
  /** Approving for a shared wallet, which lists the missing passkey itself as a member. */
  shared: boolean;
}

/** What the missing-passkey sheet is about. Kept here, not in its link, so a link can't open it. */
export const useMissingPasskeyStore = create<{ request: MissingPasskey | null }>(() => ({
  request: null,
}));

/**
 * Call first when something that needs approval fails. Returns true when the
 * screen has nothing to report: the person cancelled, or their passkey is
 * missing and the sheet that explains it is now open. Either way nothing was approved.
 */
export function handlePasskeyStop(err: unknown, { shared = false } = {}): boolean {
  const missing = findPasskeyMissing(err);
  if (missing) {
    const address = useWalletStore.getState().accounts[missing.listIndex]?.smartAccountAddress;
    if (!address) return false;
    useMissingPasskeyStore.setState({ request: { smartAccountAddress: address, shared } });
    router.push('/missing-passkey');
    return true;
  }
  return isPasskeyCancelled(err);
}
