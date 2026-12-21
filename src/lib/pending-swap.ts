/**
 * pending-swap.ts — remembers a swap that was approved until the network says
 * for certain whether it went through. The checking itself is pending-send.ts's:
 * a swap carries the same one-time code as a payment.
 */
import { pendingStore, type PendingTx } from '@/src/lib/pending-send';

export interface PendingSwapLeg {
  code: string;
  /** As shown to the person, already formatted. */
  amount: string;
  iconUrl?: string;
}

export interface PendingSwap extends PendingTx {
  from: PendingSwapLeg;
  to: PendingSwapLeg;
}

const store = pendingStore<PendingSwap>('latch.pending-swaps.v1');

export const getPendingSwap = store.get;
export const savePendingSwap = store.save;
export const clearPendingSwap = store.clear;
export const forgetPendingSwaps = store.forget;
