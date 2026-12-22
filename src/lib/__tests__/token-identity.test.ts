import { Asset, Networks, StrKey } from '@stellar/stellar-sdk';
import { getWellKnownTokens } from '../../constants/known-tokens';
import { identifyTokens, knownTokens } from '../token-identity';

jest.mock('../../constants/config', () => ({
  ACTIVE_NETWORK: { network: 'TESTNET' },
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
}));
const mockRpc = jest.fn();
jest.mock('../soroban-rpc', () => ({
  sorobanRpc: (...args: unknown[]) => mockRpc(...args),
  xdrBase64: () => 'key',
}));

const XLM_ID = Asset.native().contractId(Networks.TESTNET);
const usdc = getWellKnownTokens().find((t) => t.code === 'USDC')!;
const USDC_ID = new Asset(usdc.code, usdc.issuer!).contractId(Networks.TESTNET);
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 3));

beforeEach(() => mockRpc.mockReset());

it('knows XLM and the tokens we ship without the network', () => {
  const found = knownTokens([XLM_ID, USDC_ID, OTHER]);
  expect(found.get(XLM_ID)).toEqual({ code: 'XLM' });
  expect(found.get(USDC_ID)).toEqual({ code: 'USDC', issuer: usdc.issuer });
  expect(found.has(OTHER)).toBe(false);
});

it('never asks the network about them', async () => {
  await identifyTokens([XLM_ID, USDC_ID]);
  expect(mockRpc).not.toHaveBeenCalled();
});

it('rejects when the network fails, so the caller falls back to what is known', async () => {
  mockRpc.mockRejectedValue(new Error('offline'));
  await expect(identifyTokens([XLM_ID, OTHER])).rejects.toThrow('offline');
  expect([...knownTokens([XLM_ID, OTHER]).keys()]).toEqual([XLM_ID]);
});
