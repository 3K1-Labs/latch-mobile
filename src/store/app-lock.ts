import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

import { SECURE_KEYS } from '@/src/store/wallet';

/**
 * Pages the app opens by itself (a dApp request, a tapped notification). If one
 * arrives while locked it waits, and opens after the unlock. Anything else that
 * was blocked is dropped.
 */
const RESUMABLE = [
  'wc-session-proposal',
  'wc-session-request',
  'pending-approval',
  'notification',
] as const;
type Resumable = (typeof RESUMABLE)[number];

interface AppLockState {
  locked: boolean;
  resume: Resumable | null;
  lock: () => void;
  /** Call only after Face ID / fingerprint or the PIN has succeeded. */
  unlock: () => void;
  noteBlocked: (routeName: string) => void;
}

/** Memory only, and locked until hydrateAppLock proves there is nothing to lock. */
export const useAppLockStore = create<AppLockState>((set) => ({
  locked: true,
  resume: null,
  lock: () => set({ locked: true, resume: null }),
  unlock: () => set({ locked: false, resume: null }),
  noteBlocked: (routeName) => {
    const resume = RESUMABLE.find((name) => name === routeName);
    if (resume) set({ resume });
  },
}));

/** Runs before the first page renders. A failed read leaves the app locked. */
export async function hydrateAppLock(): Promise<void> {
  try {
    if (!(await SecureStore.getItemAsync(SECURE_KEYS.SMART_ACCOUNT))) {
      useAppLockStore.getState().unlock();
    }
  } catch {
    // Stay locked.
  }
}

export const LOCK_SCREEN = '(auth)/biometric';

/** The only pages that may show while locked: the splash and the unlock screen. */
export const canShowWhileLocked = (routeName: string, params?: object): boolean =>
  routeName === 'index' ||
  (routeName === LOCK_SCREEN && (params as { mode?: unknown } | undefined)?.mode === 'unlock');
