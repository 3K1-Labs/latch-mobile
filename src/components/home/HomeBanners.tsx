import SharedWalletWizardSheet from '@/src/components/account/SharedWalletWizardSheet';
import Box from '@/src/components/shared/Box';
import { useDashboardPrefsStore } from '@/src/store/dashboard-prefs';
import { Theme } from '@/src/theme/theme';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';

const BANNERS = [
  {
    id: 'multisig',
    image: require('@/src/assets/banners/multisig.png'),
    label: 'Securely manage shared and business wallets with a multisig account',
    cross: '#007722',
  },
  {
    id: 'swap',
    image: require('@/src/assets/banners/swap.png'),
    label: 'Swap Stellar assets instantly without leaving your wallet',
    cross: '#775700',
  },
  {
    // Not live yet, so there's nothing to open.
    id: 'session-keys',
    image: require('@/src/assets/banners/session-keys.png'),
    label: 'Coming soon: delegate permissions with secure session keys',
    cross: '#7A3E00',
  },
] as const;

/** The dashboard's swipeable banners. Closing one keeps it closed. */
export default function HomeBanners() {
  const theme = useTheme<Theme>();
  const { width } = useWindowDimensions();
  const closed = useDashboardPrefsStore((s) => s.closedBanners);
  const closeBanner = useDashboardPrefsStore((s) => s.closeBanner);
  const [page, setPage] = useState(0);
  const [multisigVisible, setMultisigVisible] = useState(false);

  const banners = BANNERS.filter((b) => !closed.includes(b.id));
  // Closing the last page leaves `page` one past the end until the next scroll.
  const current = Math.min(page, banners.length - 1);

  const open = (id: (typeof BANNERS)[number]['id']) => {
    if (id === 'multisig') setMultisigVisible(true);
    if (id === 'swap') router.navigate('/swap');
  };

  if (banners.length === 0 && !multisigVisible) return null;

  return (
    <Box style={styles.container}>
      <FlatList
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={banners}
        onScroll={(e) => setPage(Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width)))}
        scrollEventThrottle={16}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <Box width={width} paddingHorizontal="l">
            <TouchableOpacity
              accessibilityRole={item.id === 'session-keys' ? 'image' : 'button'}
              accessibilityLabel={item.label}
              activeOpacity={0.85}
              disabled={item.id === 'session-keys'}
              onPress={() => open(item.id)}
            >
              <Image source={item.image} contentFit="cover" style={styles.image} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close banner"
              hitSlop={12}
              onPress={() => closeBanner(item.id)}
              style={styles.close}
            >
              <Ionicons name="close" size={14} color={item.cross} />
            </TouchableOpacity>
          </Box>
        )}
      />
      {banners.length > 1 && (
        <Box flexDirection="row" justifyContent="center" style={styles.dots}>
          {banners.map((banner, i) => (
            <Box
              key={banner.id}
              width={current === i ? 12 : 6}
              height={6}
              borderRadius={3}
              style={{ backgroundColor: current === i ? '#FFC508' : theme.colors.dotInactive }}
            />
          ))}
        </Box>
      )}
      <SharedWalletWizardSheet
        visible={multisigVisible}
        onClose={() => setMultisigVisible(false)}
      />
    </Box>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 28,
  },
  image: {
    width: '100%',
    height: 100,
    borderRadius: 20,
  },
  close: {
    position: 'absolute',
    top: 12,
    right: 24 + 12,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.75)',
  },
  dots: {
    gap: 3,
    marginTop: 11,
  },
});
