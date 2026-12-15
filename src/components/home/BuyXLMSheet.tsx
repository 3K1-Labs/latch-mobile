import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { TouchableOpacity } from 'react-native';
import Toast from 'react-native-toast-message';

import MoonPayAmountSheet, {
  MOONPAY_BASE_CURRENCY,
} from '@/src/components/onramp/MoonPayAmountSheet';
import BottomSheet from '@/src/components/shared/BottomSheet';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { Theme } from '@/src/theme/theme';
import { useAppTheme } from '@/src/theme/ThemeContext';

interface Props {
  visible: boolean;
  onClose: () => void;
  onReceive: () => void;
  /**
   * Resolves the signed MoonPay buy link for the fiat amount the user
   * confirmed, or undefined if it can't (the caller logs why). The link comes
   * from latch-api, which signs it, picks MoonPay's sandbox or production host
   * to match its key, and mints the funding intent it pays into.
   */
  getMoonPayWidgetUrl: (fiatAmount: string, fiatCode: string) => Promise<string | undefined>;
}

const BuyXLMSheet = ({
  visible,
  onClose,
  onReceive,
  getMoonPayWidgetUrl,
}: Props) => {
  const theme = useTheme<Theme>();
  const { isDark } = useAppTheme();
  const [amountVisible, setAmountVisible] = useState(false);
  const [preparing, setPreparing] = useState(false);

  const openMoonPay = async (amount: string) => {
    if (preparing) return;
    setPreparing(true);
    let url: string | undefined;
    try {
      url = await getMoonPayWidgetUrl(amount, MOONPAY_BASE_CURRENCY.toUpperCase());
    } finally {
      setPreparing(false);
    }
    // No link means no signed URL and no funding intent to pay into. Opening
    // MoonPay anyway would either be rejected or send XLM with no memo, which
    // the relayer sweeps to recovery instead of crediting.
    if (!url) {
      Toast.show({
        type: 'error',
        text1: 'MoonPay unavailable',
        text2: 'Could not start the purchase. Please try again.',
      });
      return;
    }
    // Present the browser from the amount screen and only dismiss that screen
    // once the browser closes. Dismissing it first races the presentation: the
    // browser ends up presented by a view controller that is already going away,
    // which leaves a black screen behind the MoonPay sheet.
    try {
      await WebBrowser.openBrowserAsync(url, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      });
    } finally {
      setAmountVisible(false);
    }
  };

  return (
    <>
      <BottomSheet
        visible={visible}
        onClose={onClose}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      >
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" py="m" mb="s">
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="chevron-back" size={24} color={theme.colors.textPrimary} />
          </TouchableOpacity>
          <Text variant="h9" color="textPrimary" fontWeight="700">
            Buy XLM
          </Text>
          <Box width={24} />
        </Box>

        <Text variant="p7" color="textSecondary" mb="l">
          Purchase XLM with a debit card or bank transfer.
        </Text>

        <TouchableOpacity activeOpacity={0.75} onPress={() => setAmountVisible(true)}>
          <Box
            flexDirection="row"
            alignItems="center"
            backgroundColor={isDark ? 'gray900' : 'gray100'}
            borderRadius={16}
            padding="m"
            mb="m"
          >
            <Box
              width={48}
              height={48}
              borderRadius={12}
              backgroundColor="black"
              justifyContent="center"
              alignItems="center"
              mr="m"
            >
              <Text variant="p7" color="white" fontWeight="700">
                MP
              </Text>
            </Box>
            <Box flex={1}>
              <Text variant="p6" color="textPrimary" fontWeight="700">
                MoonPay
              </Text>
              <Text variant="p8" color="textSecondary" mt="xs">
                150+ countries · Card & bank transfer
              </Text>
            </Box>
            <Ionicons name="chevron-forward" size={20} color={theme.colors.textSecondary} />
          </Box>
        </TouchableOpacity>

        <Box flexDirection="row" alignItems="center" mb="l">
          <Box flex={1} height={1} backgroundColor="gray800" />
          <Text variant="p7" color="textSecondary" mx="m">
            OR
          </Text>
          <Box flex={1} height={1} backgroundColor="gray800" />
        </Box>

        <TouchableOpacity activeOpacity={0.75} onPress={onReceive}>
          <Box
            height={52}
            borderRadius={26}
            borderWidth={1}
            borderColor="gray800"
            justifyContent="center"
            alignItems="center"
          >
            <Text variant="p6" color="textPrimary" fontWeight="700">
              Receive from another wallet
            </Text>
          </Box>
        </TouchableOpacity>
      </BottomSheet>

      {/* Sibling, not a child: a BottomSheetModal nested inside another sheet's
          content view fights it for the presentation layer. Same arrangement as
          FundWalletSheet's info/status sheets. */}
      <MoonPayAmountSheet
        visible={amountVisible}
        onClose={() => setAmountVisible(false)}
        onContinue={openMoonPay}
        submitting={preparing}
      />
    </>
  );
};

export default BuyXLMSheet;
