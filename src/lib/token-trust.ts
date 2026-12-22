import { Asset } from '@stellar/stellar-sdk';

import { STELLAR_NETWORK_PASSPHRASE } from '../constants/config';
import { getWellKnownTokens } from '../constants/known-tokens';

// Working out a contract id hashes the asset, and the token lists hold over a
// hundred. The passphrase keeps networks apart.
const ids = new Map<string, string>();

/** The token's contract: its own, or the one the network runs for a Stellar asset. */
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

export const nativeContractId = () => Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE);

/**
 * Whether a token is the real one behind its code: XLM, or a token the app
 * ships, matched by contract. Anyone can issue a token called USDC and any
 * contract can call itself USDC or XLM, so a price, a shipped logo or a place in
 * the total needs this. Nothing downloaded decides it, so a slow or failed
 * download can neither hide a real token nor let a fake through.
 */
export function isVerifiedToken(token: {
  code: string;
  issuer?: string;
  sacContractId?: string;
}): boolean {
  const id = tokenContractId(token);
  if (!id) return token.code === 'XLM' && !token.sacContractId;
  if (id === nativeContractId()) return token.code === 'XLM';
  return getWellKnownTokens().some((t) => t.code === token.code && tokenContractId(t) === id);
}

/** A token's price entry, or undefined when it isn't known to be the real token. */
export function priceOf<P>(
  prices: Record<string, P> | undefined,
  token: { code: string; unverified?: boolean } | null | undefined,
): P | undefined {
  return token && !token.unverified ? prices?.[token.code] : undefined;
}
