/**
 * A token amount for lists: 2 decimals, or enough to show the first two
 * non-zero digits when it's under 1, so dust never reads as an empty wallet.
 * Cut off rather than rounded, so a list never shows more than you have. The
 * transaction details page shows the exact figure.
 */
export function formatTokenAmount(amount: string): string {
  // Number() only to turn exponent notation like 1e-7 into plain digits.
  const plain = /e/i.test(amount) ? Number(amount).toFixed(7) : amount;
  const [whole, fraction = ''] = plain.split('.');
  const zeros = fraction.match(/^0*/)![0].length;
  const isSmall = Number(whole) === 0 && zeros < fraction.length;
  const digits = isSmall ? Math.min(7, Math.max(2, zeros + 2)) : 2;
  const value = Number(`${whole}.${fraction.slice(0, digits)}`);
  return (Number.isFinite(value) ? value : 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  });
}
