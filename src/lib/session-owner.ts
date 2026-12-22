import { Buffer } from 'buffer';

/**
 * Whether a saved wallet sign-in belongs to this address. Only one is saved, and
 * it isn't replaced when you switch accounts. The server checks the token
 * properly; this only decides whether it's worth sending. Unreadable means no.
 */
export function isSessionFor(token: string, address: string | null | undefined): boolean {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return !!address && JSON.parse(Buffer.from(payload, 'base64').toString('utf8')).sub === address;
  } catch {
    return false;
  }
}
