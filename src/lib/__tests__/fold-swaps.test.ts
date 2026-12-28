import type { StellarPayment } from '@/src/hooks/use-stellar-transactions';
import { foldSwaps } from '../fold-swaps';

const ME = 'CME';
const row = (over: Partial<StellarPayment>): StellarPayment => ({
  id: 'x',
  transactionHash: 't1',
  type: 'transfer',
  txType: 'swap',
  from: ME,
  to: 'CPOOL',
  amount: '5',
  assetType: 'native',
  createdAt: '2026-12-21T03:18:00Z',
  ...over,
});
const sold = row({ id: 'sold' });
const bought = row({
  id: 'bought',
  from: 'CPOOL',
  to: ME,
  amount: '3.2',
  assetCode: 'USDC',
  assetIssuer: 'G1',
});

describe('foldSwaps', () => {
  it('shows a swap as one row carrying both sides', () => {
    expect(foldSwaps([sold, bought], ME)).toEqual([
      {
        ...bought,
        swap: {
          from: { code: 'XLM', issuer: undefined, amount: '5' },
          to: { code: 'USDC', issuer: 'G1', amount: '3.2' },
        },
      },
    ]);
  });

  it('keeps separate swaps separate, whatever order the sides arrive in', () => {
    const later = [bought, sold].map((p) => ({ ...p, id: `${p.id}2`, transactionHash: 't2' }));
    expect(foldSwaps([...later, sold, bought], ME).map((p) => p.id)).toEqual(['bought2', 'bought']);
  });

  it('never drops a row it cannot pair', () => {
    const extra = row({ id: 'extra', to: 'COTHER' });
    expect(foldSwaps([sold, bought, extra], ME)).toEqual([sold, bought, extra]);
    expect(foldSwaps([sold], ME)).toEqual([sold]);
    const payment = row({ id: 'pay', txType: 'send' });
    expect(foldSwaps([payment], ME)).toEqual([payment]);
  });
});
