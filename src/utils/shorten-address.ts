const SHORT_ADDRESS_CHARS = 4;

/** The one way addresses are shortened for display: first 4, last 4. */
export function shortenAddress(address: string | null): string {
  if (!address) return '—';
  if (address.length <= SHORT_ADDRESS_CHARS * 2) return address;
  return `${address.slice(0, SHORT_ADDRESS_CHARS)}…${address.slice(-SHORT_ADDRESS_CHARS)}`;
}
