import {
  notificationKind,
  notificationRoute,
  showsInNotifications,
} from '@/src/lib/notification-kinds';

describe('notification kinds', () => {
  it('keeps money movements and cosign self-notices out of the list', () => {
    for (const type of [
      'transaction_relayed',
      'funding_completed',
      'cosign_created',
      'cosign_signed',
      'cosign_submitted',
      'cosign_cancelled',
    ]) {
      expect(showsInNotifications(type)).toBe(false);
    }
    for (const type of ['signer_added', 'recovery_initiated', 'announcement', 'new_type']) {
      expect(showsInNotifications(type)).toBe(true);
    }
  });

  it('groups types into kinds, with unknown types as other', () => {
    expect(notificationKind('signer_removed')).toBe('security');
    expect(notificationKind('recovery_initiated')).toBe('security');
    expect(notificationKind('announcement')).toBe('news');
    expect(notificationKind('something_new')).toBe('other');
  });

  it('opens the screen each kind is about', () => {
    expect(notificationRoute('signer_added')).toBe('/account-signers');
    expect(notificationRoute('funding_completed')).toBe('/(tabs)/history');
    expect(notificationRoute('recovery_initiated')).toBeNull();
    expect(notificationRoute('announcement')).toBeNull();
  });
});
