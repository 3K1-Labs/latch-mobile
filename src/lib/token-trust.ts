import type { TokenMap } from '../api/token-list';
import { getWellKnownTokens } from '../constants/known-tokens';

/**
 * Whether a token is the real one behind its code. Anyone can issue a token
 * called USDC, so a price or logo may only be shown for an issuer we know.
 */
export function isVerifiedToken(
  token: { code: string; issuer?: string; sacContractId?: string },
  list: TokenMap | undefined,
): boolean {
  const { code, issuer, sacContractId } = token;
  if (!issuer) {
    if (!sacContractId) return code === 'XLM';
    return Object.values(list ?? {}).some((t) => t.curated && t.contract === sacContractId);
  }
  return (
    getWellKnownTokens().some((t) => t.code === code && t.issuer === issuer) ||
    list?.[`${code.toUpperCase()}:${issuer}`]?.curated === true
  );
}

/** A token's price entry, or undefined when it isn't known to be the real token. */
export function priceOf<P>(
  prices: Record<string, P> | undefined,
  token: { code: string; unverified?: boolean } | null | undefined,
): P | undefined {
  return token && !token.unverified ? prices?.[token.code] : undefined;
}
