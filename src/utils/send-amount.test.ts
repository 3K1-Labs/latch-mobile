import {
  fromRawAmount,
  groupAmount,
  maxSendable,
  toRawAmount,
  usdToTokenAmount,
} from './send-amount';

it('converts exactly, without float rounding', () => {
  expect(toRawAmount('1.5')).toBe(15000000n);
  expect(toRawAmount('0.')).toBe(0n);
  expect(fromRawAmount(toRawAmount('90071992547.1234567'))).toBe('90071992547.1234567');
  expect(fromRawAmount(toRawAmount('10000.0000000'))).toBe('10000');
});

it('keeps the fee back from Max', () => {
  expect(maxSendable('10000.0000000', '6084682')).toBe('9999.3915318');
  expect(maxSendable('10.5000000', '0')).toBe('10.5');
  expect(maxSendable('0.5000000', '6084682')).toBeNull();
});

it('groups thousands and keeps decimals as typed', () => {
  expect(groupAmount('1234567.1234567')).toBe('1,234,567.1234567');
  expect(groupAmount('1000.')).toBe('1,000.');
  expect(groupAmount('999')).toBe('999');
});

it('turns dollars into a short amount that is right to the cent', () => {
  expect(usdToTokenAmount(100, 0.120988)).toBe('826.53');
  expect(usdToTokenAmount(100, 1)).toBe('100');
  for (const price of [0.00001, 0.12, 1, 3500, 98000]) {
    expect(Math.abs(Number(usdToTokenAmount(100, price)) * price - 100)).toBeLessThan(0.011);
  }
});
