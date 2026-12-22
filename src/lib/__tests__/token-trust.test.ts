import { Asset, Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
import { getWellKnownTokens } from '../../constants/known-tokens';
import { isVerifiedToken, priceOf } from '../token-trust';

jest.mock('../../constants/config', () => ({
  ACTIVE_NETWORK: { network: 'PUBLIC' },
  STELLAR_NETWORK_PASSPHRASE: 'Public Global Stellar Network ; September 2015',
}));

const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const XLM_ID = Asset.native().contractId(Networks.PUBLIC);
const usdc = getWellKnownTokens().find((t) => t.code === 'USDC')!;
const USDC_ID = new Asset(usdc.code, usdc.issuer!).contractId(Networks.PUBLIC);

it('trusts XLM and the tokens we ship, with or without their contract', () => {
  expect(isVerifiedToken({ code: 'XLM' })).toBe(true);
  expect(isVerifiedToken({ code: 'XLM', sacContractId: XLM_ID })).toBe(true);
  expect(isVerifiedToken(usdc)).toBe(true);
  expect(isVerifiedToken({ code: 'USDC', sacContractId: USDC_ID })).toBe(true);
});

it('trusts nothing else, however well known', () => {
  // A real token on every list is still not one we ship: no price, no total.
  expect(isVerifiedToken({ code: 'AQUA', issuer: Keypair.random().publicKey() })).toBe(false);
});

it('does not trust a copy of a shipped code', () => {
  expect(isVerifiedToken({ code: 'USDC', issuer: Keypair.random().publicKey() })).toBe(false);
  expect(isVerifiedToken({ code: 'XLM', issuer: Keypair.random().publicKey() })).toBe(false);
  expect(isVerifiedToken({ code: 'USDC', sacContractId: contract(9) })).toBe(false);
  expect(isVerifiedToken({ code: 'XLM', sacContractId: contract(9) })).toBe(false);
  expect(isVerifiedToken({ code: 'USDC' })).toBe(false);
  // The real contract claiming another token's code.
  expect(isVerifiedToken({ code: 'XLM', sacContractId: USDC_ID })).toBe(false);
  expect(isVerifiedToken({ code: 'EURC', sacContractId: USDC_ID })).toBe(false);
});

it('gives a token we do not trust no price', () => {
  const prices = { USDC: { price: '1' } };
  expect(priceOf(prices, { code: 'USDC' })).toEqual({ price: '1' });
  expect(priceOf(prices, { code: 'USDC', unverified: true })).toBeUndefined();
});
