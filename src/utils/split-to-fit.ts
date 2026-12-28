// Average width of a character as a share of the text size.
const LETTERS = 0.72; // capitals and digits, as in an address, with room for a wide mix
const DIGITS = 0.62;
// How far the text may shrink before it moves to more rows instead.
const MIN_SHRINK = 0.75;

/**
 * Splits a long code, such as an address or memo, into even rows and picks the
 * text size that fits them. For values people copy by hand, where a hidden
 * character loses money, so show the rows without a line limit.
 */
export function splitToFit(
  value: string,
  { width, fontSize, minRows = 1 }: { width: number; fontSize: number; minRows?: number },
): { rows: string[]; fontSize: number } {
  const charWidth = /^\d+$/.test(value) ? DIGITS : LETTERS;
  const fits = Math.max(1, Math.floor(width / (fontSize * charWidth * MIN_SHRINK)));
  // Even rows: 56 characters with room for 20 become 19, 19, 18 rather than 20, 20, 16.
  const count = Math.max(minRows, Math.ceil(value.length / fits));
  const perRow = Math.max(1, Math.ceil(value.length / count));
  const rows: string[] = [];
  for (let i = 0; i < value.length; i += perRow) rows.push(value.slice(i, i + perRow));
  return {
    rows,
    fontSize: Math.min(fontSize, Math.max(width / (perRow * charWidth), fontSize * MIN_SHRINK)),
  };
}
