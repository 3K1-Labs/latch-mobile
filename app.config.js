import { existsSync } from 'fs';
import env from './env';
import packageJson from './package.json';

const epochTimeInSeconds = Math.round(Date.now() / 1000);
const versionCode = epochTimeInSeconds;
const buildNumber = String(epochTimeInSeconds);
const buildVersion = packageJson.version;
const CAMERA_USAGE = '$(PRODUCT_NAME) uses the camera to scan wallet addresses and WalletConnect QR codes, and to verify your identity when you buy crypto.';

// Three installs can sit side by side on one device, each with its own bundle
// id, name, icon and URL scheme (so its own keychain and storage). EAS sets
// APP_VARIANT per build profile (eas.json); a local run defaults to development
// so it never replaces an installed production or staging build.
const VARIANTS = {
  production: {
    name: 'Latch',
    ios: 'co.getlatch.latchapp',
    android: 'app.getlatch.app',
    scheme: 'latch',
    icon: './assets/images/icon.png',
    adaptiveIcon: {
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
    },
  },
  staging: {
    name: 'Latch Staging',
    ios: 'co.getlatch.latchapp.staging',
    android: 'app.getlatch.app.staging',
    scheme: 'latch-staging',
    icon: './assets/images/iconStaging.png',
    // Launchers crop to a circle or squircle, so the label band is redrawn
    // inside the adaptive-icon safe zone (assets/images/android/).
    adaptiveIcon: { foregroundImage: './assets/images/android/staging-foreground.png' },
  },
  development: {
    name: 'Latch Dev',
    ios: 'co.getlatch.latchapp.dev',
    android: 'app.getlatch.app.dev',
    scheme: 'latch-dev',
    icon: './assets/images/dev.png',
    adaptiveIcon: { foregroundImage: './assets/images/android/dev-foreground.png' },
  },
};
const variantKey = env.APP_VARIANT ?? (env.isShippingBuild ? 'production' : 'development');
const variant = VARIANTS[variantKey];

// Firebase config files name one bundle id / package, and the Android build
// fails outright on a mismatch. The plain GOOGLE_SERVICES_* files (and the
// checked-out ones) belong to production; staging and development only get
// Firebase (push) when their own GOOGLE_SERVICES_<PLATFORM>_<VARIANT> is set.
const googleServicesFile = (platform, localPath) => {
  if (variantKey !== 'production') {
    return process.env[`GOOGLE_SERVICES_${platform}_${variantKey.toUpperCase()}`];
  }
  return (
    process.env[`GOOGLE_SERVICES_${platform}`] ?? (existsSync(localPath) ? localPath : undefined)
  );
};
const iosGoogleServices = googleServicesFile('IOS', './GoogleService-Info.plist');
const androidGoogleServices = googleServicesFile('ANDROID', './google-services.json');
const sentry = env.SENTRY_AUTH_TOKEN;
// Must match PASSKEY_RP_ID in src/constants/config.ts — the associated domain
// is how iOS proves this app is authorized to create/use passkeys scoped to
// that relying party (ASAuthorizationPlatformPublicKeyCredentialProvider).
// Requires a `.well-known/apple-app-site-association` file with a
// `webcredentials` entry for this app served from that domain (backend/infra
// change, outside this repo).
// Normalised the same way as normalizePasskeyRpId in
// src/lib/passkey-rp-id.ts — an RP ID configured as a URL would produce
// `webcredentials:https://example.com`, which iOS cannot parse.
const passkeyRpId = (env.EXPO_PUBLIC_PASSKEY_RP_ID || 'uselatch.app')
  .trim()
  .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
  .replace(/\/.*$/, '');

// iOS verifies an associated domain through Apple's CDN, which a Simulator or
// a locally-signed debug build never completes — swcd does not even attempt the
// fetch, so every passkey ceremony fails with "Unable to verify webcredentials
// association of <team>.<bundle> with domain <rp>". Developer mode makes iOS
// read https://<rp>/.well-known/apple-app-site-association directly instead.
//
// Requires Settings › Developer › Associated Domains Development on a physical
// device; the Simulator honours it without the toggle. Never applied to an EAS
// or CI artifact, which must verify through the CDN like a shipped app does.
const associatedDomainMode = env.isShippingBuild ? '' : '?mode=developer';

export default {
  expo: {
    owner: 'frankiepower',
    name: variant.name,
    slug: 'latch-mobile',
    version: buildVersion,
    orientation: 'portrait',
    icon: variant.icon,
    // The first scheme is the variant's own (read back by src/constants/app-variant.ts).
    // 'wc' lets Latch be offered as a handler for raw WalletConnect URIs
    // (e.g. a wc: link shared outside of a QR code).
    scheme: [variant.scheme, 'wc'],
    // Must stay 'automatic' so the app can follow the phone's light/dark setting
    // (Settings → Appearance → System).
    userInterfaceStyle: 'automatic',
    splash: {
      backgroundColor: '#F3F3F3',
    },
    ios: {
      supportsTablet: false,
      bundleIdentifier: variant.ios,
      appleTeamId: 'P5QF5H77W5',
      associatedDomains: [`webcredentials:${passkeyRpId}${associatedDomainMode}`],
      ...(iosGoogleServices ? { googleServicesFile: iosGoogleServices } : {}),
      buildNumber,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        NSFaceIDUsageDescription: '$(PRODUCT_NAME) uses Face ID to unlock your wallet and approve transactions.',
        // Allow outbound HTTPS to Stellar RPC + Horizon endpoints.
        // ATS by default requires forward-secrecy ciphers; some Stellar infrastructure
        // doesn't advertise them, causing xhr.onerror at the TLS handshake stage.
        NSAppTransportSecurity: {
          NSExceptionDomains: {
            'stellar.org': {
              NSIncludesSubdomains: true,
              NSExceptionAllowsInsecureHTTPLoads: false,
              NSExceptionRequiresForwardSecrecy: false,
              NSExceptionMinimumTLSVersion: 'TLSv1.2',
            },
          },
        },
      },
    },
    android: {
      versionCode,
      usescleartexttraffic: true, // Allow outbound HTTP to local dev servers; testnet RPCs should be HTTPS and won't be affected.
      package: variant.android,
      adaptiveIcon: {
        backgroundColor: '#000000',
        ...variant.adaptiveIcon,
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      ...(androidGoogleServices ? { googleServicesFile: androidGoogleServices } : {}),
      permissions: [
        'android.permission.USE_BIOMETRIC',
        'android.permission.USE_FINGERPRINT',
        'android.permission.CAMERA',
        'android.permission.POST_NOTIFICATIONS',
      ],
      blockedPermissions: [
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.RECORD_AUDIO',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ],
    },
    web: {
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      './plugins/withJitpackContentFilter',
      'expo-router',
      'expo-notifications',
      '@react-native-community/datetimepicker',
      'expo-image',
      [
        'expo-splash-screen',
        {
          // Same logo, size and backgrounds as the first frame of app/index.tsx,
          // so the native-to-JS hand-off is invisible.
          image: './assets/images/splash-logo.png',
          imageWidth: 120,
          resizeMode: 'contain',
          backgroundColor: '#F3F3F3',
          dark: {
            image: './assets/images/splash-logo.png',
            backgroundColor: '#020202',
          },
        },
      ],
      [
        'expo-font',
        {
          fonts: [
            './assets/fonts/SFPRO-Thin.ttf',
            './assets/fonts/SFPRO-Regular.ttf',
            './assets/fonts/SFPRO-Medium.ttf',
            './assets/fonts/SFPRO-bold.ttf',
            './assets/fonts/SFPRO-Semibolditalic.otf',
            './assets/fonts/SFProRounded-Medium.ttf',
            './assets/fonts/SFProRounded-Bold.ttf',
          ],
        },
      ],
      // [
      //   '@hot-updater/react-native',
      //   {
      //     channel: env.EXPO_PUBLIC_APP_ENV,
      //   },
      // ],
      [
        'expo-camera',
        {
          cameraPermission: CAMERA_USAGE,
          microphonePermission: false,
          recordAudioAndroid: false,
          barcodeScannerEnabled: true,
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: '$(PRODUCT_NAME) uses your photos to set a wallet profile picture.',
          cameraPermission: CAMERA_USAGE,
          microphonePermission: false,
        },
      ],
      // [
      //   '@hot-updater/react-native',
      //   {
      //     channel: env.EXPO_PUBLIC_APP_ENV,
      //   },
      // ],
      [
        'expo-build-properties',
        {
          ios: {
            enableSceneSupport: true,
          },
          android: {
            compileSdkVersion: 36,
            // Play rejects an upload whose target API is below the level it
            // required a year earlier ("Target SDK of artifact is too low"),
            // and that floor moved to 36 on 2026-08-31. Pinned rather than left
            // to the Expo default because it is a store deadline, not a
            // preference: it has to move on Google's schedule, and an explicit
            // number is what makes the next bump a visible edit.
            targetSdkVersion: 36,
            buildToolsVersion: '36.0.0',
            gradlePluginVersion: '8.9.1',
            ndk: '27.1.12297006',
            networkInspector: false,
          },
        },
      ],
      // The plugin is added only when a token is available, so a build without
      // one skips source-map upload instead of failing on it.
      //
      // `authToken` and `url` are deliberately NOT passed here. Passing the
      // token inline bakes it into the resolved config (the plugin warns:
      // "Detected unsecure use of 'authToken'"), and setting `url` alongside a
      // token that sentry-cli reads from the environment makes the two come
      // from different configuration sources, which makes sentry-cli discard
      // the URL ("Ignoring a configured URL..."). sentry-cli reads
      // SENTRY_AUTH_TOKEN from the environment on its own, and defaults to
      // sentry.io, so both are better left unset.
      ...(sentry
        ? [
            [
              '@sentry/react-native/expo',
              {
                project: 'latch-mobile',
                organization: 'latch-ha',
              },
            ],
          ]
        : []),
    ],
    updates: {
      url: 'https://u.expo.dev/8b122713-0d94-4940-a71c-58da86f923ad',
    },
    runtimeVersion: {
      policy: 'appVersion',
    },
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      appVariant: variantKey,
      otaCritical: true,
      eas: {
        projectId: '8b122713-0d94-4940-a71c-58da86f923ad',
      },
    },
  },
};
