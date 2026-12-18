import React from 'react';
import { Pressable, StyleSheet, TextInput } from 'react-native';

import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { font } from '@/src/theme/fonts';

interface Props {
  inputRef: React.RefObject<TextInput | null>;
  value: string;
  onChange: (code: string) => void;
  onSubmit: () => void;
  length?: number;
  error?: boolean;
}

/** Emailed code, one box per digit. One real input sits over the boxes, so paste and autofill work. */
const CodeInput = ({ inputRef, value, onChange, onSubmit, length = 6, error }: Props) => (
  <Pressable onPress={() => inputRef.current?.focus()} style={styles.boxes}>
    {Array.from({ length }).map((_, i) => {
      const active = i === value.length;
      return (
        <Box
          key={i}
          flex={1}
          height={56}
          borderRadius={16}
          borderWidth={active && !error ? 1.5 : 1}
          alignItems="center"
          justifyContent="center"
          backgroundColor="inputBox"
          borderColor={error ? 'danger900' : active ? 'textPrimary' : 'inputOutline'}
        >
          <Text variant="p4" {...font('medium')} color="textPrimary">
            {value[i] ?? ''}
          </Text>
        </Box>
      );
    })}
    <TextInput
      ref={inputRef}
      accessibilityLabel={`${length}-digit code`}
      value={value}
      onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      autoCorrect={false}
      caretHidden
      onSubmitEditing={onSubmit}
      style={styles.hiddenInput}
    />
  </Pressable>
);

const styles = StyleSheet.create({
  boxes: {
    flexDirection: 'row',
    gap: 8,
  },
  hiddenInput: {
    ...StyleSheet.absoluteFill,
    opacity: 0,
  },
});

export default CodeInput;
