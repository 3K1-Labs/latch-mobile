import { Asset, Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
import { mergeLists } from '../../api/token-list';
import { getWellKnownTokens } from '../../constants/known-tokens';
import { splitHiddenTokens, tokenContractId, withoutHiddenPayments } from '../hidden-tokens';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../constants/config', () => ({
  ACTIVE_NETWORK: { network: 'TESTNET' },
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
}));

const issuer = Keypair.random().publicKey();
const spam = { code: 'SPAM', issuer };
const SPAM_ID = tokenContractId(spam)!;
const held = [{ sacContractId: 'XLM' }, { sacContractId: SPAM_ID, unverified: true }];

it('hides a token we do not ship', () => {
  const { visible, hidden } = splitHiddenTokens(held, {}, []);
  expect(visible).toEqual([held[0]]);
  expect(hidden).toEqual([held[1]]);
});

it('shows one the person chose, added, or holds a trustline for, and lets them hide it', () => {
  const chosen = [{ ...spam, name: 'SPAM' }];
  expect(splitHiddenTokens(held, { [SPAM_ID]: true }, []).hidden).toEqual([]);
  expect(splitHiddenTokens(held, {}, chosen).hidden).toEqual([]);
  expect(splitHiddenTokens(held, { [SPAM_ID]: false }, chosen).hidden).toEqual([held[1]]);
});

it('leaves hidden tokens out of activity, but never what the account did itself', () => {
  const row = (txType: string) => ({ txType, assetCode: 'SPAM', assetIssuer: issuer });
  const xlm = { txType: 'receive' };
  const rows = [row('receive'), row('send'), row('swap'), xlm];
  expect(withoutHiddenPayments(rows, {}, [])).toEqual([rows[1], rows[2], xlm]);
  expect(withoutHiddenPayments(rows, { [SPAM_ID]: true }, [])).toEqual(rows);
});

it('shows XLM and USDC payments with nothing downloaded', () => {
  const usdc = getWellKnownTokens().find((t) => t.code === 'USDC')!;
  const usdcId = new Asset(usdc.code, usdc.issuer!).contractId(Networks.TESTNET);
  const rows = [
    { txType: 'receive', assetType: 'native', assetContract: Asset.native().contractId(Networks.TESTNET) },
    { txType: 'receive', assetType: 'credit_alphanum4', assetCode: 'USDC', assetIssuer: usdc.issuer },
    { txType: 'receive', assetType: 'credit_alphanum4', assetCode: 'USDC', assetIssuer: usdc.issuer, assetContract: usdcId },
  ];
  expect(withoutHiddenPayments(rows, {}, [])).toEqual(rows);
});

it('hides a copy calling itself USDC or XLM', () => {
  const fake = StrKey.encodeContract(Buffer.alloc(32, 9));
  const rows = [
    { txType: 'receive', assetCode: 'USDC', assetContract: fake },
    { txType: 'receive', assetContract: fake },
    { txType: 'receive', assetCode: 'USDC', assetIssuer: issuer },
  ];
  expect(withoutHiddenPayments(rows, {}, [])).toEqual([]);
});

describe('token lists', () => {
  it('key entries by code and issuer only, first list winning', () => {
    const map = mergeLists([
      [{ code: 'aqua', issuer, icon: 'a' }],
      [{ code: 'AQUA', issuer, icon: 'b' }],
    ]);
    expect(Object.keys(map)).toEqual([`AQUA:${issuer}`]);
    expect(map[`AQUA:${issuer}`].icon).toBe('a');
  });

  it('leave out contract tokens, which have no issuer to tell copies apart by', () => {
    const map = mergeLists([[{ code: 'BLND', issuer: '', contract: 'CX', icon: 'x' }]]);
    expect(map).toEqual({});
  });
});

it('never shows a contract token on hold, even a send saved by an earlier version', () => {
  const fake = StrKey.encodeContract(Buffer.alloc(32, 9));
  const xlmId = Asset.native().contractId(Networks.TESTNET);
  const rows = [
    { txType: 'send', assetType: 'credit_alphanum4', assetCode: 'XLM', assetContract: fake },
    { txType: 'receive', assetType: 'credit_alphanum4', assetCode: 'BLND', assetContract: fake },
    { txType: 'send', assetType: 'native', assetContract: xlmId },
  ];
  expect(withoutHiddenPayments(rows, { [fake]: true }, [])).toEqual([rows[2]]);
});
