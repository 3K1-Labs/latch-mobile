import { endOfWeek, startOfMonth, startOfWeek, startOfYear, subWeeks } from 'date-fns';

import type { HistoryDateRange } from '@/src/store/history-filter';

export const PERIODS = ['This week', 'Last week', 'This month', 'This year', 'Custom'] as const;
export type Period = (typeof PERIODS)[number];

/** The dates a preset covers, up to today. */
export function rangeFor(period: Exclude<Period, 'Custom'>, now: Date): HistoryDateRange {
  switch (period) {
    case 'This week':
      return { period, start: startOfWeek(now), end: now };
    case 'Last week': {
      const lastWeek = subWeeks(now, 1);
      return { period, start: startOfWeek(lastWeek), end: endOfWeek(lastWeek) };
    }
    case 'This month':
      return { period, start: startOfMonth(now), end: now };
    case 'This year':
      return { period, start: startOfYear(now), end: now };
  }
}
