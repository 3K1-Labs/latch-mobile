import type { TokenMap } from '../../api/token-list';
import { getWellKnownTokens } from '../../constants/known-tokens';
import { isVerifiedToken, priceOf } from '../token-trust';

jest.mock('../../constants/config', () => ({ ACTIVE_NETWORK: { network: 'PUBLIC' } }));

const item = (code: string, issuer: string, curated: boolean) => ({ code, issuer, icon: 'x', curated });
const list: TokenMap = {
  'AQUA:REAL': item('AQUA', 'REAL', true),
  AQUA: item('AQUA', 'REAL', true),
  'USDC:COPYCAT': item('USDC', 'COPYCAT', false),
};

it('trusts XLM, our own list and the hand-checked lists', () => {
  expect(isVerifiedToken({ code: 'XLM' }, undefined)).toBe(true);
  expect(isVerifiedToken(getWellKnownTokens()[0], undefined)).toBe(true);
  expect(isVerifiedToken({ code: 'AQUA', issuer: 'REAL' }, list)).toBe(true);
});

it('does not trust a copy, even one on the unchecked top-50 list', () => {
  expect(isVerifiedToken({ code: 'USDC', issuer: 'COPYCAT' }, list)).toBe(false);
  expect(isVerifiedToken({ code: 'AQUA', issuer: 'FAKE' }, list)).toBe(false);
  expect(isVerifiedToken({ code: 'XLM', issuer: 'FAKE' }, list)).toBe(false);
  expect(isVerifiedToken({ code: 'XLM', sacContractId: 'CFAKE' }, list)).toBe(false);
});

it('gives a token we do not trust no price', () => {
  const prices = { USDC: { price: '1' } };
  expect(priceOf(prices, { code: 'USDC' })).toEqual({ price: '1' });
  expect(priceOf(prices, { code: 'USDC', unverified: true })).toBeUndefined();
});
