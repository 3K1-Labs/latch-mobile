import { MAX_TEXT_SCALE } from '@/src/utils/max-text-scale';
import { font } from '@/src/theme/fonts';
import { SetupButton } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { useStellarTransactions } from '@/src/hooks/use-stellar-transactions';
import { getRecentRecipients, pickRecentRecipients } from '@/src/lib/recent-recipients';
import { useAddressBookStore } from '@/src/store/address-book';
import { useWalletStore } from '@/src/store/wallet';
import { Theme } from '@/src/theme/theme';
import { shortenAddress } from '@/src/utils';
import { useTheme } from '@shopify/restyle';
import { StrKey } from '@stellar/stellar-sdk';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Recipient } from './types';

const PASTE = require('@/src/assets/images/send/paste.svg');
const RECENT_LIMIT = 3;

const isValidAddress = (a: string) =>
  StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);

const initials = (label: string) =>
  label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

const ContactRow = ({
  label,
  subtitle,
  onPress,
}: {
  label: string;
  subtitle: string;
  onPress: () => void;
}) => (
  <TouchableOpacity accessibilityRole="button" activeOpacity={0.7} onPress={onPress}>
    <Box
      flexDirection="row"
      alignItems="center"
      backgroundColor="inputBox"
      borderColor="inputOutline"
      borderWidth={1}
      borderRadius={16}
      style={styles.row}
    >
      <Box
        width={40}
        height={40}
        borderRadius={20}
        justifyContent="center"
        alignItems="center"
        backgroundColor="avatarBgStrong"
        style={styles.avatar}
      >
        <Text
          fontSize={12}
          lineHeight={24}
          letterSpacing={0.24}
          {...font('semibold')}
          color="textPrimary"
        >
          {initials(label)}
        </Text>
      </Box>
      <Box flex={1} style={styles.rowText}>
        <Text
          fontSize={16}
          lineHeight={24}
          letterSpacing={0.32}
          color="textPrimary"
          numberOfLines={1}
        >
          {label}
        </Text>
        <Text fontSize={12} lineHeight={15} letterSpacing={0.24} color="textSubheading">
          {subtitle}
        </Text>
      </Box>
    </Box>
  </TouchableOpacity>
);

interface Props {
  onSelectWallet: (recipient: Recipient) => void;
  initialAddress?: string;
}

const RecipientStep = ({ onSelectWallet, initialAddress }: Props) => {
  const theme = useTheme<Theme>();
  const [address, setAddress] = useState(initialAddress ?? '');
  const addressBookEntries = useAddressBookStore((s) => s.entries);
  const rehydrateAddressBook = useAddressBookStore((s) => s.rehydrate);
  const findEntry = useAddressBookStore((s) => s.findByAddress);
  const smartAccountAddress = useWalletStore((s) => s.smartAccountAddress);
  const { data: payments } = useStellarTransactions(smartAccountAddress);

  useEffect(() => {
    rehydrateAddressBook();
  }, [rehydrateAddressBook]);

  const entries = useMemo(
    () => Object.values(addressBookEntries).sort((a, b) => a.createdAt - b.createdAt),
    [addressBookEntries],
  );

  const [remembered, setRemembered] = useState<string[]>([]);
  useEffect(() => {
    if (smartAccountAddress) getRecentRecipients(smartAccountAddress).then(setRemembered);
  }, [smartAccountAddress]);

  const recent = useMemo(
    () =>
      smartAccountAddress
        ? pickRecentRecipients(smartAccountAddress, remembered, payments ?? [])
            .filter(isValidAddress)
            .slice(0, RECENT_LIMIT)
        : [],
    [payments, remembered, smartAccountAddress],
  );

  const trimmed = address.trim();
  const isValid = isValidAddress(trimmed);
  const showError = trimmed.length > 0 && !isValid;

  const select = (to: string) => {
    const entry = findEntry(to);
    onSelectWallet({ address: to, label: entry?.label });
  };

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    setAddress(text.trim());
  };

  return (
    // Keeps Continue above the keyboard after typing an address.
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <Box
          flexDirection="row"
          alignItems="center"
          backgroundColor="inputBox"
          borderRadius={24}
          borderWidth={1}
          borderColor={showError ? 'inputError' : 'inputBox'}
          style={styles.input}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Paste address"
            hitSlop={10}
            onPress={handlePaste}
          >
            <Image source={PASTE} contentFit="contain" style={styles.pasteIcon} />
          </TouchableOpacity>
          <TextInput
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
            value={address}
            onChangeText={setAddress}
            placeholder="Select or paste address"
            placeholderTextColor={theme.colors.textPlaceholder}
            autoCapitalize="characters"
            autoCorrect={false}
            // A full 56-char address wraps to two lines; let the field grow to show it.
            multiline
            scrollEnabled={false}
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
            style={[styles.textInput, { color: theme.colors.textPrimary }]}
          />
        </Box>
        {showError && (
          <Text fontSize={12} lineHeight={18} color="inputError" style={styles.error}>
            Enter a valid Stellar G-address or smart account C-address
          </Text>
        )}

        {entries.length > 0 && (
          <Box style={styles.section}>
            <Text fontSize={14} lineHeight={22} letterSpacing={0.14} color="textSubheading">
              Address book
            </Text>
            <Box style={styles.list}>
              {entries.map((entry) => (
                <ContactRow
                  key={entry.id}
                  label={entry.label}
                  subtitle={shortenAddress(entry.address)}
                  onPress={() => select(entry.address)}
                />
              ))}
            </Box>
          </Box>
        )}

        {recent.length > 0 && (
          <Box style={styles.section}>
            <Text fontSize={14} lineHeight={22} letterSpacing={0.14} color="textSubheading">
              Most recent
            </Text>
            <Box style={styles.list}>
              {recent.map((to) => {
                const label = findEntry(to)?.label;
                return (
                  <ContactRow
                    key={to}
                    label={label ?? shortenAddress(to)}
                    subtitle={
                      label
                        ? shortenAddress(to)
                        : to.startsWith('C')
                          ? 'Smart account'
                          : 'Stellar account'
                    }
                    onPress={() => select(to)}
                  />
                );
              })}
            </Box>
          </Box>
        )}
      </ScrollView>

      {isValid && (
        <Box style={styles.footer}>
          <SetupButton label="Continue" onPress={() => select(trimmed)} />
        </Box>
      )}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 40,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 22,
    paddingVertical: 12,
    gap: 10,
  },
  pasteIcon: {
    width: 16,
    height: 16,
  },
  textInput: {
    flex: 1,
    padding: 0,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'center',
    ...font('regular'),
  },
  error: {
    marginTop: 8,
    paddingHorizontal: 8,
  },
  section: {
    marginTop: 18,
    gap: 18,
  },
  list: {
    gap: 10,
  },
  row: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 14,
  },
  avatar: {},
  rowText: {
    gap: 2,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
});

export default RecipientStep;
