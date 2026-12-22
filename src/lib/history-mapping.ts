import type { HistoryStateChange } from '../api/wallet-backend';
import type { StellarPayment } from '../hooks/use-stellar-transactions';

export type AssetInfo = {
  code?: string;
  assetType: string;
  issuer?: string;
  contract?: string;
  /** Not shown at all. */
  skip?: boolean;
};
export type AssetInfoLookup = (tokenId: string | undefined) => AssetInfo;

/**
 * Wallet-backend state-change edges → unclassified payments. Only
 * balance-affecting changes are kept. The counterparty is the opposite balance
 * change on the same operation, for the same token, on a different account.
 */
export function mapHistoryToPayments(
  edges: { node: HistoryStateChange }[],
  cAddress: string,
  assetInfoFor: AssetInfoLookup,
): StellarPayment[] {
  const out: StellarPayment[] = [];

  for (const { node: change } of edges) {
    if (change.type.toUpperCase() !== 'BALANCE') continue;

    const reason = change.reason.toUpperCase();
    const isCredit = reason === 'CREDIT' || reason === 'MINT';
    const isDebit = reason === 'DEBIT' || reason === 'BURN';
    if (!isCredit && !isDebit) continue;

    const counter = change.operation?.stateChanges.edges.find(({ node: c }) => {
      const r = c.reason.toUpperCase();
      const opposite = isCredit ? r === 'DEBIT' || r === 'BURN' : r === 'CREDIT' || r === 'MINT';
      return (
        opposite &&
        c.account.address !== cAddress &&
        c.tokenId === change.tokenId &&
        c.type.toUpperCase() === 'BALANCE'
      );
    });
    const counterAddress = counter?.node.account.address ?? '';
    const info = assetInfoFor(change.tokenId);
    if (info.skip) continue;

    out.push({
      // A swap or path payment debits one token and credits another in the
      // same operation, so both state changes share operation.id — suffix
      // with tokenId/reason to keep each row's FlatList key unique.
      id: `${change.operation?.id?.toString() ?? change.transaction.hash}_${change.tokenId ?? 'native'}_${reason}`,
      transactionHash: change.transaction.hash,
      type: change.operation?.operationType ?? 'unknown',
      txType: 'unknown',
      from: isCredit ? counterAddress : cAddress,
      to: isCredit ? cAddress : counterAddress,
      amount: change.amount ?? '0',
      assetType: info.assetType,
      assetCode: info.code,
      assetIssuer: info.issuer,
      assetContract: info.contract,
      createdAt: change.ledgerCreatedAt,
    });
  }

  return out;
}

/**
 * Tokens as read from the chain (token-identity.ts), with our own list for any
 * that couldn't be read. A token we know nothing about is called "Unknown", never
 * XLM, and keeps its contract so it can't pass for a real one. A contract token
 * that isn't a Stellar asset is left out for now (`skip`).
 */
export function assetInfoFromIdentities(
  identities: Map<string, { code: string; issuer?: string; custom?: boolean }>,
  sacInfo: Map<string, { code: string; assetType: string }>,
): AssetInfoLookup {
  const fromList = assetInfoFromSacMap(sacInfo);
  return (tokenId) => {
    if (!tokenId) return { assetType: 'native' };
    const token = identities.get(tokenId);
    if (token?.custom) return { assetType: 'credit_alphanum4', skip: true };
    if (token && !token.issuer) return { assetType: 'native', contract: tokenId };
    if (token) {
      return {
        code: token.code,
        issuer: token.issuer,
        assetType: 'credit_alphanum4',
        contract: tokenId,
      };
    }
    const listed = fromList(tokenId);
    return listed.assetType === 'native'
      ? { assetType: 'native', contract: tokenId }
      : { ...listed, code: listed.code ?? 'Unknown', contract: tokenId };
  };
}

export function assetInfoFromSacMap(
  sacInfo: Map<string, { code: string; assetType: string }>,
): AssetInfoLookup {
  return (tokenId) => {
    if (!tokenId) return { assetType: 'native' };
    const info = sacInfo.get(tokenId);
    if (!info) return { assetType: 'credit_alphanum4' };
    return info.code === 'XLM' ? { assetType: 'native' } : { code: info.code, assetType: info.assetType };
  };
}
