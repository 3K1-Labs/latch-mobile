/**
 * O-08 · Set up your account (onboarding v2, latch-mobile#95)
 *
 * Five short steps after the account exists. Each row opens a screen that
 * already exists; "Set your first control" waits for Controls to ship.
 * Only the passkey step is marked done for now — the others don't record
 * completion yet.
 */
import { font } from '@/src/theme/fonts';
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { Card, StatusRow, TextLink } from '@/src/components/onboarding/OnboardingParts';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { EMAIL_BACKUP_LIVE } from '@/src/constants/constants';
import { PHONE_ONLY_NAME, usePasskeyHome } from '@/src/lib/passkey-store-name';
import { useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TOTAL_STEPS = 5;

const SetupChecklist = () => {
  const router = useRouter();
  const statusBarStyle = useStatusBarStyle();
  const insets = useSafeAreaInsets();
  const passkeyHome = usePasskeyHome();

  const open = (href: Href) => router.push(href);
  const doneCount = 1;

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 32, paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        <Text
          variant="p4"
          {...font('semibold')}
          color="textPrimary"
          accessibilityRole="header"
        >
          Set up your account
        </Text>

        <Card style={styles.block}>
          <Text variant="p6" lineHeight={22} letterSpacing={0} {...font('medium')} color="textPrimary">
            Your account is a smart account
          </Text>
          <Box
            height={6}
            borderRadius={3}
            backgroundColor="inputOutline"
            overflow="hidden"
            style={styles.progress}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: TOTAL_STEPS, now: doneCount }}
          >
            <Box
              height={6}
              borderRadius={3}
              backgroundColor="accentGreen"
              style={{ width: `${(doneCount / TOTAL_STEPS) * 100}%` }}
            />
          </Box>
          <Text variant="p7" lineHeight={20} letterSpacing={0} {...font('medium')} color="textPrimary">
            {doneCount} of {TOTAL_STEPS} done
          </Text>
        </Card>

        <Card padded={false} style={styles.block}>
          <StatusRow
            status="done"
            title="Create your passkey"
            caption={passkeyHome === PHONE_ONLY_NAME ? 'On this phone only' : `Saved in ${passkeyHome}`}
          />
          <StatusRow
            status="pending"
            title="Add money"
            caption="Fund with a card or receive from another wallet"
            onPress={() => open('/receive-token')}
          />
          <StatusRow
            status="pending"
            title="Check where your passkey lives"
            caption="And how to sign in on a new phone"
            onPress={() => open('/account-signers')}
          />
          <StatusRow
            status="pending"
            title="Add a backup key"
            caption="So you can get back in if you lose your passkey"
            onPress={() => open('/add-backup-signer')}
          />
          <StatusRow
            status="pending"
            title="Set your first control"
            caption="Coming soon: a savings lock or a second approval for big moves"
            last
          />
        </Card>

        {EMAIL_BACKUP_LIVE && (
          <Card padded={false} style={styles.block}>
            <StatusRow
              status="pending"
              title="Add an email (optional)"
              caption="Security alerts and an encrypted backup"
              onPress={() =>
                open({ pathname: '/(onboarding)/collect-email', params: { flow: 're-anchor' } })
              }
              last
            />
          </Card>
        )}

        <TextLink label="Hide for now" tone="muted" onPress={() => router.replace('/(tabs)')} />
      </ScrollView>
    </Box>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 24,
  },
  block: {
    marginTop: 16,
  },
  progress: {
    marginTop: 12,
    marginBottom: 8,
  },
});

export default SetupChecklist;
