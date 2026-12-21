import { useTheme } from '@shopify/restyle';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, SectionList, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppNotification } from '@/src/api/notifications';
import NotificationRow from '@/src/components/notifications/NotificationRow';
import NotificationsEmptyState from '@/src/components/notifications/NotificationsEmptyState';
import Box from '@/src/components/shared/Box';
import Button from '@/src/components/shared/Button';
import Text from '@/src/components/shared/Text';
import UtilityHeader from '@/src/components/shared/UtilityHeader';
import {
  NOTIFICATIONS_QUERY_KEY,
  useMarkAllRead,
  useMarkRead,
  useNotifications,
} from '@/src/hooks/use-notifications';
import { notificationRoute, showsInNotifications } from '@/src/lib/notification-kinds';
import { Theme } from '@/src/theme/theme';
import { groupByDate } from '@/src/utils/group-by-date';

const NotificationsScreen = () => {
  const router = useRouter();
  const theme = useTheme<Theme>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const { data, isLoading, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useNotifications();
  const { mutate: markRead } = useMarkRead();
  const { mutate: markAllRead } = useMarkAllRead();

  const sections = useMemo(
    () =>
      groupByDate(
        (data?.pages.flatMap((p) => p.notifications) ?? []).filter((n) =>
          showsInNotifications(n.type),
        ),
        (n) => n.created_at,
      ),
    [data],
  );

  // Counted from what's listed: the badge count can include kinds this screen hides.
  const hasUnread = sections.some((section) => section.data.some((n) => !n.read));

  const handlePress = useCallback(
    (item: AppNotification) => {
      if (!item.read) markRead(item.id);
      const route = notificationRoute(item.type);
      if (route) router.push(route as Href);
    },
    [markRead, router],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    setRefreshing(false);
  };

  return (
    <Box
      flex={1}
      backgroundColor="cardbg"
      style={{ borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' }}
    >
      <StatusBar style="light" />

      <UtilityHeader title="Notifications" onBack={router.back} />

      {isError && !isLoading && (
        <Box
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          paddingHorizontal="m"
          paddingVertical="s"
          mx="m"
          mb="s"
        >
          <Text variant="p7" color="textSecondary">
            Could not load notifications.
          </Text>
          <TouchableOpacity onPress={() => refetch()}>
            <Text variant="p7" color="primary700">
              Retry
            </Text>
          </TouchableOpacity>
        </Box>
      )}

      {isLoading ? (
        <Box flex={1} justifyContent="center" alignItems="center">
          <ActivityIndicator size="large" color={theme.colors.primary700} />
        </Box>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <NotificationRow item={item} onPress={handlePress} />}
          renderSectionHeader={({ section: { title } }) => (
            <Box mt="l" mb="xs" paddingHorizontal="l">
              <Text variant="p7" color="textSecondary">
                {title}
              </Text>
            </Box>
          )}
          ListEmptyComponent={isError ? null : <NotificationsEmptyState />}
          ListFooterComponent={
            isFetchingNextPage ? (
              <Box paddingVertical="m" alignItems="center">
                <ActivityIndicator color={theme.colors.primary700} />
              </Box>
            ) : null
          }
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 }}
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme.colors.primary700}
            />
          }
        />
      )}

      {hasUnread && (
        <Box paddingHorizontal="l" pt="s" style={{ paddingBottom: insets.bottom + 8 }}>
          <Button label="Mark all as read" variant="outline" onPress={() => markAllRead()} />
        </Box>
      )}
    </Box>
  );
};

export default NotificationsScreen;
