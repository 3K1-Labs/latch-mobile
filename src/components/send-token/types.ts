import type { TokenBalance } from '@/src/hooks/use-portfolio';

export type SendToken = TokenBalance;
export type Recipient = { address: string; label?: string };
export type SendStatus = 
  | 'initial'
  | 'sending'
  /** Submitted, and the network is still settling it. */
  | 'pending'
  | 'success'
  /** Submitted, but we never heard back, so it may or may not have gone through. */
  | 'unconfirmed'
  | 'error';

export const NUMERIC_KEYS = [
  { num: '1' },
  { num: '2' },
  { num: '3' },
  { num: '4' },
  { num: '5' },
  { num: '6' },
  { num: '7' },
  { num: '8' },
  { num: '9' },
];
