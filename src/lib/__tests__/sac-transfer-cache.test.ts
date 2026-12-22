import { Asset, Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
import type { StellarPayment } from '../../hooks/use-stellar-transactions';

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
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
}));
jest.mock('@/src/constants/known-tokens', () => ({
  getWellKnownTokens: () => [{ code: 'USDC', issuer: 'GDVOKIK76BW42CGXNFKMAS3566V37FNVICMI6RM26WR7EARNSLQAJJLT', name: 'USD Coin' }],
}));
jest.mock('../received-tokens', () => ({ clearReceivedTokens: jest.fn() }));
jest.mock('../../store/dashboard-prefs', () => ({
  useDashboardPrefsStore: { getState: () => ({ forgetTokenVisibility: jest.fn() }) },
}));

type Cache = typeof import('../sac-transfer-cache');
// A fresh copy is a fresh launch: each check runs once a launch.
const launch = (): Cache => {
  let mod: Cache;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module per launch
    mod = require('../sac-transfer-cache');
  });
  return mod!;
};
const settle = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};

// Lets every check that never answers time out, batch by batch.
const giveUp = async () => {
  for (let i = 0; i < 3; i++) {
    await settle();
    jest.advanceTimersByTime(10_000);
  }
  await settle();
};

const ME = 'CME';
const V1 = 'latch.sacTransfers.v1';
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
const onChain: Record<string, object[] | undefined> = {
  realxlm: [{ asset_type: 'native', from: 'GSENDER', to: ME, amount: '5.0000000' }],
  // A custom contract announced this; no Stellar asset moved.
  spam: [],
  // A record that doesn't list balance changes says nothing either way.
  silent: undefined,
};
let horizon: 'up' | 'down' | 'hang' = 'up';
const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
  if (horizon === 'hang') {
    return new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
    );
  }
  if (horizon === 'down') return { ok: false, status: 503 } as Response;
  const hash = url.split('/transactions/')[1].split('/')[0];
  if (!(hash in onChain)) return { ok: false, status: 404 } as Response;
  const op = onChain[hash] ? { asset_balance_changes: onChain[hash] } : {};
  return { ok: true, status: 200, json: async () => ({ _embedded: { records: [op] } }) } as Response;
});
global.fetch = fetchMock as unknown as typeof fetch;

const legacy = [
  row('realxlm', '5.0000000'),
  row('spam', '1000000.0000000'),
  row('usdc', '2.0000000', 'USDC'),
  row('gone', '3.0000000'),
  row('silent', '4.0000000'),
];
const savedV1 = () => JSON.parse(mockStore.get(V1) ?? '{}')[`TESTNET:${ME}`] as StellarPayment[];
const hashes = (rows: StellarPayment[]) => rows.map((tx) => tx.transactionHash).sort();

afterEach(() => jest.useRealTimers());

beforeEach(() => {
  mockStore.clear();
  horizon = 'up';
  fetchMock.mockClear();
  mockStore.set(V1, JSON.stringify({ [`TESTNET:${ME}`]: legacy }));
});

it('never waits for the old-row check, and shows no old row unchecked', async () => {
  jest.useFakeTimers();
  horizon = 'hang';
  const fresh = [row('new', '1.0000000')];
  const { rememberSacTransfers } = launch();
  expect(await rememberSacTransfers(ME, fresh)).toEqual(fresh);

  // A check that never answers gives up, and deletes nothing.
  await giveUp();
  expect(hashes(savedV1())).toEqual(['gone', 'realxlm', 'silent', 'spam']);
});

it('adds confirmed old rows in the background, and drops only a clear no', async () => {
  const { rememberSacTransfers } = launch();
  const added = jest.fn();
  expect(await rememberSacTransfers(ME, [], added)).toEqual([]);
  await settle();
  expect(added).toHaveBeenCalledTimes(1);

  const kept = await rememberSacTransfers(ME, []);
  expect(hashes(kept)).toEqual(['realxlm', 'usdc']);
  // Our own USDC only needed its issuer; the rest were looked up.
  expect(kept.find((tx) => tx.transactionHash === 'usdc')?.assetIssuer).toBe('GDVOKIK76BW42CGXNFKMAS3566V37FNVICMI6RM26WR7EARNSLQAJJLT');
  // Not found and no balance changes are no answer: kept, unshown.
  expect(hashes(savedV1())).toEqual(['gone', 'silent']);
});

it('keeps the live copy of a payment over its old saved row', async () => {
  const { rememberSacTransfers } = launch();
  const live = { ...row('usdc', '2.0000000', 'USDC'), assetIssuer: 'GDVOKIK76BW42CGXNFKMAS3566V37FNVICMI6RM26WR7EARNSLQAJJLT', id: 'live-copy' };
  await rememberSacTransfers(ME, [live]);
  await settle();
  const kept = await rememberSacTransfers(ME, []);
  expect(kept.filter((tx) => tx.transactionHash === 'usdc')).toEqual([live]);
});

it('deletes nothing while the network cannot be asked, and asks once a launch', async () => {
  horizon = 'down';
  const first = launch();
  await first.rememberSacTransfers(ME, []);
  await settle();
  // Only our own USDC moved: it needs no network.
  expect(hashes(savedV1())).toEqual(['gone', 'realxlm', 'silent', 'spam']);
  const calls = fetchMock.mock.calls.length;
  await first.rememberSacTransfers(ME, []);
  await settle();
  expect(fetchMock.mock.calls.length).toBe(calls);

  horizon = 'up';
  const next = launch();
  await next.rememberSacTransfers(ME, []);
  await settle();
  expect(hashes(await next.rememberSacTransfers(ME, []))).toEqual(['realxlm', 'usdc']);
});

it('writes nothing back after log out', async () => {
  jest.useFakeTimers();
  horizon = 'hang';
  const { rememberSacTransfers, clearSacTransferCache } = launch();
  await rememberSacTransfers(ME, [row('new', '1.0000000')]);
  await settle();
  await clearSacTransferCache();
  await giveUp();
  expect(mockStore.size).toBe(0);
});

it('saves nothing from a fetch that finishes after log out', async () => {
  const { rememberSacTransfers, clearSacTransferCache, sacCacheGeneration } = launch();
  const startedIn = sacCacheGeneration();
  await clearSacTransferCache();
  const fresh = [row('new', '1.0000000')];
  expect(await rememberSacTransfers(ME, fresh, undefined, startedIn)).toEqual(fresh);
  await settle();
  expect(mockStore.size).toBe(0);
});

it('keeps a row with no time from pushing out recent ones', async () => {
  const { rememberSacTransfers } = launch();
  const old = Array.from({ length: 200 }, (_, i) => ({
    ...row(`old${i}`, '1.0000000'),
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  }));
  await rememberSacTransfers(ME, [...old, { ...row('undated', '1.0000000'), createdAt: '' }]);
  const kept = await rememberSacTransfers(ME, [row('recent', '1.0000000')]);
  expect(kept[0].transactionHash).toBe('recent');
  expect(kept.some((tx) => tx.transactionHash === 'undated')).toBe(false);
});

describe('one row per payment', () => {
  const issuer = Keypair.random().publicKey();
  const realId = new Asset('AQUA', issuer).contractId(Networks.TESTNET);
  const fakeId = StrKey.encodeContract(Buffer.alloc(32, 9));
  const pay = (extra: Partial<StellarPayment>) => ({ ...row('tx', '1.0000000', 'AQUA'), ...extra });

  it('keeps a copy apart from the real token it names', () => {
    const { sacPaymentKey } = launch();
    expect(sacPaymentKey(pay({ assetContract: realId }))).not.toBe(
      sacPaymentKey(pay({ assetContract: fakeId })),
    );
  });

  it('matches a Horizon row (issuer) with an event row (contract) for the same token', () => {
    const { sacPaymentKey } = launch();
    expect(sacPaymentKey(pay({ assetIssuer: issuer }))).toBe(
      sacPaymentKey(pay({ assetContract: realId, assetIssuer: issuer })),
    );
    const native = { ...row('tx', '1.0000000'), assetContract: Asset.native().contractId(Networks.TESTNET) };
    expect(sacPaymentKey(native)).toBe(sacPaymentKey(row('tx', '1.0000000')));
  });
});
