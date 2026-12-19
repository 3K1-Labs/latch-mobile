/**
 * Building blocks for the onboarding v2 screens (latch-mobile#95). Each one
 * mirrors a part of the "Onboarding v2 · Brand pass" frames in Figma: the white
 * card, the green and yellow note boxes, the label/value rows, the icon
 * points and the checklist status marks.
 */
import { font } from '@/src/theme/fonts';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { Theme } from '@/src/theme/theme';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import React from 'react';
import { ActivityIndicator, StyleProp, TouchableOpacity, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const Card = ({
  children,
  padded = true,
  style,
}: {
  children: React.ReactNode;
  /** false for lists of rows that carry their own vertical padding. */
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
}) => (
  <Box
    backgroundColor="inputBox"
    borderWidth={1}
    borderColor="inputOutline"
    borderRadius={20}
    paddingHorizontal="m"
    paddingVertical={padded ? 'm' : 'xs'}
    style={style}
  >
    {children}
  </Box>
);

export const Note = ({
  tone = 'green',
  title,
  icon,
  children,
}: {
  tone?: 'green' | 'warning';
  title: string;
  /** Optional icon in a dark tile on the left (green tone only). */
  icon?: PointIcon;
  children: React.ReactNode;
}) => {
  const theme = useTheme<Theme>();
  const green = tone === 'green';
  return (
    <Box
      flexDirection="row"
      alignItems="center"
      gap="sm"
      backgroundColor={green ? 'noteSurface' : 'warningSurface'}
      borderWidth={1}
      borderColor={green ? 'noteBorder' : 'warningBorder'}
      borderRadius={20}
      paddingHorizontal="m"
      style={{ paddingVertical: 16 }}
    >
      {green && icon ? (
        <Box
          width={44}
          height={44}
          borderRadius={22}
          alignItems="center"
          justifyContent="center"
          backgroundColor="noteIconTile"
        >
          <PointGlyph icon={icon} color={theme.colors.noteIcon} />
        </Box>
      ) : null}
      <Box flex={1} style={{ gap: 4 }}>
        <Text
          variant="p7"
          lineHeight={20}
          letterSpacing={0}
          {...font('semibold')}
          color={green ? 'noteTitle' : 'warningTitle'}
        >
          {title}
        </Text>
        <Text
          variant="p7"
          lineHeight={20}
          letterSpacing={0}
          color={green ? 'noteBody' : 'textSubheading'}
        >
          {children}
        </Text>
      </Box>
    </Box>
  );
};

const COPY_ICON = require('@/src/assets/images/profile/copy.svg');

/** A label on the left, its value on the right, divided from the next row. */
export const InfoRow = ({
  label,
  value,
  last,
  copy,
}: {
  label: string;
  value: string;
  last?: boolean;
  /** Adds a copy icon after the value. */
  copy?: { onPress: () => void; accessibilityLabel: string };
}) => {
  const theme = useTheme<Theme>();
  return (
    <Box
      flexDirection="row"
      alignItems="center"
      justifyContent="space-between"
      gap="s"
      borderBottomWidth={last ? 0 : 1}
      borderColor="inputOutline"
      style={{ paddingVertical: 10 }}
    >
      <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading">
        {label}
      </Text>
      <Box flexDirection="row" alignItems="center" gap="s" flexShrink={1}>
        <Text
          variant="p7"
          lineHeight={20}
          letterSpacing={0}
          {...font('medium')}
          color="textPrimary"
          textAlign="right"
          flexShrink={1}
        >
          {value}
        </Text>
        {copy && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={copy.accessibilityLabel}
            hitSlop={14}
            onPress={copy.onPress}
          >
            <Image
              source={COPY_ICON}
              contentFit="contain"
              tintColor={theme.colors.textSubheading}
              style={{ width: 18, height: 18 }}
            />
          </TouchableOpacity>
        )}
      </Box>
    </Box>
  );
};

// Solid icons for IconPoint, from the same sets as the Figma designs: Face ID
// from Myna UI (as on the settings rows), the rest from Material Symbols
// Rounded. All on a 24-unit grid.
const POINT_ICON_PATHS = {
  faceId: [
    "M9.367 2.25H9.4a.75.75 0 0 1 0 1.5c-1.132 0-1.937 0-2.566.052c-.62.05-1.005.147-1.31.302a3.25 3.25 0 0 0-1.42 1.42c-.155.305-.251.69-.302 1.31c-.051.63-.052 1.434-.052 2.566a.75.75 0 0 1-1.5 0v-.033c0-1.092 0-1.958.057-2.655c.058-.714.18-1.317.46-1.868a4.75 4.75 0 0 1 2.077-2.076c.55-.281 1.154-.403 1.868-.461c.697-.057 1.563-.057 2.655-.057m7.8 1.552c-.63-.051-1.435-.052-2.567-.052a.75.75 0 0 1 0-1.5h.033c1.092 0 1.958 0 2.655.057c.714.058 1.317.18 1.869.46a4.75 4.75 0 0 1 2.075 2.077c.281.55.403 1.154.461 1.868c.057.697.057 1.563.057 2.655V9.4a.75.75 0 0 1-1.5 0c0-1.132 0-1.937-.052-2.566c-.05-.62-.147-1.005-.302-1.31a3.25 3.25 0 0 0-1.42-1.42c-.305-.155-.69-.251-1.31-.302M8 7.25a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V8A.75.75 0 0 1 8 7.25m8 0a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V8a.75.75 0 0 1 .75-.75M12 9a.75.75 0 0 1 .75.75v4a.75.75 0 0 1-.75.75h-1a.75.75 0 0 1 0-1.5h.25V9.75A.75.75 0 0 1 12 9m-9 4.85a.75.75 0 0 1 .75.75c0 1.133 0 1.937.052 2.566c.05.62.147 1.005.302 1.31a3.25 3.25 0 0 0 1.42 1.42c.305.155.69.251 1.31.302c.63.051 1.434.052 2.566.052a.75.75 0 0 1 0 1.5h-.033c-1.092 0-1.958 0-2.655-.057c-.714-.058-1.317-.18-1.868-.46a4.75 4.75 0 0 1-2.076-2.076c-.281-.552-.403-1.155-.461-1.869c-.057-.697-.057-1.563-.057-2.655V14.6a.75.75 0 0 1 .75-.75m18 0a.75.75 0 0 1 .75.75v.033c0 1.092 0 1.958-.057 2.655c-.058.714-.18 1.317-.46 1.869a4.75 4.75 0 0 1-2.076 2.075c-.552.281-1.155.403-1.869.461c-.697.057-1.563.057-2.655.057H14.6a.75.75 0 0 1 0-1.5c1.133 0 1.937 0 2.566-.052c.62-.05 1.005-.147 1.31-.302a3.25 3.25 0 0 0 1.42-1.42c.155-.305.251-.69.302-1.31c.051-.63.052-1.434.052-2.566a.75.75 0 0 1 .75-.75M8.47 15.97a.75.75 0 0 1 1.06 0c.578.577 1.494.905 2.47.905s1.892-.328 2.47-.905a.75.75 0 1 1 1.06 1.06c-.922.923-2.256 1.345-3.53 1.345s-2.608-.422-3.53-1.345a.75.75 0 0 1 0-1.06",
  ],
  fingerprint: [
    "M12.025 4.475q2.65 0 5 1.138T20.95 8.9q.175.225.113.4t-.213.3t-.35.113t-.35-.213q-1.375-1.95-3.537-2.987t-4.588-1.038t-4.55 1.038T3.95 9.5q-.15.225-.35.25t-.35-.1q-.175-.125-.213-.312t.113-.388q1.55-2.125 3.888-3.3t4.987-1.175m0 2.35q3.375 0 5.8 2.25t2.425 5.575q0 1.25-.887 2.088t-2.163.837t-2.187-.837t-.913-2.088q0-.825-.612-1.388t-1.463-.562t-1.463.563t-.612 1.387q0 2.425 1.438 4.05t3.712 2.275q.225.075.3.25t.025.375q-.05.175-.2.3t-.375.075q-2.6-.65-4.25-2.588T8.95 14.65q0-1.25.9-2.1t2.175-.85t2.175.85t.9 2.1q0 .825.625 1.388t1.475.562t1.45-.562t.6-1.388q0-2.9-2.125-4.875T12.05 7.8T6.975 9.775t-2.125 4.85q0 .6.113 1.5t.537 2.1q.075.225-.012.4t-.288.25t-.387-.012t-.263-.288q-.375-.975-.537-1.937T3.85 14.65q0-3.325 2.413-5.575t5.762-2.25m0-4.8q1.6 0 3.125.387t2.95 1.113q.225.125.263.3t-.038.35t-.25.275t-.425-.025q-1.325-.675-2.738-1.037t-2.887-.363q-1.45 0-2.85.338T6.5 4.425q-.2.125-.4.063t-.3-.263t-.05-.362t.25-.288q1.4-.75 2.925-1.15t3.1-.4m0 7.225q2.325 0 4 1.563T17.7 14.65q0 .225-.137.363t-.363.137q-.2 0-.35-.137t-.15-.363q0-1.875-1.388-3.137t-3.287-1.263t-3.262 1.263T7.4 14.65q0 2.025.7 3.438t2.05 2.837q.15.15.15.35t-.15.35t-.35.15t-.35-.15q-1.475-1.55-2.262-3.162T6.4 14.65q0-2.275 1.65-3.838t3.975-1.562M12 14.15q.225 0 .363.15t.137.35q0 1.875 1.35 3.075t3.15 1.2q.15 0 .425-.025t.575-.075q.225-.05.388.063t.212.337q.05.2-.075.35t-.325.2q-.45.125-.787.138t-.413.012q-2.225 0-3.863-1.5T11.5 14.65q0-.2.138-.35t.362-.15",
  ],
  noWriting: [
    "M21 6.4q0 .4-.137.763t-.438.662l-4.175 4.15q-.3.3-.7.3t-.7-.3L12.025 9.15q-.3-.3-.3-.7t.3-.7L16.2 3.575q.3-.3.663-.437T17.625 3t.775.15t.65.45L20.425 5q.3.275.437.65T21 6.4m-1.9 15.5l-6.375-6.35l-4.9 4.875q-.275.275-.638.425t-.762.15H4q-.425 0-.713-.288T3 20v-2.4q0-.4.15-.763t.425-.637l4.9-4.9L2.1 4.9q-.3-.3-.288-.7t.313-.7t.713-.3t.712.3l16.975 16.975q.3.3.288.713t-.313.712t-.7.3t-.7-.3M17.6 7.8L19 6.4L17.6 5l-1.4 1.4z",
  ],
  cloudBackup: [
    "m10.325 14.125l-1.4-1.4q-.3-.3-.7-.3t-.7.3t-.3.713t.3.712L9.65 16.3q.3.3.7.3t.7-.3l4.225-4.225q.3-.3.3-.725t-.3-.725t-.725-.3t-.725.3zM6.5 20q-2.275 0-3.887-1.575T1 14.575q0-1.95 1.175-3.475T5.25 9.15q.625-2.3 2.5-3.725T12 4q2.925 0 4.963 2.038T19 11q1.725.2 2.863 1.488T23 15.5q0 1.875-1.312 3.188T18.5 20z",
  ],
  private: [
    "m19.1 21.9l-3.5-3.45q-.875.275-1.775.413T12 19q-3.35 0-6.125-1.8t-4.35-4.75q-.125-.225-.187-.462t-.063-.488t.063-.488t.187-.462q.55-.975 1.175-1.9T4.15 7L2.075 4.9Q1.8 4.625 1.8 4.213t.3-.713q.275-.275.7-.275t.7.275l17 17q.275.275.288.688t-.288.712q-.275.275-.7.275t-.7-.275M12 16q.275 0 .525-.025t.5-.1l-5.4-5.4q-.075.25-.1.5T7.5 11.5q0 1.875 1.313 3.188T12 16m0-12q3.35 0 6.138 1.813t4.362 4.762q.125.2.188.438t.062.487t-.05.488t-.175.437q-.475.925-1.062 1.75t-1.313 1.55q-.35.35-.825.325t-.825-.375l-2-2q-.175-.175-.225-.413t.025-.487q.1-.325.15-.625t.05-.65q0-1.875-1.312-3.187T12 7q-.35 0-.65.05t-.625.15q-.25.075-.5.025T9.8 7l-.825-.825q-.475-.475-.312-1.1t.787-.8q.625-.125 1.263-.2T12 4m1.975 5.65q.275.325.462.713t.238.812q.025.2-.15.275t-.325-.075l-2.05-2.05Q12 9.175 12.088 9t.287-.175q.475.05.875.263t.725.562",
  ],
  devices: [
    "M11 20H3q-.425 0-.712-.288T2 19t.288-.712T3 18h8q.425 0 .713.288T12 19t-.288.713T11 20m-6-3q-.825 0-1.412-.587T3 15V6q0-.825.588-1.412T5 4h14q.825 0 1.413.588T21 6h-5.5q-1.45 0-2.475 1.025T12 9.5V16q0 .425-.288.713T11 17zm10.5 3q-.625 0-1.062-.437T14 18.5v-9q0-.625.438-1.062T15.5 8h5q.625 0 1.063.438T22 9.5v9q0 .625-.437 1.063T20.5 20zm2.5-7.5q.325 0 .538-.225t.212-.525q0-.325-.213-.537T18 11q-.3 0-.525.213t-.225.537q0 .3.225.525T18 12.5",
  ],
  lock: [
    "M12 2a5 5 0 0 1 5 5v3a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3V7a5 5 0 0 1 5-5m0 12a2 2 0 0 0-1.995 1.85L10 16a2 2 0 1 0 2-2m0-10a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3",
  ],
  key: [
    "M9.125 14.125Q10 13.25 10 12t-.875-2.125T7 9t-2.125.875T4 12t.875 2.125T7 15t2.125-.875M7 18q-2.5 0-4.25-1.75T1 12t1.75-4.25T7 6q2.025 0 3.538 1.15T12.65 10h8.375L23 11.975l-3.5 4L17 14l-2 2l-2-2h-.35q-.625 1.8-2.175 2.9T7 18",
  ],
} as const;

export type PointIcon = keyof typeof POINT_ICON_PATHS;

/** A solid icon from the onboarding set, 24pt. */
export const PointGlyph = ({ icon, color }: { icon: PointIcon; color: string }) => (
  <Svg width={24} height={24} viewBox="0 0 24 24">
    {POINT_ICON_PATHS[icon].map((d) => (
      <Path key={d} d={d} fill={color} />
    ))}
  </Svg>
);

/** One fact in its own card: a solid icon, a title and a one-line subtitle. */
export const IconPoint = ({
  icon,
  title,
  children,
}: {
  icon: PointIcon;
  title: string;
  children: React.ReactNode;
}) => {
  const theme = useTheme<Theme>();
  return (
    <Card>
      <Box flexDirection="row" alignItems="center" gap="m">
        <PointGlyph icon={icon} color={theme.colors.textPrimary} />
        <Box flex={1} style={{ gap: 2 }}>
          <Text variant="p6" lineHeight={22} letterSpacing={0} {...font('medium')} color="textPrimary">
            {title}
          </Text>
          <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading">
            {children}
          </Text>
        </Box>
      </Box>
    </Card>
  );
};

export type CheckStatus = 'done' | 'active' | 'pending' | 'error';

const MARK = 20;

export const StatusMark = ({
  status,
  reduceMotion,
}: {
  status: CheckStatus;
  reduceMotion?: boolean;
}) => {
  const theme = useTheme<Theme>();
  if (status === 'done') {
    return (
      <Box
        width={MARK}
        height={MARK}
        borderRadius={MARK / 2}
        alignItems="center"
        justifyContent="center"
        backgroundColor="accentGreen"
      >
        <Ionicons name="checkmark" size={13} color="#FFFFFF" />
      </Box>
    );
  }
  if (status === 'error') {
    return (
      <Box
        width={MARK}
        height={MARK}
        borderRadius={MARK / 2}
        alignItems="center"
        justifyContent="center"
        backgroundColor="danger900"
      >
        <Ionicons name="close" size={13} color="#FFFFFF" />
      </Box>
    );
  }
  if (status === 'active') {
    return reduceMotion ? (
      <Box
        width={MARK}
        height={MARK}
        borderRadius={MARK / 2}
        alignItems="center"
        justifyContent="center"
        backgroundColor="badgeGreen"
      >
        <Box width={6} height={6} borderRadius={3} backgroundColor="accentGreen" />
      </Box>
    ) : (
      <Box width={MARK} height={MARK} alignItems="center" justifyContent="center">
        <ActivityIndicator size="small" color={theme.colors.accentGreen} />
      </Box>
    );
  }
  return (
    <Box width={MARK} height={MARK} borderRadius={MARK / 2} borderWidth={1.5} borderColor="inputOutline" />
  );
};

/** One row of a status list: the mark, a title and an optional line under it. */
export const StatusRow = ({
  status,
  title,
  caption,
  last,
  reduceMotion,
  onPress,
  accessibilityHint,
}: {
  status: CheckStatus;
  title: string;
  caption?: string;
  last?: boolean;
  reduceMotion?: boolean;
  /** Makes the row a link with a trailing chevron. */
  onPress?: () => void;
  accessibilityHint?: string;
}) => {
  const theme = useTheme<Theme>();
  const content = (
    <Box
      flexDirection="row"
      alignItems="center"
      gap="sm"
      borderBottomWidth={last ? 0 : 1}
      borderColor="inputOutline"
      style={{ paddingVertical: 12 }}
    >
      <StatusMark status={status} reduceMotion={reduceMotion} />
      <Box flex={1} style={{ gap: 2 }}>
        <Text
          variant="p6"
          lineHeight={22}
          letterSpacing={0}
          {...font('medium')}
          color={status === 'pending' && !onPress ? 'textSubheading' : 'textPrimary'}
        >
          {title}
        </Text>
        {caption ? (
          <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading">
            {caption}
          </Text>
        ) : null}
      </Box>
      {onPress && <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />}
    </Box>
  );
  if (!onPress) return content;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: status === 'done' }}
      activeOpacity={0.7}
      onPress={onPress}
    >
      {content}
    </TouchableOpacity>
  );
};

/** A plain centred text link under a primary button. */
export const TextLink = ({
  label,
  onPress,
  tone = 'default',
  disabled,
}: {
  label: string;
  onPress: () => void;
  tone?: 'default' | 'muted' | 'warning';
  disabled?: boolean;
}) => (
  <TouchableOpacity
    accessibilityRole="button"
    activeOpacity={0.7}
    disabled={disabled}
    onPress={onPress}
    style={{ alignItems: 'center', paddingVertical: 12, opacity: disabled ? 0.5 : 1 }}
  >
    <Text
      variant="p6"
      lineHeight={24}
      letterSpacing={0}
      {...font('medium')}
      color={tone === 'warning' ? 'warningTitle' : tone === 'muted' ? 'textSubheading' : 'textPrimary'}
    >
      {label}
    </Text>
  </TouchableOpacity>
);
