/**
 * What the notifications screen shows, and where each kind leads.
 *
 * Money moving is Activity's job: it already lists every payment with its
 * amount and who it was with. The cosign kinds were only ever recorded for the
 * person who acted, so they told you what you had just done; other members of a
 * shared wallet hear about a request through a push that opens Pending.
 * latch-api no longer lists any of these; hiding them here as well covers a
 * server that hasn't been updated yet.
 */
export const HIDDEN_TYPES: ReadonlySet<string> = new Set([
  'transaction_relayed',
  'funding_completed',
  'cosign_created',
  'cosign_signed',
  'cosign_submitted',
  'cosign_cancelled',
]);

export type NotificationKind = 'security' | 'news' | 'other';

const KIND_BY_TYPE: Record<string, NotificationKind> = {
  signer_added: 'security',
  signer_removed: 'security',
  signer_attached: 'security',
  recovery_initiated: 'security',
  recovery_completed: 'security',
  backup_stored: 'security',
  announcement: 'news',
};

export function notificationKind(type: string): NotificationKind {
  return KIND_BY_TYPE[type] ?? 'other';
}

export function showsInNotifications(type: string): boolean {
  return !HIDDEN_TYPES.has(type);
}

/** The screen a notification opens, or null when reading it is enough. */
export function notificationRoute(type: string): '/account-signers' | '/(tabs)/history' | null {
  switch (type) {
    case 'signer_added':
    case 'signer_removed':
    case 'signer_attached':
      return '/account-signers';
    case 'transaction_relayed':
    case 'funding_completed':
    case 'cosign_submitted':
      return '/(tabs)/history';
    default:
      return null;
  }
}
