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
  useDashboardPrefsStore.setState({ balanceHidden: false, closedBanners: [] });
});

it('shows the balance on a new install', async () => {
  getItem.mockResolvedValue(null);
  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState().balanceHidden).toBe(false);
});

it('remembers a hidden balance and closed banners', async () => {
  useDashboardPrefsStore.getState().toggleBalance();
  useDashboardPrefsStore.getState().closeBanner('swap');
  getItem.mockResolvedValue(setItem.mock.lastCall![1]);
  useDashboardPrefsStore.setState({ balanceHidden: false, closedBanners: [] });

  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState()).toMatchObject({
    balanceHidden: true,
    closedBanners: ['swap'],
  });
});

it('hides the balance when the saved choice cannot be read', async () => {
  getItem.mockRejectedValue(new Error('storage unavailable'));
  await hydrateDashboardPrefs();
  expect(useDashboardPrefsStore.getState().balanceHidden).toBe(true);
});
