/**
 * hidden-tokens.ts — keeps unasked-for tokens off the main screens.
 *
 * Contract accounts need no trustline, so anyone can send one any token. A token
 * that isn't one we ship stays hidden until the person chooses it: by adding it,
 * through a trustline on their old account, or by switching it on.
 */
import type { TokenConfig } from '../constants/known-tokens';
import { isVerifiedToken, nativeContractId, tokenContractId } from './token-trust';

export { tokenContractId };

/** Contract id → the person's own choice to show or hide that token. */
export type TokenVisibility = Record<string, boolean>;

/**
 * Whether the person asked to see this token: their last choice, or they added
 * it themselves (`chosen`: tokens they added and their old account's trustlines).
 */
function isChosen(id: string | null, visibility: TokenVisibility, chosen: TokenConfig[]): boolean {
  if (!id) return false;
  return visibility[id] ?? chosen.some((t) => tokenContractId(t) === id);
}

export function splitHiddenTokens<T extends { sacContractId: string; unverified?: boolean }>(
  tokens: T[],
  visibility: TokenVisibility,
  chosen: TokenConfig[],
): { visible: T[]; hidden: T[] } {
  const isVisible = (t: T) => !t.unverified || isChosen(t.sacContractId, visibility, chosen);
  return { visible: tokens.filter(isVisible), hidden: tokens.filter((t) => !isVisible(t)) };
}

/**
 * A row moving a contract token that isn't a Stellar asset: it has a contract
 * but no issuer and isn't XLM. Those are on hold and never shown, including
 * rows an earlier version saved.
 */
function isOnHold(p: { assetType?: string; assetIssuer?: string; assetContract?: string }) {
  return (
    !!p.assetContract &&
    !p.assetIssuer &&
    p.assetType !== 'native' &&
    p.assetContract !== nativeContractId()
  );
}

/**
 * Leaves out payments that brought in a hidden token, and any row of a token
 * on hold. Anything else the account did itself stays, whatever the token.
 * Nothing downloaded is needed to decide, so a slow network never hides a real
 * payment.
 */
export function withoutHiddenPayments<
  P extends {
    txType: string;
    assetType?: string;
    assetCode?: string;
    assetIssuer?: string;
    assetContract?: string;
  },
>(payments: P[], visibility: TokenVisibility, chosen: TokenConfig[]): P[] {
  return payments.filter((p) => {
    const { txType, assetCode, assetIssuer, assetContract } = p;
    if (isOnHold(p)) return false;
    if (txType !== 'receive' || (!assetIssuer && !assetContract)) return true;
    const token = { code: assetCode ?? 'XLM', issuer: assetIssuer, sacContractId: assetContract };
    return isVerifiedToken(token) || isChosen(tokenContractId(token), visibility, chosen);
  });
}
