import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

/**
 * Dashboard choices kept on this phone: whether balances are hidden, and which
 * banners have been closed. Not per account, like the display currency.
 */
const STORAGE_KEY = 'latch.dashboard-prefs.v1';

interface SavedPrefs {
  balanceHidden: boolean;
  closedBanners: string[];
}

interface DashboardPrefsState extends SavedPrefs {
  rehydrate: () => Promise<void>;
  toggleBalance: () => void;
  closeBanner: (id: string) => void;
}

export const useDashboardPrefsStore = create<DashboardPrefsState>((set, get) => {
  const save = (next: Partial<SavedPrefs>) => {
    set(next);
    const { balanceHidden, closedBanners } = get();
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ balanceHidden, closedBanners })).catch(
      () => {},
    );
  };

  return {
    balanceHidden: false,
    closedBanners: [],

    rehydrate: async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<SavedPrefs>;
        set({
          balanceHidden: saved.balanceHidden === true,
          closedBanners: Array.isArray(saved.closedBanners) ? saved.closedBanners : [],
        });
      } catch {
        // We can't tell what they chose, so don't show a balance they may have
        // hidden.
        set({ balanceHidden: true });
      }
    },

    toggleBalance: () => save({ balanceHidden: !get().balanceHidden }),

    closeBanner: (id) => save({ closedBanners: [...new Set([...get().closedBanners, id])] }),
  };
});

export const hydrateDashboardPrefs = () => useDashboardPrefsStore.getState().rehydrate();
