import { Image } from 'expo-image';
import React, { useState } from 'react';
import Box from './Box';
import Text from './Text';

const STELLAR_FALLBACK = require('@/src/assets/token/stellar.png');

interface TokenIconProps {
  iconUrl?: string | null;
  size?: number;
  /** Shows this token's first letter when it has no logo, instead of the XLM one. */
  code?: string;
  /** Not the real token behind its code: with no logo it gets its letter, never XLM's. */
  unverified?: boolean;
}

const TokenIcon = ({ iconUrl, size = 48, code, unverified = false }: TokenIconProps) => {
  const [errored, setErrored] = useState(false);
  const radius = size / 2;

  if (code && (errored || !iconUrl) && (code !== 'XLM' || unverified)) {
    return (
      <Box
        width={size}
        height={size}
        borderRadius={radius}
        justifyContent="center"
        alignItems="center"
        backgroundColor="inputOutline"
      >
        <Text fontSize={size * 0.42} lineHeight={size * 0.56} color="textPrimary">
          {code.charAt(0).toUpperCase()}
        </Text>
      </Box>
    );
  }

  return (
    <Box
      width={size}
      height={size}
      borderRadius={radius}
      overflow="hidden"
      justifyContent="center"
      alignItems="center"
    >
      <Image
        source={!errored && iconUrl ? { uri: iconUrl } : STELLAR_FALLBACK}
        style={{ width: size + 5, height: size + 5 }}
        contentFit="cover"
        onError={(e) => {
          setErrored(true);
        }}
      />
    </Box>
  );
};

export default TokenIcon;
