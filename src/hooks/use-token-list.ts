import { useQuery } from '@tanstack/react-query';
import { fetchTokenList, readSavedTokenList } from '../api/token-list';
import { getWellKnownTokens } from '../constants/known-tokens';
import { isVerifiedToken } from '../lib/token-trust';

const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;

export function useTokenList() {
  const saved = useQuery({
    queryKey: ['token-list', 'saved'],
    queryFn: readSavedTokenList,
    staleTime: Infinity,
  });
  const query = useQuery({
    queryKey: ['token-list'],
    queryFn: fetchTokenList,
    staleTime: TWENTY_FOUR_HOURS,
    gcTime: TWENTY_FOUR_HOURS * 2,
  });
  // The saved copy fills in until the download lands.
  return { ...query, data: query.data ?? saved.data ?? undefined };
}

/** Whether this is the real token behind the code, so its price and logo apply. */
export function useIsVerifiedToken(token: {
  code: string;
  issuer?: string;
  sacContractId?: string;
}): boolean {
  return isVerifiedToken(token);
}

const SHIPPED_ICONS: Record<string, string> = {
  USDC: 'https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/Brand/USDC/USDC-icon_128x128.png',
  EURC: 'https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/Brand/EURC/EURC-icon_128x128.png',
};

/**
 * A token's logo, or null for its first letter. The tokens we ship use their
 * own; any other Stellar asset uses the logo a token list gives for exactly its
 * code and issuer, which is its own and not one borrowed from a token with the
 * same name. A token known only by its contract gets the letter.
 */
export function useTokenIcon(
  code?: string,
  issuer?: string,
  sacContractId?: string,
): string | null {
  const { data } = useTokenList();
  if (!code) return null;
  const verified = isVerifiedToken({ code, issuer, sacContractId });
  // XLM's logo is bundled: TokenIcon shows it for null when the token is real.
  if (code === 'XLM' && verified) return null;
  if (verified && SHIPPED_ICONS[code]) return SHIPPED_ICONS[code];
  // A fake XLM, USDC or EURC never gets a logo, even its own: it could be a copy.
  const upper = code.toUpperCase();
  if (!issuer || upper === 'XLM' || SHIPPED_ICONS[upper]) return null;
  return data?.[`${upper}:${issuer}`]?.icon ?? null;
}

// The token lists give these only their code as a name.
const EXTRA_TOKEN_NAMES: Record<string, string> = {
  'AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA': 'Aquarius',
};

/**
 * A token's full name, or null when we don't know one worth showing. Matched by
 * issuer as well as code: anyone can issue a token called USDC, and a copy must
 * not be labelled "USD Coin".
 */
export function useTokenName(code: string, issuer?: string): string | null {
  const { data } = useTokenList();
  if (!issuer) return code === 'XLM' ? 'Stellar Lumens' : null;

  const name =
    EXTRA_TOKEN_NAMES[`${code}:${issuer}`] ??
    getWellKnownTokens().find((t) => t.code === code && t.issuer === issuer)?.name ??
    data?.[`${code.toUpperCase()}:${issuer}`]?.name;
  return name && name.toUpperCase() !== code.toUpperCase() ? name : null;
}
