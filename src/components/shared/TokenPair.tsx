import TokenIcon from '@/src/components/shared/TokenIcon';
import { useTokenIcon } from '@/src/hooks/use-token-list';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import React from 'react';
import { View } from 'react-native';

interface Token {
  code: string;
  issuer?: string;
}

/** The two tokens of a swap, the one received on top. */
const TokenPair = ({ from, to, size }: { from: Token; to: Token; size: number }) => {
  const theme = useTheme<Theme>();
  const fromUrl = useTokenIcon(from.code, from.issuer);
  const toUrl = useTokenIcon(to.code, to.issuer);
  const ring = Math.max(2, Math.round(size / 16));
  const shape = {
    borderWidth: ring,
    borderColor: theme.colors.surfaceBase,
    borderRadius: size / 2 + ring,
  };
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={shape}>
        <TokenIcon iconUrl={fromUrl} code={from.code} size={size} />
      </View>
      <View style={[shape, { marginLeft: -size * 0.45 }]}>
        <TokenIcon iconUrl={toUrl} code={to.code} size={size} />
      </View>
    </View>
  );
};

export default TokenPair;
