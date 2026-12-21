const DECIMALS = 7;

/** "1.5" → 15000000n. Reads digits, not floats, so a full balance survives exactly. */
export function toRawAmount(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt((whole || '0') + fraction.slice(0, DECIMALS).padEnd(DECIMALS, '0'));
}

/** 15000000n → "1.5" */
export function fromRawAmount(raw: bigint): string {
  const digits = raw.toString().padStart(DECIMALS + 1, '0');
  const fraction = digits.slice(-DECIMALS).replace(/0+$/, '');
  return digits.slice(0, -DECIMALS) + (fraction ? `.${fraction}` : '');
}

/** The most that can be sent once `feeRaw` is set aside, or null if the fee takes it all. */
export function maxSendable(balance: string, feeRaw: string | bigint): string | null {
  const left = toRawAmount(balance) - BigInt(feeRaw);
  return left > 0n ? fromRawAmount(left) : null;
}

/** Adds thousands commas and keeps the decimals as typed, so "1000." stays "1,000." */
export function groupAmount(amount: string): string {
  const [whole, ...fraction] = amount.split('.');
  return [whole.replace(/\B(?=(\d{3})+$)/g, ','), ...fraction].join('.');
}

/** Dollars to tokens, with only as many decimals as it takes to be right to the cent. */
export function usdToTokenAmount(usd: number, price: number): string {
  const decimals = Math.min(DECIMALS, Math.max(0, Math.ceil(Math.log10(price)) + 2));
  return fromRawAmount(toRawAmount((usd / price).toFixed(decimals)));
}
