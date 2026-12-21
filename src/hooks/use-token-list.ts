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
  const { data } = useTokenList();
  return isVerifiedToken(token, data);
}

export function useTokenIcon(
  code?: string,
  issuer?: string,
  sacContractId?: string,
): string | null {
  const { data } = useTokenList();
  if (!code) return null;

  const codeKey = code.toUpperCase();

  // A lookalike must not wear the real token's logo, whether it copies an
  // asset's code or a contract calls itself USDC. Pass TokenIcon the code and
  // `unverified`, and it shows the first letter instead.
  if (!isVerifiedToken({ code, issuer, sacContractId }, data)) return null;

  // XLM uses the bundled stellar.png — returning null lets TokenIcon use its local fallback.
  if (codeKey === 'XLM') return null;
  if (codeKey === 'EURC') {
    return 'https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/Brand/EURC/EURC-icon_128x128.png';
  }
  if (codeKey === 'USDC') {
    return 'https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/Brand/USDC/USDC-icon_128x128.png';
  }

  const fullKey = issuer ? `${codeKey}:${issuer}` : null;

  const stellarIcon = data && ((fullKey && data[fullKey]?.icon) || data[codeKey]?.icon);
  if (stellarIcon) {
    return stellarIcon;
  } else {
    // Stellar lists only cover Stellar-native assets. Fall back to CoinCap CDN for
    // major crypto symbols (BTC, ETH, SOL, etc.). TokenIcon's onError handles 404s.
    return `https://assets.coincap.io/assets/icons/${codeKey.toLowerCase()}@2x.png`;
  }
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
