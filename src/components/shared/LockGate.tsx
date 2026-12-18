import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { CommonActions } from 'expo-router/react-navigation';
import React, { useCallback } from 'react';

import Box from '@/src/components/shared/Box';
import { canShowWhileLocked, LOCK_SCREEN, useAppLockStore } from '@/src/store/app-lock';

interface Props {
  route: { name: string; params?: object };
  children: React.ReactElement;
}

const SendToLock = ({ routeName }: { routeName: string }) => {
  const router = useRouter();
  const navigation = useNavigation();
  useFocusEffect(
    useCallback(() => {
      useAppLockStore.getState().noteBlocked(routeName);
      if (navigation.getState()?.routes.some((r) => r.name === LOCK_SCREEN)) {
        // Back to the lock screen already open, keeping its failed-PIN count.
        router.dismissTo({ pathname: `/${LOCK_SCREEN}`, params: { mode: 'unlock' } });
        return;
      }
      // Clear every open page, so the lock screen has nothing behind it.
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: LOCK_SCREEN, params: { mode: 'unlock' } }],
        }),
      );
    }, [navigation, routeName, router]),
  );
  return <Box flex={1} backgroundColor="surfaceBase" />;
};

/**
 * Wraps every page in the root stack (see app/_layout.tsx). While the app is
 * locked a page is never mounted, however it was opened: link, notification or
 * dApp request.
 */
const LockGate = ({ route, children }: Props) => {
  const locked = useAppLockStore((s) => s.locked);
  if (locked && !canShowWhileLocked(route.name, route.params)) {
    return <SendToLock routeName={route.name} />;
  }
  return children;
};

export default LockGate;
