/**
 * The one way addresses are shortened for display: first 4, last 4. Pass more
 * `chars` only where someone is about to approve the address.
 */
export function shortenAddress(address: string | null, chars = 4): string {
  if (!address) return '—';
  if (address.length <= chars * 2) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}
