import { MAX_TEXT_SCALE } from '@/src/utils/max-text-scale';
import { createText } from '@shopify/restyle';
import React from 'react';
import { Theme } from '../../theme/theme';

const BaseText = createText<Theme>();

/** Text that follows the phone's text size setting, up to our limit. */
const Text = (props: React.ComponentProps<typeof BaseText>) => (
  <BaseText maxFontSizeMultiplier={MAX_TEXT_SCALE} {...props} />
);

export default Text;
