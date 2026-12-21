import { Ionicons } from '@expo/vector-icons';
import { ANDROID_FONT_FILES } from '@/src/theme/fonts';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import NetInfo from '@react-native-community/netinfo';
import * as Sentry from '@sentry/react-native';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { IconRegistry } from '@ui-kitten/components';
import { EvaIconsPack } from '@ui-kitten/eva-icons';
import '@walletconnect/react-native-compat';
import { Buffer } from 'buffer';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { LogBox, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import 'react-native-reanimated';
import '../shim';
import { queryClient } from '../src/api/client';
import Box from '../src/components/shared/Box';
import LockGate from '../src/components/shared/LockGate';
import AppToast from '../src/components/toast/AppToast';
import { hydrateActiveNetwork } from '../src/constants/config';
import { EMAIL_BACKUP_LIVE } from '../src/constants/constants';
import { useDeviceIntegrity } from '../src/hooks/use-device-integrity';
import { useInactivityLock } from '../src/hooks/use-inactivity-lock';
import { useThemedStatusBar } from '../src/hooks/use-themed-status-bar';
// import { useNetworkStatus } from '../src/hooks/use-network-status';
import { useOtaUpdate } from '../src/hooks/use-ota-update';
import { useWalletConnect } from '../src/hooks/use-walletconnect';
import { useWalletConnectDeepLink } from '../src/hooks/use-walletconnect-deeplink';
import { hydrateAppLock } from '../src/store/app-lock';
import { hydrateAppearance } from '../src/store/appearance';
import { hydrateDashboardPrefs } from '../src/store/dashboard-prefs';
import { hydrateDisplayCurrency } from '../src/store/display-currency';
import { AppThemeProvider, useAppTheme } from '../src/theme/ThemeContext';

// Wire React Query's online/offline state to the device's actual connectivity.
// When offline, RQ pauses all queries and retries them once the device comes back.
onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) =>
    setOnline(state.isConnected !== false && state.isInternetReachable !== false),
  ),
);

global.Buffer = Buffer;

if (process.env.EXPO_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? 'development',
    // replaysSessionSampleRate: 0.1,
    // replaysOnErrorSampleRate: 1.0,
    // integrations: [Sentry.mobileReplayIntegration()],
    // Any non-dev build, not just production: a TestFlight/preview build is
    // precisely the case that can't be debugged locally, and console.* is
    // stripped there (metro.config.js drop_console), so Sentry is the only
    // channel left. `environment` still separates staging from production.
    enabled: !__DEV__,
    // A sampler, not a flat tracesSampleRate. Nothing here is auto-instrumented
    // — no navigation or HTTP integration is wired up — so today a flat rate
    // would behave identically. It would stop behaving identically the moment
    // someone adds navigation instrumentation, at which point a wallet starts
    // shipping a trace for every screen. Naming what we want to measure keeps
    // that decision explicit: account deployment is rare, slow, and the only
    // flow we need percentiles for.
    //
    // Only root spans reach the sampler; children inherit the decision, so
    // matching `deploy.account` also keeps its passkey/challenge/submit spans.
    tracesSampler: (ctx) =>
      typeof ctx.name === 'string' && ctx.name.startsWith('deploy.') ? 1 : 0,
  });
}

SplashScreen.preventAutoHideAsync();

if (__DEV__) {
  void import('../ReactotronConfig.js');
}

LogBox.ignoreAllLogs(true);

function RootLayoutContent() {
  const { isDark } = useAppTheme();
  useOtaUpdate();
  useWalletConnect();
  useWalletConnectDeepLink();
  // useNetworkStatus();
  useDeviceIntegrity();
  useThemedStatusBar();
  const recordActivity = useInactivityLock();

  return (
    <Box flex={1} onTouchStart={recordActivity}>
      <Stack
        screenOptions={{ headerShown: false }}
        screenLayout={({ route, children }) => <LockGate route={route}>{children}</LockGate>}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="send-token" />
        <Stack.Screen name="receive-token" />
        <Stack.Screen name="address-book" options={{ presentation: 'modal' }} />
        <Stack.Screen name="network-settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="notification" options={{ presentation: 'modal' }} />
        <Stack.Screen name="help-support" options={{ presentation: 'modal' }} />
        <Stack.Screen name="about" options={{ presentation: 'modal' }} />
        <Stack.Screen name="qrcode-scan" options={{ headerShown: false }} />
        <Stack.Screen name="filter-sheet" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" />
        <Stack.Screen name="account-info" />
        {/* Drawn as a sheet over the list it was opened from (dim + slide are in the screen). */}
        <Stack.Screen
          name="transaction/[id]"
          options={{ presentation: 'transparentModal', animation: 'fade' }}
        />
        {/* Over whichever screen needed an approval (see src/store/missing-passkey.ts). */}
        <Stack.Screen
          name="missing-passkey"
          options={{ presentation: 'transparentModal', animation: 'fade' }}
        />
        <Stack.Screen name="add-device" options={{ presentation: 'modal' }} />
        {/*
          gestureEnabled: false on both — each renders a ScrollView (added to
          keep long error/device lists from pushing their CTA button
          off-screen), and react-native-screens' interactive swipe-to-dismiss
          gesture can end up competing with that ScrollView's own pan gesture
          recognizer. Losing that race leaves touches on the presenting
          screen unhandled after dismissal, even via the in-app back button
          (not just an actual swipe) — reproduced on-device: navigating back
          out of account-signers.tsx left the whole app unresponsive to
          taps until it was killed and relaunched. Disabling the interactive
          gesture removes the competing recognizer; the in-app back button is
          unaffected and remains the only way to dismiss.
        */}
        <Stack.Screen name="add-backup-signer" options={{ presentation: 'modal', gestureEnabled: false }} />
        <Stack.Screen name="account-signers" options={{ presentation: 'modal', gestureEnabled: false }} />
        <Stack.Screen name="pair-show-code" options={{ headerShown: false }} />
        <Stack.Screen name="pair-enter-code" options={{ headerShown: false }} />
        <Stack.Screen name="pair-show-qr" options={{ headerShown: false }} />
        <Stack.Screen name="pair-scan-qr" options={{ headerShown: false }} />
        <Stack.Screen name="pending-approval" options={{ headerShown: false }} />
        <Stack.Screen name="wc-session-proposal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="wc-session-request" options={{ presentation: 'modal' }} />
        <Stack.Protected guard={EMAIL_BACKUP_LIVE}>
          <Stack.Screen name="(onboarding)/get-started" />
          <Stack.Screen name="(onboarding)/collect-email" />
          <Stack.Screen name="(onboarding)/set-recovery-password" />
        </Stack.Protected>
      </Stack>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppToast />
      {/* <TestnetBanner /> */}
    </Box>
  );
}

export default Sentry.wrap(function RootLayout() {
  // Gates rendering until the persisted network choice is applied, so no query
  // or screen reads a network-derived value while it's still the default.
  const [networkReady, setNetworkReady] = useState(false);

  useEffect(() => {
    Promise.all([
      hydrateActiveNetwork(),
      hydrateDisplayCurrency(),
      hydrateDashboardPrefs(),
      hydrateAppearance(),
      hydrateAppLock(),
    ]).finally(() => setNetworkReady(true));
  }, []);

  // iOS uses the system font (SF Pro), so it loads no font files; Android loads
  // Inter. See src/theme/fonts.ts.
  const [fontsLoaded] = useFonts({
    ...(Platform.OS === 'android' ? ANDROID_FONT_FILES : {}),
    ...Ionicons.font,
  });

  useEffect(() => {
    if (fontsLoaded && networkReady) {
      setTimeout(() => {
        SplashScreen.hideAsync().catch(() => {});
      }, 500);
    }
  }, [fontsLoaded, networkReady]);

  if (!fontsLoaded || !networkReady) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <IconRegistry icons={EvaIconsPack} />
        <AppThemeProvider>
          <QueryClientProvider client={queryClient}>
            {/* Covers every route, including top-level modal Stack.Screens like
              send-token that sit outside (tabs) — (tabs)/_layout.tsx has its
              own nested provider for its subtree, but a BottomSheetModal (e.g.
              AddressBookSheet opened from the send flow) needs one somewhere
              above it in the tree it's actually rendered in. */}
            <BottomSheetModalProvider>
              <RootLayoutContent />
            </BottomSheetModalProvider>
          </QueryClientProvider>
        </AppThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
});
