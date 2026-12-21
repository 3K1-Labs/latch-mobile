import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { mergeLists, type TokenMap } from '../../api/token-list';
import { splitHiddenTokens, tokenContractId, withoutHiddenPayments } from '../hidden-tokens';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../constants/config', () => ({
  ACTIVE_NETWORK: { network: 'TESTNET' },
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
}));

const issuer = Keypair.random().publicKey();
const spam = { code: 'SPAM', issuer };
const SPAM_ID = tokenContractId(spam)!;
const held = [
  { sacContractId: 'XLM' },
  { sacContractId: SPAM_ID, unverified: true },
];

it('hides a token we cannot vouch for', () => {
  const { visible, hidden } = splitHiddenTokens(held, {}, []);
  expect(visible).toEqual([held[0]]);
  expect(hidden).toEqual([held[1]]);
});

it('shows one the person chose or added, and lets them hide it again', () => {
  const tracked = [{ ...spam, name: 'SPAM' }];
  expect(splitHiddenTokens(held, { [SPAM_ID]: true }, []).hidden).toEqual([]);
  expect(splitHiddenTokens(held, {}, tracked).hidden).toEqual([]);
  expect(splitHiddenTokens(held, { [SPAM_ID]: false }, tracked).hidden).toEqual([held[1]]);
});

it('leaves hidden tokens out of activity, but never what the account did itself', () => {
  const row = (txType: string) => ({ txType, assetCode: 'SPAM', assetIssuer: issuer });
  const xlm = { txType: 'receive' };
  const rows = [row('receive'), row('send'), row('swap'), xlm];
  const list: TokenMap = {};
  expect(withoutHiddenPayments(rows, list, {}, [])).toEqual([rows[1], rows[2], xlm]);
  expect(withoutHiddenPayments(rows, list, { [SPAM_ID]: true }, [])).toEqual(rows);
});

it('counts only the hand-checked lists as curated', () => {
  const top50 = [{ code: 'SPAM', issuer, icon: 'a' }, { code: 'REAL', issuer, icon: 'b' }];
  const map = mergeLists([top50, [{ code: 'REAL', issuer, icon: 'c' }]]);
  expect(map[`SPAM:${issuer}`].curated).toBe(false);
  expect(map[`REAL:${issuer}`].curated).toBe(true);
});

it('hides nothing until a token list has loaded, so real tokens are never lost', () => {
  const rows = [{ txType: 'receive', assetCode: 'AQUA', assetIssuer: issuer }];
  expect(withoutHiddenPayments(rows, undefined, {}, [])).toEqual(rows);
});

it('hides a custom contract calling itself USDC, but not one on a hand-checked list', () => {
  const fake = StrKey.encodeContract(Buffer.alloc(32, 9));
  const listed = StrKey.encodeContract(Buffer.alloc(32, 7));
  const list: TokenMap = {
    'BLND:': { code: 'BLND', issuer: '', contract: listed, icon: 'x', curated: true },
  };
  const fakeUsdc = { txType: 'receive', assetCode: 'USDC', assetContract: fake };
  const fakeXlm = { txType: 'receive', assetContract: fake };
  const blend = { txType: 'receive', assetCode: 'BLND', assetContract: listed };
  expect(withoutHiddenPayments([fakeUsdc, fakeXlm, blend], list, {}, [])).toEqual([blend]);
});
