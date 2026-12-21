import type { StellarPayment } from '../../hooks/use-stellar-transactions';
import { rememberSacTransfers } from '../sac-transfer-cache';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockStore.delete(k)),
  multiRemove: jest.fn(async (ks: string[]) => ks.forEach((k) => mockStore.delete(k))),
}));
jest.mock('@/src/constants/config', () => ({
  ACTIVE_NETWORK: { network: 'TESTNET' },
  HORIZON_URL: 'https://horizon.test',
}));
jest.mock('@/src/constants/known-tokens', () => ({
  getWellKnownTokens: () => [{ code: 'USDC', issuer: 'GUSDC', name: 'USD Coin' }],
}));
jest.mock('../received-tokens', () => ({ clearReceivedTokens: jest.fn() }));
jest.mock('../../store/dashboard-prefs', () => ({
  useDashboardPrefsStore: { getState: () => ({ forgetTokenVisibility: jest.fn() }) },
}));

const ME = 'CME';
const row = (hash: string, amount: string, assetCode?: string): StellarPayment => ({
  id: hash,
  transactionHash: hash,
  type: 'invoke_host_function',
  txType: 'unknown',
  from: 'GSENDER',
  to: ME,
  amount,
  assetType: assetCode ? 'credit_alphanum4' : 'native',
  assetCode,
  createdAt: '2026-12-01T00:00:00Z',
});

// What the network says each saved transaction really moved.
const onChain: Record<string, object[]> = {
  realxlm: [{ asset_type: 'native', from: 'GSENDER', to: ME, amount: '5.0000000' }],
  // A custom contract announced this; no Stellar asset moved.
  spam: [],
};
let horizonDown = false;
const fetchMock = jest.fn(async (url: string) => {
  if (horizonDown) return { ok: false, status: 503 } as Response;
  const hash = url.split('/transactions/')[1].split('/')[0];
  if (!(hash in onChain)) return { ok: false, status: 404 } as Response;
  return {
    ok: true,
    status: 200,
    json: async () => ({ _embedded: { records: [{ asset_balance_changes: onChain[hash] }] } }),
  } as Response;
});
global.fetch = fetchMock as unknown as typeof fetch;

const legacy = [
  row('realxlm', '5.0000000'),
  row('spam', '1000000.0000000'),
  row('usdc', '2.0000000', 'USDC'),
];

beforeEach(() => {
  mockStore.clear();
  horizonDown = false;
  fetchMock.mockClear();
  mockStore.set('latch.sacTransfers.v1', JSON.stringify({ [`TESTNET:${ME}`]: legacy }));
});

it('checks history saved before tokens were read from the chain, once', async () => {
  const kept = await rememberSacTransfers(ME, []);
  expect(kept.map((tx) => tx.transactionHash).sort()).toEqual(['realxlm', 'usdc']);
  // Our own USDC only needed its issuer; the rest were looked up.
  expect(kept.find((tx) => tx.transactionHash === 'usdc')?.assetIssuer).toBe('GUSDC');
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(mockStore.has('latch.sacTransfers.v1')).toBe(false);

  fetchMock.mockClear();
  expect(await rememberSacTransfers(ME, [])).toHaveLength(2);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('shows none of the old rows while the network cannot be asked, and tries again', async () => {
  horizonDown = true;
  const fresh = [row('new', '1.0000000')];
  expect(await rememberSacTransfers(ME, fresh)).toEqual(fresh);
  expect(mockStore.has('latch.sacTransfers.v1')).toBe(true);

  horizonDown = false;
  const kept = await rememberSacTransfers(ME, fresh);
  expect(kept.map((tx) => tx.transactionHash).sort()).toEqual(['new', 'realxlm', 'usdc']);
});
