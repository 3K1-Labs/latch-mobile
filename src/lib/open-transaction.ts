import type { StellarPayment } from '@/src/hooks/use-stellar-transactions';
import { router } from 'expo-router';

/** Opens the details of a row in Activity or on the dashboard. */
export function openTransaction(tx: StellarPayment) {
  router.push({
    pathname: '/transaction/[id]',
    params: {
      id: tx.id,
      hash: tx.transactionHash,
      from: tx.from,
      to: tx.to,
      amount: tx.amount,
      assetCode: tx.assetCode ?? 'XLM',
      assetIssuer: tx.assetIssuer,
      assetContract: tx.assetContract,
      createdAt: tx.createdAt,
      feeAmount: tx.networkFee?.amount,
      feeCode: tx.networkFee?.code,
      soldAmount: tx.swap?.from.amount,
      soldCode: tx.swap?.from.code,
      soldIssuer: tx.swap?.from.issuer,
      soldContract: tx.swap?.from.contract,
    },
  });
}
