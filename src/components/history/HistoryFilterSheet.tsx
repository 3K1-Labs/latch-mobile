import { SetupButton } from '@/src/components/onboarding/SetupChrome';
import BottomSheet from '@/src/components/shared/BottomSheet';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { PERIODS, rangeFor, type Period } from '@/src/lib/history-periods';
import { useHistoryFilterStore } from '@/src/store/history-filter';
import { font } from '@/src/theme/fonts';
import { Theme } from '@/src/theme/theme';
import { useAppTheme } from '@/src/theme/ThemeContext';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useTheme } from '@shopify/restyle';
import { format } from 'date-fns';
import React, { useState } from 'react';
import { Platform, StyleSheet, TouchableOpacity } from 'react-native';

type Side = 'start' | 'end';

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** Narrows Activity to a stretch of dates. */
const HistoryFilterSheet = ({ visible, onClose }: Props) => (
  <BottomSheet visible={visible} onClose={onClose}>
    <FilterForm onClose={onClose} />
  </BottomSheet>
);

// Mounted afresh each time the sheet opens, so it starts from what is applied.
const FilterForm = ({ onClose }: { onClose: () => void }) => {
  const theme = useTheme<Theme>();
  const { isDark } = useAppTheme();
  const applied = useHistoryFilterStore((s) => s.range);
  const setRange = useHistoryFilterStore((s) => s.setRange);
  const clearRange = useHistoryFilterStore((s) => s.clear);
  const [range, setLocalRange] = useState(() => applied ?? rangeFor('This week', new Date()));
  const [editing, setEditing] = useState<Side | null>(null);

  const pick = (period: Period) => {
    if (period === 'Custom') {
      setLocalRange({ ...range, period });
      setEditing('start');
      return;
    }
    setEditing(null);
    setLocalRange(rangeFor(period, new Date()));
  };

  const handleDate = (event: DateTimePickerEvent, date?: Date) => {
    // Android's picker is a dialog that closes itself.
    if (Platform.OS === 'android') setEditing(null);
    if (event.type !== 'set' || !date || !editing) return;
    setLocalRange({ ...range, period: 'Custom', [editing]: date });
  };

  const apply = () => {
    // Picked in either order, the range still reads earliest to latest.
    const { period, start, end } = range;
    setRange(start <= end ? range : { period, start: end, end: start });
    onClose();
  };

  return (
    <Box style={styles.content}>
      <Text fontSize={20} lineHeight={28} {...font('semibold')} color="textPrimary">
        Filter by date
      </Text>

      <Box flexDirection="row" flexWrap="wrap" gap="s">
        {PERIODS.map((period) => {
          const selected = range.period === period;
          return (
            <TouchableOpacity
              key={period}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              activeOpacity={0.7}
              onPress={() => pick(period)}
              style={[
                styles.chip,
                { backgroundColor: selected ? '#FFC508' : theme.colors.inputBox },
              ]}
            >
              <Text
                fontSize={15}
                lineHeight={20}
                {...font('medium')}
                style={{ color: selected ? '#000000' : theme.colors.textPrimary }}
              >
                {period}
              </Text>
            </TouchableOpacity>
          );
        })}
      </Box>

      <Box flexDirection="row" gap="sm">
        {(['start', 'end'] as const).map((side) => (
          <TouchableOpacity
            key={side}
            accessibilityRole="button"
            activeOpacity={0.7}
            onPress={() => setEditing(editing === side ? null : side)}
            style={[
              styles.date,
              {
                backgroundColor: theme.colors.inputBox,
                borderColor: editing === side ? '#FFC508' : 'transparent',
              },
            ]}
          >
            <Text fontSize={13} lineHeight={18} color="textSubheading">
              {side === 'start' ? 'From' : 'To'}
            </Text>
            <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
              {format(range[side], 'd MMM yyyy')}
            </Text>
          </TouchableOpacity>
        ))}
      </Box>

      {editing && (
        <DateTimePicker
          key={editing}
          value={range[editing]}
          mode="date"
          display={Platform.OS === 'android' ? 'default' : 'spinner'}
          onChange={handleDate}
          maximumDate={new Date()}
          textColor={theme.colors.textPrimary}
          themeVariant={isDark ? 'dark' : 'light'}
          style={styles.picker}
        />
      )}

      <Box flexDirection="row" gap="sm" style={styles.actions}>
        <TouchableOpacity
          accessibilityRole="button"
          activeOpacity={0.7}
          onPress={() => {
            clearRange();
            onClose();
          }}
          style={[styles.clear, { borderColor: theme.colors.textPrimary }]}
        >
          <Text fontSize={16} lineHeight={24} {...font('medium')} color="textPrimary">
            Clear
          </Text>
        </TouchableOpacity>
        <Box flex={1}>
          <SetupButton label="Apply" onPress={apply} />
        </Box>
      </Box>
    </Box>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 24,
    paddingTop: 12,
    gap: 20,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 100,
  },
  date: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 2,
  },
  picker: {
    width: '100%',
  },
  actions: {
    marginTop: 8,
  },
  clear: {
    flex: 1,
    height: 48,
    borderRadius: 100,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default HistoryFilterSheet;
