import { Asset } from '@stellar/stellar-sdk';

import type { TokenMap } from '../api/token-list';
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

const nativeContractId = () => Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE);

/**
 * Whether a token is the real one behind its code. Anyone can issue a token
 * called USDC, and any contract can call itself USDC or XLM, so a price or logo
 * may only be shown for an issuer or contract we know. With neither, only XLM.
 */
export function isVerifiedToken(
  token: { code: string; issuer?: string; sacContractId?: string },
  list: TokenMap | undefined,
): boolean {
  const { code, issuer, sacContractId } = token;
  if (issuer) {
    return (
      getWellKnownTokens().some((t) => t.code === code && t.issuer === issuer) ||
      list?.[`${code.toUpperCase()}:${issuer}`]?.curated === true
    );
  }
  if (!sacContractId) return code === 'XLM';
  if (sacContractId === nativeContractId()) return code === 'XLM';
  return (
    getWellKnownTokens().some((t) => t.code === code && tokenContractId(t) === sacContractId) ||
    Object.values(list ?? {}).some(
      (t) =>
        t.curated &&
        t.code === code &&
        (t.contract === sacContractId ||
          (!!t.issuer && tokenContractId({ code: t.code, issuer: t.issuer }) === sacContractId)),
    )
  );
}

/** A token's price entry, or undefined when it isn't known to be the real token. */
export function priceOf<P>(
  prices: Record<string, P> | undefined,
  token: { code: string; unverified?: boolean } | null | undefined,
): P | undefined {
  return token && !token.unverified ? prices?.[token.code] : undefined;
}
