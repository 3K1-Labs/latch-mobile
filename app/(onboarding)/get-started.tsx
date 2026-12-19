/**
 * O-11 · Welcome back (onboarding v2, latch-mobile#95)
 *
 * The "I already have a wallet" entry: passkey sign-in first and preselected,
 * then email recovery. Importing a 12-word phrase (import-phrase.tsx) is not
 * offered: accounts are created with a passkey, so nobody has a phrase.
 */
import { font } from '@/src/theme/fonts';
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RoundBackButton, SetupButton, SetupTitle } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';

type OptionType = 'recover' | 'passkey';

const OPTIONS: { id: OptionType; title: string; description: string; recommended?: boolean }[] = [
  {
    id: 'passkey',
    title: 'Sign in with passkey',
    description: 'The fastest way back in. Nothing to type.',
    recommended: true,
  },
  {
    id: 'recover',
    title: 'Recover with email',
    description: 'Use your email and recovery password.',
  },
];

const GetStarted = () => {
  const statusBarStyle = useStatusBarStyle();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [selectedOption, setSelectedOption] = useState<OptionType>('passkey');

  const handleContinue = () => {
    switch (selectedOption) {
      case 'recover':
        router.push({ pathname: '/(onboarding)/collect-email', params: { mode: 'recovery' } });
        break;
      case 'passkey':
        router.push('/(onboarding)/sign-in-passkey');
        break;
    }
  };

  return (
    <Box flex={1} backgroundColor="surfaceBase">
      <StatusBar style={statusBarStyle} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
      >
        <RoundBackButton onPress={() => router.canGoBack() && router.back()} />

        <Box style={styles.title}>
          <SetupTitle title="Welcome back">How do you want to get back in?</SetupTitle>
        </Box>

        <Box gap="sm" style={styles.options} accessibilityRole="radiogroup">
          {OPTIONS.map((option) => {
            const selected = selectedOption === option.id;
            return (
              <TouchableOpacity
                key={option.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${option.title}${option.recommended ? ', recommended' : ''}`}
                accessibilityHint={option.description}
                activeOpacity={0.7}
                onPress={() => setSelectedOption(option.id)}
              >
                <Box
                  flexDirection="row"
                  gap="sm"
                  padding="m"
                  borderRadius={20}
                  backgroundColor="inputBox"
                  borderWidth={selected ? 1.5 : 1}
                  borderColor={selected ? 'accentGreen' : 'inputOutline'}
                >
                  <Box flex={1} style={styles.optionText}>
                    <Box flexDirection="row" alignItems="center" gap="s" flexWrap="wrap">
                      <Text
                        variant="p6"
                        lineHeight={22}
                        letterSpacing={0}
                        {...font('medium')}
                        color="textPrimary"
                      >
                        {option.title}
                      </Text>
                      {option.recommended && (
                        <Box backgroundColor="badgeGreen" borderRadius={10} style={styles.chip}>
                          <Text variant="p8" letterSpacing={0} color="textPrimary">
                            Recommended
                          </Text>
                        </Box>
                      )}
                    </Box>
                    <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading">
                      {option.description}
                    </Text>
                  </Box>
                  {selected ? (
                    <Box
                      width={20}
                      height={20}
                      borderRadius={10}
                      alignItems="center"
                      justifyContent="center"
                      backgroundColor="accentGreen"
                    >
                      <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                    </Box>
                  ) : (
                    <Box
                      width={20}
                      height={20}
                      borderRadius={10}
                      borderWidth={1.5}
                      borderColor="inputOutline"
                    />
                  )}
                </Box>
              </TouchableOpacity>
            );
          })}
        </Box>
      </ScrollView>

      <Box px="l" pt="m" style={{ paddingBottom: Math.max(insets.bottom, 24) }}>
        <SetupButton label="Continue" onPress={handleContinue} />
      </Box>
    </Box>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  title: {
    marginTop: 56,
  },
  options: {
    marginTop: 32,
  },
  optionText: {
    gap: 4,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
});

export default GetStarted;
