import { Platform, type TextStyle } from 'react-native';

/**
 * The app's type faces, by weight.
 *
 * iOS uses the system font, which is SF Pro: iOS switches between SF Pro Text
 * and SF Pro Display by size on its own, and it needs no bundled files. Apple's
 * licence doesn't allow shipping the SF font files inside an app, which is why
 * they're no longer bundled.
 *
 * Android can't use SF Pro at all, so it gets Inter (SIL Open Font License,
 * assets/fonts/inter), one static file per weight. Android's weight is left
 * at 'normal' so the static file isn't faux-bolded on top.
 */
export type FontWeightName =
  | 'thin'
  | 'light'
  | 'regular'
  | 'medium'
  | 'semibold'
  | 'bold'
  | 'semiboldItalic'
  | 'roundedMedium'
  | 'roundedBold';

type FontStyle = Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'fontStyle'>;

/** Font files to load at startup on Android (see app/_layout.tsx). */
export const ANDROID_FONT_FILES = {
  'Inter-Thin': require('../../assets/fonts/inter/Inter-Thin.ttf'),
  'Inter-Light': require('../../assets/fonts/inter/Inter-Light.ttf'),
  'Inter-Regular': require('../../assets/fonts/inter/Inter-Regular.ttf'),
  'Inter-Medium': require('../../assets/fonts/inter/Inter-Medium.ttf'),
  'Inter-SemiBold': require('../../assets/fonts/inter/Inter-SemiBold.ttf'),
  'Inter-Bold': require('../../assets/fonts/inter/Inter-Bold.ttf'),
  'Inter-SemiBoldItalic': require('../../assets/fonts/inter/Inter-SemiBoldItalic.ttf'),
} as const;

const IOS: Record<FontWeightName, FontStyle> = {
  thin: { fontFamily: 'System', fontWeight: '100' },
  light: { fontFamily: 'System', fontWeight: '300' },
  regular: { fontFamily: 'System', fontWeight: '400' },
  medium: { fontFamily: 'System', fontWeight: '500' },
  semibold: { fontFamily: 'System', fontWeight: '600' },
  bold: { fontFamily: 'System', fontWeight: '700' },
  semiboldItalic: { fontFamily: 'System', fontWeight: '600', fontStyle: 'italic' },
  // SF Pro Rounded, also built in.
  roundedMedium: { fontFamily: 'ui-rounded', fontWeight: '500' },
  roundedBold: { fontFamily: 'ui-rounded', fontWeight: '700' },
};

const ANDROID: Record<FontWeightName, FontStyle> = {
  thin: { fontFamily: 'Inter-Thin', fontWeight: 'normal' },
  light: { fontFamily: 'Inter-Light', fontWeight: 'normal' },
  regular: { fontFamily: 'Inter-Regular', fontWeight: 'normal' },
  medium: { fontFamily: 'Inter-Medium', fontWeight: 'normal' },
  semibold: { fontFamily: 'Inter-SemiBold', fontWeight: 'normal' },
  bold: { fontFamily: 'Inter-Bold', fontWeight: 'normal' },
  semiboldItalic: { fontFamily: 'Inter-SemiBoldItalic', fontWeight: 'normal' },
  roundedMedium: { fontFamily: 'Inter-Medium', fontWeight: 'normal' },
  roundedBold: { fontFamily: 'Inter-Bold', fontWeight: 'normal' },
};

const TABLE = Platform.OS === 'ios' ? IOS : ANDROID;

/**
 * Family and weight for one of the app's type weights. Spread it into a style
 * object, or into a restyle <Text> as props: `<Text {...font('semibold')}>`.
 */
export const font = (weight: FontWeightName): FontStyle => TABLE[weight];
