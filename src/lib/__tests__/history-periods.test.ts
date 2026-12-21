import { format } from 'date-fns';

import { rangeFor } from '../history-periods';

const NOW = new Date(2026, 11, 23, 15); // a Wednesday
const days = (period: Parameters<typeof rangeFor>[0]) => {
  const { start, end } = rangeFor(period, NOW);
  return [start, end].map((d) => format(d, 'yyyy-MM-dd'));
};

it('covers the days each preset names', () => {
  expect(days('This week')).toEqual(['2026-12-20', '2026-12-23']);
  expect(days('Last week')).toEqual(['2026-12-13', '2026-12-19']);
  expect(days('This month')).toEqual(['2026-12-01', '2026-12-23']);
  expect(days('This year')).toEqual(['2026-01-01', '2026-12-23']);
});
