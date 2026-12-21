// Each token's brand colour, for the light round the Swap button. Cosmetic only.
const TOKEN_COLORS: Record<string, string> = {
  XLM: '#FFC508',
  USDC: '#2775CA',
  EURC: '#2775CA',
  USDT: '#26A17B',
  AQUA: '#9F2FFF',
  BTC: '#F7931A',
  ETH: '#627EEA',
  SOL: '#9945FF',
  XRP: '#0085C0',
  DOT: '#E6007A',
  ADA: '#0033AD',
};

/** Brand yellow and green, for tokens without a colour of their own. */
export const FALLBACK_FROM = '#FFC508';
export const FALLBACK_TO = '#76B101';

/** A token's colour, or `fallback` for one we don't know or can't vouch for. */
export function tokenColor(code: string | undefined, fallback: string): string {
  if (!code) return fallback;
  return TOKEN_COLORS[code.toUpperCase()] ?? fallback;
}
