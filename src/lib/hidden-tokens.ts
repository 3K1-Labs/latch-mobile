/**
 * hidden-tokens.ts — keeps unasked-for tokens off the main screens.
 *
 * Contract accounts need no trustline, so anyone can send one any token. One we
 * can't vouch for stays hidden until the person chooses to show it.
 */
import type { TokenMap } from '../api/token-list';
import type { TokenConfig } from '../constants/known-tokens';
import { isVerifiedToken, tokenContractId } from './token-trust';

export { tokenContractId };

/** Contract id → the person's own choice to show or hide that token. */
export type TokenVisibility = Record<string, boolean>;

/** Whether the person asked to see this token: their last choice, or they added it themselves. */
function isChosen(id: string | null, visibility: TokenVisibility, tracked: TokenConfig[]): boolean {
  if (!id) return false;
  return visibility[id] ?? tracked.some((t) => tokenContractId(t) === id);
}

export function splitHiddenTokens<T extends { sacContractId: string; unverified?: boolean }>(
  tokens: T[],
  visibility: TokenVisibility,
  tracked: TokenConfig[],
): { visible: T[]; hidden: T[] } {
  const isVisible = (t: T) => !t.unverified || isChosen(t.sacContractId, visibility, tracked);
  return { visible: tokens.filter(isVisible), hidden: tokens.filter((t) => !isVisible(t)) };
}

/**
 * Leaves out payments that brought in a hidden token. Anything the account did
 * itself stays, whatever the token. Until a token list has loaded nothing is
 * left out: real tokens can't be told apart yet, and hiding them would lose them.
 */
export function withoutHiddenPayments<
  P extends { txType: string; assetCode?: string; assetIssuer?: string; assetContract?: string },
>(
  payments: P[],
  list: TokenMap | undefined,
  visibility: TokenVisibility,
  tracked: TokenConfig[],
): P[] {
  if (!list) return payments;
  return payments.filter(({ txType, assetCode, assetIssuer, assetContract }) => {
    if (txType !== 'receive' || (!assetIssuer && !assetContract)) return true;
    const token = { code: assetCode ?? 'XLM', issuer: assetIssuer, sacContractId: assetContract };
    return isVerifiedToken(token, list) || isChosen(tokenContractId(token), visibility, tracked);
  });
}
