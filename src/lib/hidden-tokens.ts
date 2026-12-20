/**
 * hidden-tokens.ts — keeps unasked-for tokens off the main screens.
 *
 * Contract accounts need no trustline, so anyone can send one any token. One we
 * can't vouch for stays hidden until the person chooses to show it.
 */
import { Asset } from '@stellar/stellar-sdk';

import type { TokenMap } from '../api/token-list';
import { STELLAR_NETWORK_PASSPHRASE } from '../constants/config';
import type { TokenConfig } from '../constants/known-tokens';
import { isVerifiedToken } from './token-trust';

/** Contract id → the person's own choice to show or hide that token. */
export type TokenVisibility = Record<string, boolean>;

// Working out a contract id hashes the asset, and the token lists hold over a
// hundred. The passphrase keeps networks apart.
const ids = new Map<string, string>();

export function tokenContractId(t: {
  code: string;
  issuer?: string;
  sacContractId?: string;
}): string | null {
  if (t.sacContractId) return t.sacContractId;
  if (!t.issuer) return null;
  const key = `${STELLAR_NETWORK_PASSPHRASE}|${t.code}:${t.issuer}`;
  let id = ids.get(key);
  if (!id) {
    try {
      id = new Asset(t.code, t.issuer).contractId(STELLAR_NETWORK_PASSPHRASE);
    } catch {
      return null;
    }
    ids.set(key, id);
  }
  return id;
}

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
 * itself stays, whatever the token.
 */
export function withoutHiddenPayments<
  P extends { txType: string; assetCode?: string; assetIssuer?: string },
>(
  payments: P[],
  list: TokenMap | undefined,
  visibility: TokenVisibility,
  tracked: TokenConfig[],
): P[] {
  return payments.filter(({ txType, assetCode, assetIssuer }) => {
    if (txType !== 'receive' || !assetCode || !assetIssuer) return true;
    const token = { code: assetCode, issuer: assetIssuer };
    return isVerifiedToken(token, list) || isChosen(tokenContractId(token), visibility, tracked);
  });
}
