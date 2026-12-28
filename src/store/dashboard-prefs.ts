import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { QR_COLORS, type QrColor } from '@/src/lib/qr-colors';
import type { TokenVisibility } from '@/src/lib/hidden-tokens';

/**
 * Dashboard choices kept on this phone: whether balances are hidden, which
 * banners have been closed, which unverified tokens to show, and the QR code's
 * colour. Not per account, like the display currency.
 */
const STORAGE_KEY = 'latch.dashboard-prefs.v1';

const BANNER_RETURNS_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

interface SavedPrefs {
  balanceHidden: boolean;
  /** Closed banner id → when it may show again, or null to keep it closed. */
  closedBanners: Record<string, number | null>;
  /** Set once a swap has been seen, so the swap banner never comes back. */
  hasSwapped: boolean;
  tokenVisibility: TokenVisibility;
  qrColor: QrColor;
}

interface DashboardPrefsState extends SavedPrefs {
  rehydrate: () => Promise<void>;
  toggleBalance: () => void;
  closeBanner: (id: string, options?: { forGood?: boolean }) => void;
  markSwapped: () => void;
  setTokenVisible: (contractId: string, visible: boolean) => void;
  setQrColor: (color: QrColor) => void;
  /** On logout: the next wallet on this phone starts with its own choices. */
  forgetTokenVisibility: () => void;
}

/** Banners whose wait is over are dropped here, so they return on the next start. */
function stillClosed(saved: unknown): Record<string, number | null> {
  // A list is the format from before banners could return.
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(saved as Record<string, number | null>).filter(
      ([, returnsAt]) => returnsAt === null || returnsAt > now,
    ),
  );
}

export const useDashboardPrefsStore = create<DashboardPrefsState>((set, get) => {
  const save = (next: Partial<SavedPrefs>) => {
    set(next);
    const { balanceHidden, closedBanners, hasSwapped, tokenVisibility, qrColor } = get();
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ balanceHidden, closedBanners, hasSwapped, tokenVisibility, qrColor }),
    ).catch(() => {});
  };

  return {
    balanceHidden: false,
    closedBanners: {},
    hasSwapped: false,
    tokenVisibility: {},
    qrColor: 'yellow',

    rehydrate: async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<SavedPrefs>;
        set({
          balanceHidden: saved.balanceHidden === true,
          closedBanners: stillClosed(saved.closedBanners),
          hasSwapped: saved.hasSwapped === true,
          tokenVisibility: saved.tokenVisibility ?? {},
          qrColor: saved.qrColor && saved.qrColor in QR_COLORS ? saved.qrColor : 'yellow',
        });
      } catch {
        // We can't tell what they chose, so don't show a balance they may have
        // hidden.
        set({ balanceHidden: true });
      }
    },

    toggleBalance: () => save({ balanceHidden: !get().balanceHidden }),

    closeBanner: (id, { forGood = false } = {}) =>
      save({
        closedBanners: {
          ...get().closedBanners,
          [id]: forGood ? null : Date.now() + BANNER_RETURNS_AFTER_MS,
        },
      }),

    markSwapped: () => {
      if (!get().hasSwapped) save({ hasSwapped: true });
    },

    setTokenVisible: (contractId, visible) =>
      save({ tokenVisibility: { ...get().tokenVisibility, [contractId]: visible } }),

    setQrColor: (qrColor) => save({ qrColor }),

    forgetTokenVisibility: () => save({ tokenVisibility: {} }),
  };
});

export const hydrateDashboardPrefs = () => useDashboardPrefsStore.getState().rehydrate();
