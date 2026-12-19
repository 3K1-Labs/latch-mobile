import { Image } from 'expo-image';
import React, { useEffect } from 'react';
import { Image as RNImage, View } from 'react-native';
import {
  Fit,
  RiveView,
  useRiveEnum,
  useRiveFile,
  useViewModelInstance,
} from '@rive-app/react-native';

import { BouncingMascot } from '@/src/components/onboarding/BouncingMascot';

/**
 * What the mascot is feeling. The Rive file's view model must have an enum
 * property named `mood` with exactly these values (see docs/mascot-rive-brief.md).
 */
export type MascotMood = 'idle' | 'working' | 'success' | 'error';

/**
 * The animated mascot file. `null` until the designer delivers it; until then
 * the mascot falls back to the existing artwork. When it lands, put it at
 * `src/assets/mascot/mascot.riv` and replace `null` with
 * `require('@/src/assets/mascot/mascot.riv')`.
 */
const MASCOT_RIV: number | null = null;

/** Names the Rive file is built with. Keep in step with the brief. */
const ARTBOARD = 'Mascot';
const STATE_MACHINE = 'Mascot';
const VIEW_MODEL = 'Mascot';

type MascotProps = {
  mood: MascotMood;
  size?: number;
  /** Holds the mascot still, for the system's Reduce Motion setting. */
  reduceMotion?: boolean;
};

/**
 * The Latch mascot. One component for every screen: pass the mood and the
 * animation switches smoothly. Purely decorative, so it's hidden from
 * screen readers.
 */
export const Mascot = (props: MascotProps) =>
  MASCOT_RIV === null ? <FallbackMascot {...props} /> : <RiveMascot {...props} source={MASCOT_RIV} />;

const RiveMascot = ({
  mood,
  size = 160,
  reduceMotion = false,
  source,
}: MascotProps & { source: number }) => {
  const { riveFile } = useRiveFile({ uri: RNImage.resolveAssetSource(source).uri });
  const { instance: viewModel } = useViewModelInstance(riveFile, { viewModelName: VIEW_MODEL });
  const { setValue: setMood } = useRiveEnum('mood', viewModel);

  useEffect(() => {
    setMood(mood);
  }, [mood, setMood]);

  // A missing or broken file must never cost the user a screen: show the
  // still artwork instead.
  if (!riveFile || !viewModel) return <FallbackMascot mood={mood} size={size} reduceMotion />;

  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <RiveView
        file={riveFile}
        artboardName={ARTBOARD}
        stateMachineName={STATE_MACHINE}
        dataBind={viewModel}
        fit={Fit.Contain}
        autoPlay
        paused={reduceMotion}
        onError={(error) => __DEV__ && console.warn('[mascot] Rive error:', error.message)}
        style={{ width: size, height: size }}
      />
    </View>
  );
};

/** Today's artwork, used until the Rive file exists or if it fails to load. */
const FallbackMascot = ({ mood, size = 160, reduceMotion = false }: MascotProps) => {
  if (mood === 'working') return <BouncingMascot size={size} reduceMotion={reduceMotion} />;
  return (
    <Image
      source={
        mood === 'error'
          ? require('@/src/assets/images/onboarding/v2/mascot-error.svg')
          : require('@/src/assets/images/onboarding/v2/mascot-success.svg')
      }
      contentFit="contain"
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
};
