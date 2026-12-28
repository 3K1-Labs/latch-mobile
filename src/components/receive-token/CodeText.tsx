import Text from '@/src/components/shared/Text';
import { splitToFit } from '@/src/utils/split-to-fit';
import React, { useState } from 'react';
import { useWindowDimensions } from 'react-native';

// The sizes past this add rows without making the characters easier to tell apart.
const MAX_SCALE = 2;

interface Props extends Omit<React.ComponentProps<typeof Text>, 'children' | 'fontSize'> {
  value: string;
  fontSize: number;
  /** Rows to use even when fewer would fit. */
  minRows?: number;
}

/** An address or memo with every character showing, on more rows when the text is large. */
const CodeText = ({ value, fontSize, minRows, ...rest }: Props) => {
  const { width: screen, fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const scale = Math.min(fontScale, MAX_SCALE);
  const fit = splitToFit(value, {
    // Until it's measured, close enough to land on the same rows, so nothing jumps.
    width: width || screen * 0.7,
    fontSize: fontSize * scale,
    minRows,
  });
  // No numberOfLines or adjustsFontSizeToFit: on iOS, together they hide what doesn't fit.
  return (
    <Text
      accessibilityLabel={value}
      fontSize={fit.fontSize / scale}
      maxFontSizeMultiplier={MAX_SCALE}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      {...rest}
    >
      {fit.rows.join('\n')}
    </Text>
  );
};

export default CodeText;
