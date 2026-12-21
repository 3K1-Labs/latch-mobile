import { Asset, Networks, StrKey } from '@stellar/stellar-sdk';
import type { TokenMap } from '../../api/token-list';
import { getWellKnownTokens } from '../../constants/known-tokens';
import { isVerifiedToken, priceOf } from '../token-trust';

jest.mock('../../constants/config', () => ({
  ACTIVE_NETWORK: { network: 'PUBLIC' },
  STELLAR_NETWORK_PASSPHRASE: 'Public Global Stellar Network ; September 2015',
}));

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

describe('a token known only by its contract', () => {
  const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
  const XLM_ID = Asset.native().contractId(Networks.PUBLIC);
  const usdc = getWellKnownTokens().find((t) => t.code === 'USDC')!;
  const USDC_ID = new Asset(usdc.code, usdc.issuer!).contractId(Networks.PUBLIC);
  const LISTED = contract(7);
  const withContract: TokenMap = {
    ...list,
    'BLND:': { code: 'BLND', issuer: '', contract: LISTED, icon: 'x', curated: true },
  };

  it('is trusted when it is the real XLM, our own USDC or on a hand-checked list', () => {
    expect(isVerifiedToken({ code: 'XLM', sacContractId: XLM_ID }, undefined)).toBe(true);
    expect(isVerifiedToken({ code: 'USDC', sacContractId: USDC_ID }, undefined)).toBe(true);
    expect(isVerifiedToken({ code: 'BLND', sacContractId: LISTED }, withContract)).toBe(true);
  });

  it('is not trusted just for calling itself USDC or XLM', () => {
    expect(isVerifiedToken({ code: 'USDC', sacContractId: contract(9) }, withContract)).toBe(false);
    expect(isVerifiedToken({ code: 'XLM', sacContractId: contract(9) }, withContract)).toBe(false);
    expect(isVerifiedToken({ code: 'USDC' }, withContract)).toBe(false);
    // The real contract, but claiming another token's code.
    expect(isVerifiedToken({ code: 'USDC', sacContractId: LISTED }, withContract)).toBe(false);
  });
});
