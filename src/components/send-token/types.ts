import type { TokenBalance } from '@/src/hooks/use-portfolio';

export type SendToken = TokenBalance;
export type Recipient = { address: string; label?: string };
export type SendStatus = 
  | 'initial'
  | 'sending'
  /** Submitted with no clear answer yet. Ends as 'success' or 'error', never in between. */
  | 'checking'
  | 'success'
  /** Certain that nothing was sent. */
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
