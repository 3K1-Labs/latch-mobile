import type { StellarPayment } from '@/src/hooks/use-stellar-transactions';

const legOf = (p: StellarPayment) => ({
  code: p.assetCode ?? 'XLM',
  issuer: p.assetIssuer,
  contract: p.assetContract,
  amount: p.amount,
});

/**
 * One row per swap. The chain records two payments, the token sold and the token
 * bought; they become the bought one's row, carrying both. A swap that isn't
 * exactly one of each is left as it was, so no movement of money is ever dropped.
 */
export function foldSwaps(payments: StellarPayment[], account: string): StellarPayment[] {
  const byHash = new Map<string, StellarPayment[]>();
  for (const p of payments) {
    if (p.txType !== 'swap' || !p.transactionHash) continue;
    byHash.set(p.transactionHash, [...(byHash.get(p.transactionHash) ?? []), p]);
  }

  return payments.flatMap((p): StellarPayment[] => {
    const legs = p.txType === 'swap' ? byHash.get(p.transactionHash) : undefined;
    if (legs?.length !== 2) return [p];
    const sold = legs.find((leg) => leg.from === account && leg.to !== account);
    const bought = legs.find((leg) => leg.to === account && leg.from !== account);
    if (!sold || !bought) return [p];
    return p === bought ? [{ ...p, swap: { from: legOf(sold), to: legOf(bought) } }] : [];
  });
}
