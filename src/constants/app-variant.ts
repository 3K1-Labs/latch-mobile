import Constants from 'expo-constants';

export type AppVariant = 'production' | 'staging' | 'development';

/** Which side-by-side install this is (APP_VARIANT in app.config.js). */
export const APP_VARIANT: AppVariant =
  (Constants.expoConfig?.extra?.appVariant as AppVariant | undefined) ?? 'production';

const schemes = Constants.expoConfig?.scheme;
/** This install's own URL scheme: latch, latch-staging or latch-dev. */
export const APP_SCHEME = (Array.isArray(schemes) ? schemes[0] : schemes) ?? 'latch';
