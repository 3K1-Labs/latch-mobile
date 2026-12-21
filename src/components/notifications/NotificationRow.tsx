import { useTheme } from '@shopify/restyle';
import { Image } from 'expo-image';
import { StyleSheet, TouchableOpacity } from 'react-native';

import type { AppNotification } from '@/src/api/notifications';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { useNow } from '@/src/hooks/use-now';
import { notificationKind, type NotificationKind } from '@/src/lib/notification-kinds';
import { font } from '@/src/theme/fonts';
import { Theme } from '@/src/theme/theme';
import { formatRelativeTime } from '@/src/utils';

const ICONS: Record<NotificationKind, number> = {
  security: require('@/src/assets/images/notifications/security.svg'),
  news: require('@/src/assets/images/notifications/news.svg'),
  other: require('@/src/assets/images/notifications/other.svg'),
};

interface Props {
  item: AppNotification;
  onPress: (item: AppNotification) => void;
}

const NotificationRow = ({ item, onPress }: Props) => {
  const theme = useTheme<Theme>();
  const now = useNow(60_000);

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${item.read ? '' : 'Unread. '}${item.title}. ${item.body}`}
      onPress={() => onPress(item)}
    >
      <Box
        flexDirection="row"
        alignItems="flex-start"
        gap="m"
        style={[styles.row, !item.read && { backgroundColor: `${theme.colors.primary700}14` }]}
      >
        <Box
          width={40}
          height={40}
          borderRadius={20}
          backgroundColor="inputOutline"
          justifyContent="center"
          alignItems="center"
        >
          <Image
            source={ICONS[notificationKind(item.type)]}
            contentFit="contain"
            tintColor={theme.colors.iconPrimary}
            style={styles.icon}
          />
        </Box>
        <Box flex={1} gap="xs">
          <Box flexDirection="row" alignItems="center" gap="s">
            <Text
              flex={1}
              fontSize={16}
              lineHeight={22}
              {...font(item.read ? 'medium' : 'semibold')}
              color="textPrimary"
              numberOfLines={1}
            >
              {item.title}
            </Text>
            {!item.read && (
              <Box width={8} height={8} borderRadius={4} backgroundColor="primary700" />
            )}
            <Text fontSize={13} lineHeight={18} color="textSubheading">
              {formatRelativeTime(item.created_at, now)}
            </Text>
          </Box>
          <Text fontSize={14} lineHeight={20} color="textSubheading">
            {item.body}
          </Text>
        </Box>
      </Box>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  icon: {
    width: 20,
    height: 20,
  },
});

export default NotificationRow;
