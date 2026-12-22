import { SetupButton } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { QR_COLORS, type QrColor } from '@/src/lib/qr-colors';
import { useDashboardPrefsStore } from '@/src/store/dashboard-prefs';
import { font } from '@/src/theme/fonts';
import { Theme } from '@/src/theme/theme';
import { copyToClipboard } from '@/src/utils/copy-to-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import React, { useRef } from 'react';
import { Platform, ScrollView, Share, StyleSheet, TouchableOpacity, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import LatchQr, { QR_INK } from './LatchQr';
import ShareImage from './ShareImage';

const SHARE_ICON = require('@/src/assets/images/receive/share.svg');

const COLOR_NAMES: Record<QrColor, string> = {
  yellow: 'Yellow',
  white: 'White',
  green: 'Green',
  lightGreen: 'Light green',
  lightYellow: 'Light yellow',
};

const WalletTab = ({ address }: { address: string }) => {
  const theme = useTheme<Theme>();
  const color = useDashboardPrefsStore((s) => s.qrColor);
  const setQrColor = useDashboardPrefsStore((s) => s.setQrColor);
  const imageRef = useRef<View>(null);

  const share = async () => {
    let image: string | undefined;
    // Android's share sheet takes text only from here, so it gets the address.
    if (Platform.OS === 'ios') {
      image = await captureRef(imageRef, { format: 'png' }).catch(
        () => undefined,
      );
    }
    await Share.share(image ? { url: image, message: address } : { message: address }).catch(() => {});
  };

  return (
    <>
      <ShareImage ref={imageRef} address={address} color={color} assetsLabel="Stellar assets only" />

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <LatchQr value={address} color={color} />

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Copy address ${address}`}
          activeOpacity={0.6}
          onPress={() => copyToClipboard(address)}
          style={[styles.addressCard, { borderColor: theme.colors.dashedBorder }]}
        >
          <Text
            fontSize={15}
            lineHeight={24}
            textAlign="center"
            color="textPrimary"
            numberOfLines={2}
            adjustsFontSizeToFit
          >
            {`${address.slice(0, 28)}\n${address.slice(28)}`}
          </Text>
          <Box flexDirection="row" alignItems="center" justifyContent="center" gap="s">
            <Ionicons name="alert-circle-outline" size={18} color={theme.colors.textPrimary} />
            <Text fontSize={14} lineHeight={22} {...font('medium')} color="textPrimary">
              Stellar assets only
            </Text>
          </Box>
        </TouchableOpacity>

        <Box flex={1} flexDirection="row" alignItems="center" justifyContent="center" style={styles.colors}>
          {(Object.keys(QR_COLORS) as QrColor[]).map((name) => (
            <TouchableOpacity
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={`${COLOR_NAMES[name]} QR code`}
              accessibilityState={{ checked: name === color }}
              activeOpacity={0.7}
              onPress={() => setQrColor(name)}
              style={[
                styles.color,
                { backgroundColor: QR_COLORS[name] },
                name === 'white' && styles.whiteColor,
              ]}
            >
              {name === color && <Ionicons name="checkmark" size={22} color={QR_INK} />}
            </TouchableOpacity>
          ))}
        </Box>
      </ScrollView>

      <Box style={styles.footer}>
        <SetupButton
          label="Share"
          onPress={share}
          leftIcon={
            <Image
              source={SHARE_ICON}
              contentFit="contain"
              tintColor={theme.colors.buttonLabel}
              style={styles.shareIcon}
            />
          }
        />
      </Box>
    </>
  );
};

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  addressCard: {
    marginTop: 24,
    paddingHorizontal: 12,
    paddingVertical: 18,
    gap: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 24,
  },
  colors: {
    gap: 18,
    minHeight: 92,
  },
  color: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whiteColor: {
    borderWidth: 1,
    borderColor: '#CFCFCF',
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  shareIcon: {
    width: 20,
    height: 20,
  },
});

export default WalletTab;
