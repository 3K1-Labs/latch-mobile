import { hydrateDashboardPrefs, useDashboardPrefsStore } from '@/src/store/dashboard-prefs';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(() => Promise.resolve()),
}));

const getItem = jest.mocked(AsyncStorage.getItem);
const setItem = jest.mocked(AsyncStorage.setItem);

beforeEach(() => {
  jest.clearAllMocks();
  useDashboardPrefsStore.setState({ balanceHidden: false, closedBanners: {}, hasSwapped: false, tokenVisibility: {}, qrColor: 'yellow' });
});

it('shows the balance on a new install', async () => {
  getItem.mockResolvedValue(null);
  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState().balanceHidden).toBe(false);
});

/** Closes the app and opens it again with whatever was last saved. */
async function restart() {
  getItem.mockResolvedValue(setItem.mock.lastCall![1]);
  useDashboardPrefsStore.setState({ balanceHidden: false, closedBanners: {}, hasSwapped: false, tokenVisibility: {}, qrColor: 'yellow' });
  await hydrateDashboardPrefs();
  return useDashboardPrefsStore.getState();
}

it('remembers a hidden balance and a swap', async () => {
  useDashboardPrefsStore.getState().toggleBalance();
  useDashboardPrefsStore.getState().markSwapped();
  expect(await restart()).toMatchObject({ balanceHidden: true, hasSwapped: true });
});

it('brings a closed banner back after 7 days, unless it was closed for good', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  const start = Date.now();
  const now = jest.spyOn(Date, 'now').mockReturnValue(start);
  useDashboardPrefsStore.getState().closeBanner('swap');
  useDashboardPrefsStore.getState().closeBanner('session-keys', { forGood: true });

  now.mockReturnValue(start + 6 * DAY);
  expect(Object.keys((await restart()).closedBanners)).toEqual(['swap', 'session-keys']);

  now.mockReturnValue(start + 7 * DAY);
  expect(Object.keys((await restart()).closedBanners)).toEqual(['session-keys']);
  now.mockRestore();
});

it('shows banners again when they were saved in the old list format', async () => {
  getItem.mockResolvedValue(JSON.stringify({ balanceHidden: true, closedBanners: ['swap'] }));
  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState()).toMatchObject({
    balanceHidden: true,
    closedBanners: {},
  });
});

it('hides the balance when the saved choice cannot be read', async () => {
  getItem.mockRejectedValue(new Error('storage unavailable'));
  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState().balanceHidden).toBe(true);
});

it('remembers which unverified tokens to show', async () => {
  useDashboardPrefsStore.getState().setTokenVisible('CTOKEN', true);
  expect((await restart()).tokenVisibility).toEqual({ CTOKEN: true });
});

it('remembers the QR colour, and ignores one that no longer exists', async () => {
  useDashboardPrefsStore.getState().setQrColor('green');
  expect((await restart()).qrColor).toBe('green');

  getItem.mockResolvedValue(JSON.stringify({ qrColor: 'purple' }));
  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState().qrColor).toBe('yellow');
});

it('forgets which tokens to show, for the next wallet on this phone', async () => {
  useDashboardPrefsStore.getState().setTokenVisible('CSPAM', true);
  useDashboardPrefsStore.getState().forgetTokenVisibility();
  expect((await restart()).tokenVisibility).toEqual({});
});
