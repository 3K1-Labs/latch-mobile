import FundingStatusSheet from '@/src/components/home/FundingStatusSheet';
import { SetupButton } from '@/src/components/onboarding/SetupChrome';
import BottomSheet from '@/src/components/shared/BottomSheet';
import Box from '@/src/components/shared/Box';
import SlideToConfirm from '@/src/components/shared/SlideToConfirm';
import Text from '@/src/components/shared/Text';
import { useDepositIntentStatus } from '@/src/hooks/use-deposit';
import { useExchangeAddress } from '@/src/hooks/use-exchange-address';
import { timeLeft } from '@/src/lib/exchange-address';
import { QR_COLORS } from '@/src/lib/qr-colors';
import { useAppLockStore } from '@/src/store/app-lock';
import { font } from '@/src/theme/fonts';
import { Theme } from '@/src/theme/theme';
import { copyToClipboard } from '@/src/utils/copy-to-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';


const COPY = require('@/src/assets/images/transaction/copy.svg');

const INK = '#111111';

const ASSETS = [
  // The XLM mark is one colour, so it follows the text colour to stay visible in dark mode.
  { code: 'XLM', logo: require('@/src/assets/images/onboarding/slide1/logo-xlm.png'), mono: true },
  { code: 'USDC', logo: require('@/src/assets/images/onboarding/slide1/logo-usdc.png'), mono: false },
];

const FactRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm">
    <Text fontSize={16} lineHeight={24} color="textSubheading">
      {label}
    </Text>
    {children}
  </Box>
);

const FactValue = ({ children }: { children: React.ReactNode }) => (
  <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
    {children}
  </Text>
);

const AssetsValue = () => {
  const theme = useTheme<Theme>();
  return (
    <Box flexDirection="row" alignItems="center" gap="sm">
      {ASSETS.map(({ code, logo, mono }) => (
        <Box key={code} flexDirection="row" alignItems="center" gap="xs">
          <Image
            source={logo}
            contentFit="contain"
            tintColor={mono ? theme.colors.textPrimary : undefined}
            style={styles.assetLogo}
          />
          <FactValue>{code}</FactValue>
        </Box>
      ))}
    </Box>
  );
};

const RequiredTag = () => (
  <Box backgroundColor="alertSurface" style={styles.tag}>
    <Text fontSize={12} lineHeight={20} {...font('medium')} color="alertTitle">
      Required
    </Text>
  </Box>
);

const CopyButton = ({ label, value }: { label: string; value: string }) => {
  const theme = useTheme<Theme>();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Copy ${label.toLowerCase()}`}
      activeOpacity={0.6}
      hitSlop={8}
      onPress={() => copyToClipboard(value, label)}
      style={[styles.copyButton, { borderColor: theme.colors.inputOutline }]}
    >
      <Image
        source={COPY}
        contentFit="contain"
        tintColor={theme.colors.textPrimary}
        style={styles.copyIcon}
      />
    </TouchableOpacity>
  );
};

/** One section of the address card: a label, the value, and a copy button. */
const CardSection = ({
  label,
  value,
  required,
  children,
}: {
  label: string;
  value: string;
  required?: boolean;
  children: React.ReactNode;
}) => (
  <Box style={styles.section} gap="xs">
    <Box flexDirection="row" alignItems="center" justifyContent="space-between">
      <Text fontSize={14} lineHeight={20} color="textSubheading">
        {label}
      </Text>
      {required && <RequiredTag />}
    </Box>
    <Box flexDirection="row" alignItems="center" gap="sm">
      <Box flex={1}>{children}</Box>
      <CopyButton label={label} value={value} />
    </Box>
  </Box>
);

const Point = ({ children }: { children: React.ReactNode }) => {
  const theme = useTheme<Theme>();
  return (
    <Box flexDirection="row" gap="sm">
      <Ionicons name="alert-circle" size={22} color={theme.colors.alertTitle} />
      <Text flex={1} fontSize={16} lineHeight={22} color="textPrimary">
        {children}
      </Text>
    </Box>
  );
};

/** Shown each time the memo opens, so nobody copies the address and forgets the memo. */
const MemoNotice = ({
  visible,
  memo,
  onClose,
}: {
  visible: boolean;
  memo: string;
  onClose: () => void;
}) => {
  const theme = useTheme<Theme>();
  const insets = useSafeAreaInsets();
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      // The sheet's own drag would take the slider's swipe.
      enableContentPanningGesture={false}
      contentContainerStyle={[styles.notice, { paddingBottom: Math.max(insets.bottom + 16, 32) }]}
    >
      <Box flexDirection="row" alignItems="center" justifyContent="space-between">
        <Text fontSize={20} lineHeight={28} {...font('semibold')} color="textPrimary">
          Before you send
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={12}
          onPress={onClose}
        >
          <Ionicons name="close" size={24} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      </Box>
      <Box gap="m">
        <Point>You must enter the memo when making a deposit, or your assets may not arrive.</Point>
        <Point>Send XLM or USDC only. Other assets won’t arrive.</Point>
      </Box>
      <Box
        style={[
          styles.noticeMemo,
          { backgroundColor: theme.colors.inputBox, borderColor: theme.colors.inputOutline },
        ]}
      >
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Text fontSize={14} lineHeight={20} color="textSubheading">
            Memo
          </Text>
          <RequiredTag />
        </Box>
        <Text fontSize={22} lineHeight={30} {...font('semibold')} color="textPrimary">
          {memo}
        </Text>
      </Box>
      <SlideToConfirm label="Slide to confirm" onConfirm={onClose} />
    </BottomSheet>
  );
};

/** For exchanges that only send to a G-address: Latch's shared one, plus the memo that says whose money it is. */
const MemoTab = ({ address, onDone }: { address: string; onDone: () => void }) => {
  const theme = useTheme<Theme>();
  const { intent, isLoading, isGetting, getAddress } = useExchangeAddress(address);
  const [statusVisible, setStatusVisible] = useState(false);
  const { data: deposit } = useDepositIntentStatus(intent?.memo_id ?? null, statusVisible);
  // Per memo: a new one from Retry gets the notice again.
  const [noticeSeenFor, setNoticeSeenFor] = useState<string | null>(null);
  // Behind the unlock screen this page stays mounted; the notice waits until it's really in view.
  const locked = useAppLockStore((s) => s.locked);
  const focused = useIsFocused();

  if (isLoading) return null;

  if (!intent) {
    return (
      <>
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.intro}
        >
          <Box style={[styles.hero, { backgroundColor: QR_COLORS.lightYellow }]}>
            <Box style={[styles.heroIcon, { backgroundColor: QR_COLORS.yellow }]}>
              <Ionicons name="pricetag" size={28} color={INK} />
            </Box>
            <Text
              fontSize={24}
              lineHeight={32}
              {...font('semibold')}
              textAlign="center"
              style={{ color: INK }}
            >
              Asked for a memo?
            </Text>
            <Text fontSize={16} lineHeight={24} textAlign="center" style={styles.heroText}>
              If an exchange, app or person can’t send to your Latch address, give them this
              address and memo instead.
            </Text>
          </Box>
          <Box
            style={[
              styles.facts,
              { backgroundColor: theme.colors.inputBox, borderColor: theme.colors.inputOutline },
            ]}
          >
            <FactRow label="Supported assets">
              <AssetsValue />
            </FactRow>
            <Box height={1} style={{ backgroundColor: theme.colors.inputOutline }} />
            <FactRow label="Expires in">
              <FactValue>7 days</FactValue>
            </FactRow>
          </Box>
        </ScrollView>
        <Box style={styles.footer}>
          <SetupButton
            label={isGetting ? 'Getting address…' : 'Get address and memo'}
            busy={isGetting}
            onPress={getAddress}
          />
        </Box>
      </>
    );
  }

  return (
    <>
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.ready}
      >
        <Box
          style={[
            styles.card,
            { backgroundColor: theme.colors.inputBox, borderColor: theme.colors.inputOutline },
          ]}
        >
          <CardSection label="Address" value={intent.pool_address}>
            <Text
              fontSize={14}
              lineHeight={22}
              color="textPrimary"
              numberOfLines={2}
              adjustsFontSizeToFit
            >
              {`${intent.pool_address.slice(0, 28)}\n${intent.pool_address.slice(28)}`}
            </Text>
          </CardSection>
          <Box height={1} style={{ backgroundColor: theme.colors.inputOutline }} />
          <CardSection label="Memo" value={intent.memo_id} required>
            <Text
              fontSize={22}
              lineHeight={30}
              {...font('semibold')}
              color="textPrimary"
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {intent.memo_id}
            </Text>
          </CardSection>
          <Box accessibilityRole="alert" backgroundColor="alertSurface" style={styles.cardWarning}>
            <Text fontSize={14} lineHeight={20} {...font('medium')} color="alertTitle">
              You must enter the memo when making a deposit, or your assets may not arrive.
            </Text>
          </Box>
        </Box>

        <Box gap="sm" paddingHorizontal="xs">
          <FactRow label="Supported assets">
            <AssetsValue />
          </FactRow>
          <FactRow label="Expires in">
            <FactValue>{timeLeft(intent.expires_at)}</FactValue>
          </FactRow>
        </Box>
      </ScrollView>

      <Box style={styles.footer}>
        <SetupButton label="Check deposit status" onPress={() => setStatusVisible(true)} />
      </Box>

      <FundingStatusSheet
        visible={statusVisible}
        deposit={deposit}
        onBack={() => setStatusVisible(false)}
        onClose={() => {
          setStatusVisible(false);
          onDone();
        }}
        onRetry={() => {
          setStatusVisible(false);
          getAddress();
        }}
      />

      <MemoNotice
        visible={noticeSeenFor !== intent.memo_id && !locked && focused}
        memo={intent.memo_id}
        onClose={() => setNoticeSeenFor(intent.memo_id)}
      />
    </>
  );
};

const styles = StyleSheet.create({
  intro: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 24,
    gap: 16,
  },
  hero: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 28,
    borderRadius: 32,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  heroText: {
    color: '#5C4A1E',
  },
  facts: {
    gap: 16,
    padding: 16,
    borderWidth: 1,
    borderRadius: 20,
  },
  assetLogo: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  ready: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 20,
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  section: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  cardWarning: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  tag: {
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  copyButton: {
    width: 44,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyIcon: {
    width: 18,
    height: 18,
  },
  notice: {
    paddingHorizontal: 24,
    paddingTop: 8,
    gap: 24,
  },
  noticeMemo: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 4,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
});

export default MemoTab;
