import { font } from '@/src/theme/fonts';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import { SetupButton } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import TokenIcon from '@/src/components/shared/TokenIcon';
import { useTokenIcon } from '@/src/hooks/use-token-list';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Animated, Keyboard, StyleSheet, TouchableOpacity, TouchableWithoutFeedback } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SendProgressRing, { SendProgress } from './SendProgressRing';
import { SendToken } from './types';

const CLOSE = require('@/src/assets/images/swap/close.svg');
const OPEN = require('@/src/assets/images/transaction/open.svg');

const BUTTON_HEIGHT = 48;

export interface SummaryRow {
  label: string;
  value: string;
  bold?: boolean;
  /** Makes the value tappable, with an open icon after it (e.g. view on explorer). */
  onPress?: () => void;
  accessibilityLabel?: string;
}

interface Props {
  visible: boolean;
  title: string;
  token: SendToken;
  amount: string;
  fiatLabel?: string;
  rows: SummaryRow[];
  /** A line above the button: why sending is blocked, or what we're waiting for. */
  notice?: { text: string; isError?: boolean };
  primaryLabel: string;
  primaryDisabled?: boolean;
  onPrimary: () => void;
  /** Omit to hide the close button (the receipt can only be left via its button). */
  onClose?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  /** Shows an outlined Cancel beside the primary button, for a clear yes or no. */
  onCancel?: () => void;
  /** Drives the ring around the token, from approval to sent. */
  progress: SendProgress;
}

/**
 * Bottom sheet over the amount screen: the transfer review, the wait while it
 * sends, and the receipt. One sheet throughout, so nothing jumps between steps.
 * Rendered in-screen (not a native Modal) so the auth prompt always stacks above.
 */
const SendSummarySheet = ({
  visible,
  title,
  token,
  amount,
  fiatLabel,
  rows,
  notice,
  primaryLabel,
  primaryDisabled,
  onPrimary,
  onClose,
  secondaryLabel,
  onSecondary,
  onCancel,
  progress: sendProgress,
}: Props) => {
  const theme = useTheme<Theme>();
  const insets = useSafeAreaInsets();
  const iconUrl = useTokenIcon(token.code, token.issuer);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (visible) Keyboard.dismiss();
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 280 : 200,
      useNativeDriver: true,
    }).start();
  }, [visible, progress]);

  // The sheet grows when the extra link appears, so the two actions don't crowd each other.
  const paddingBottom = insets.bottom + 24;

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [700, 0] });

  return (
    <Box
      style={StyleSheet.absoluteFill}
      pointerEvents={visible ? 'auto' : 'none'}
      justifyContent="flex-end"
    >
      <TouchableWithoutFeedback onPress={onClose} disabled={!onClose}>
        <Animated.View style={[styles.backdrop, { backgroundColor: theme.colors.backdrop }, { opacity: progress }]} />
      </TouchableWithoutFeedback>

      <Animated.View
        style={[styles.sheet, { backgroundColor: theme.colors.surfaceBase }, { paddingBottom, transform: [{ translateY }] }]}
      >
        <Box alignItems="center" style={styles.grabberWrap}>
          <Box width={126} height={8} borderRadius={69} backgroundColor="inputOutline" />
        </Box>

        <Box flexDirection="row" alignItems="center" justifyContent="center" style={styles.header}>
          <Text
            fontSize={18}
            lineHeight={26}
            {...font('medium')}
            color="textPrimary"
            numberOfLines={1}
            style={styles.title}
          >
            {title}
          </Text>
          {onClose && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              onPress={onClose}
              style={[styles.close, { backgroundColor: theme.colors.inputOutline }]}
            >
              <Image
                source={CLOSE}
                contentFit="contain"
                tintColor={theme.colors.iconPrimary}
                style={styles.closeIcon}
              />
            </TouchableOpacity>
          )}
        </Box>

        <Box alignItems="center" style={styles.hero}>
          <SendProgressRing progress={sendProgress}>
            <Box width={64} height={64} borderRadius={32} overflow="hidden" backgroundColor="badgeBg">
              <TokenIcon iconUrl={iconUrl} code={token.code} size={64} />
            </Box>
          </SendProgressRing>
          <Box alignItems="center">
            <Box flexDirection="row" alignItems="flex-end">
              <Text
                {...font('semibold')}
                fontSize={56}
                lineHeight={72}
                letterSpacing={-1.4}
                color="textPrimary"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.amount}
              >
                {amount}
              </Text>
              <Text
                {...font('semibold')}
                fontSize={16}
                lineHeight={24}
                color="textPrimary"
                style={styles.code}
              >
                {token.code}
              </Text>
            </Box>
            {fiatLabel ? (
              <Text fontSize={16} lineHeight={24} letterSpacing={0.32} color="textSubheading">
                {fiatLabel}
              </Text>
            ) : null}
          </Box>
        </Box>

        <Box style={styles.rows}>
          {rows.map((row) => (
            <Box
              key={row.label}
              flexDirection="row"
              alignItems="center"
              justifyContent="space-between"
              gap="m"
              style={styles.row}
            >
              <Text fontSize={16} lineHeight={24} letterSpacing={0.32} color="textSubheading">
                {row.label}
              </Text>
              <TouchableOpacity
                disabled={!row.onPress}
                accessibilityRole={row.onPress ? 'link' : undefined}
                accessibilityLabel={row.accessibilityLabel}
                activeOpacity={0.7}
                hitSlop={8}
                onPress={row.onPress}
                style={styles.rowValue}
              >
                <Text
                  flexShrink={1}
                  fontSize={16}
                  lineHeight={24}
                  letterSpacing={0.32}
                  {...font(row.bold ? 'semibold' : 'medium')}
                  color="textPrimary"
                  textAlign="right"
                  numberOfLines={1}
                >
                  {row.value}
                </Text>
                {row.onPress && (
                  <Image source={OPEN} contentFit="contain" style={styles.rowIcon} />
                )}
              </TouchableOpacity>
            </Box>
          ))}
        </Box>

        {notice && (
          <Text
            fontSize={14}
            lineHeight={22}
            color={notice.isError ? 'inputError' : 'textSubheading'}
            textAlign="center"
            style={styles.notice}
          >
            {notice.text}
          </Text>
        )}

        <Box style={notice ? styles.actionsBelowNotice : styles.actions}>
          {onCancel ? (
            <Box flexDirection="row" style={styles.choice}>
              <OutlineButton label="Cancel" onPress={onCancel} style={styles.half} />
              <Box style={styles.half}>
                <SetupButton label={primaryLabel} disabled={primaryDisabled} onPress={onPrimary} />
              </Box>
            </Box>
          ) : (
            <SetupButton label={primaryLabel} disabled={primaryDisabled} onPress={onPrimary} />
          )}
          {secondaryLabel && onSecondary && (
            <OutlineButton label={secondaryLabel} onPress={onSecondary} style={styles.secondary} />
          )}
        </Box>
      </Animated.View>
    </Box>
  );
};

const OutlineButton = ({
  label,
  onPress,
  style,
}: {
  label: string;
  onPress: () => void;
  style?: object;
}) => {
  const theme = useTheme<Theme>();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.7}
      onPress={onPress}
      style={[styles.outline, { borderColor: theme.colors.textPrimary }, style]}
    >
      <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
        {label}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    paddingHorizontal: 24,
  },
  grabberWrap: {
    paddingTop: 10,
  },
  header: {
    marginTop: 20,
    height: 40,
  },
  title: {
    maxWidth: '70%',
  },
  close: {
    position: 'absolute',
    right: 0,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    width: 20,
    height: 20,
  },
  hero: {
    marginTop: 27,
    gap: 6,
  },
  amount: {
    maxWidth: 260,
  },
  code: {
    marginLeft: 4,
    marginBottom: 12,
  },
  rows: {
    marginTop: 32,
    gap: 4,
  },
  row: {
    paddingVertical: 8,
  },
  rowValue: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowIcon: {
    width: 18,
    height: 18,
  },
  actions: {
    marginTop: 40,
  },
  notice: {
    marginTop: 16,
  },
  actionsBelowNotice: {
    marginTop: 20,
  },
  choice: {
    gap: 12,
  },
  half: {
    flex: 1,
  },
  outline: {
    height: BUTTON_HEIGHT,
    borderRadius: BUTTON_HEIGHT / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: {
    marginTop: 12,
  },
});

export default SendSummarySheet;
