import { formatTokenAmount } from './format-amount';

describe('formatTokenAmount', () => {
  it.each([
    ['0', '0.00'],
    ['0.0000000', '0.00'],
    ['320', '320.00'],
    ['1250.5000000', '1,250.50'],
    ['10432.1234567', '10,432.12'],
    ['1.15', '1.15'],
    ['1.0000001', '1.00'],
    ['0.5', '0.50'],
    ['0.0012345', '0.0012'],
    ['0.0000001', '0.0000001'],
    ['1e-7', '0.0000001'],
  ])('shows %s as %s', (amount, expected) => {
    expect(formatTokenAmount(amount)).toBe(expected);
  });

  it('never shows more than you have', () => {
    expect(formatTokenAmount('1.9999999')).toBe('1.99');
    expect(formatTokenAmount('0.9999999')).toBe('0.99');
  });
});
