import { Asset, Keypair, Networks, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { findReceivedTokens, readReceivedTokens } from '../received-tokens';
import { sorobanRpc } from '../soroban-rpc';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
}));
jest.mock('../../constants/config', () => ({
  ACTIVE_NETWORK: { network: 'TESTNET' },
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
}));
jest.mock('../soroban-rpc', () => ({
  ...jest.requireActual('../soroban-rpc'),
  sorobanRpc: jest.fn(),
}));

const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const ACCOUNT = contract(1);
const FAKE = contract(9);
const issuer = Keypair.random().publicKey();
const token = new Asset('HELLO', issuer);
const TOKEN_ID = token.contractId(Networks.TESTNET);

/** A token contract as the network stores it. */
function instance(name: string, symbol: string, stellarAsset: boolean): string {
  const scInstance = new xdr.ScContractInstance({
    executable: stellarAsset
      ? xdr.ContractExecutable.contractExecutableStellarAsset()
      : xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32)),
    storage: [
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('METADATA'),
        val: nativeToScVal({ decimal: 7, name, symbol }),
      }),
    ],
  });
  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: new xdr.ExtensionPoint(0),
      contract: xdr.ScAddress.scAddressTypeContract(Buffer.alloc(32) as never),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
      val: xdr.ScVal.scvContractInstance(scInstance),
    }),
  ).toXDR('base64');
}

const contracts: Record<string, string> = {
  [TOKEN_ID]: instance(`HELLO:${issuer}`, 'HELLO', true),
  [FAKE]: instance('USD Coin', 'USDC', false),
};

let events: { contractId: string; ledger: number }[];
let scans: { startLedger: number; endLedger: number }[];
let failScans: number;

beforeEach(() => {
  mockStore.clear();
  events = [];
  scans = [];
  failScans = 0;
  jest.mocked(sorobanRpc).mockImplementation(async (method, params: any) => {
    if (method === 'getHealth') return { result: { latestLedger: 20_000, oldestLedger: 1_000 } };
    if (method === 'getEvents') {
      if (failScans-- > 0) return { error: { message: 'processing limit' } };
      const limit = params.pagination.limit;
      // Like the real RPC: a cursor carries on from where the last page stopped,
      // and can't be sent with a ledger range.
      if (params.pagination.cursor) {
        if (params.startLedger || params.endLedger) {
          return { error: { message: 'ledger ranges and cursor cannot both be set' } };
        }
        const from = Number(params.pagination.cursor);
        const page = events.slice(from, from + limit);
        return { result: { events: page, cursor: String(from + page.length) } };
      }
      scans.push(params);
      const at = events.findIndex((e) => e.ledger >= params.startLedger);
      const page = events
        .filter((e) => e.ledger >= params.startLedger && e.ledger < params.endLedger)
        .slice(0, limit);
      return { result: { events: page, cursor: String(at + page.length) } };
    }
    return {
      result: {
        entries: params.keys.flatMap((key: string) => {
          const id = StrKey.encodeContract(
            xdr.LedgerKey.fromXDR(key, 'base64').contractData().contract().contractId() as never,
          );
          return contracts[id] ? [{ key, xdr: contracts[id] }] : [];
        }),
      },
    };
  });
});

it('finds a token nobody listed, with its real issuer', async () => {
  events = [{ contractId: TOKEN_ID, ledger: 15_000 }];
  const expected = [{ code: 'HELLO', issuer, sacContractId: TOKEN_ID, name: 'HELLO' }];
  expect(await findReceivedTokens(ACCOUNT)).toEqual(expected);
  expect(await readReceivedTokens(ACCOUNT)).toEqual(expected);
});

it('ignores a custom contract that only claims to have paid us', async () => {
  events = [{ contractId: FAKE, ledger: 15_000 }];
  expect(await findReceivedTokens(ACCOUNT)).toEqual([]);
});

it('covers every ledger once, then only looks at new ones', async () => {
  await findReceivedTokens(ACCOUNT);
  for (let i = 1; i < scans.length; i++) expect(scans[i].startLedger).toBe(scans[i - 1].endLedger);
  expect(scans[scans.length - 1].endLedger).toBe(20_001);
  scans = [];
  await findReceivedTokens(ACCOUNT);
  expect(scans).toEqual([]);
});

it('shrinks a scan the network calls too large, without skipping ledgers', async () => {
  failScans = 2;
  events = [{ contractId: TOKEN_ID, ledger: 1_100 }];
  expect(await findReceivedTokens(ACCOUNT)).toHaveLength(1);
  expect(scans[0].endLedger - scans[0].startLedger).toBe(1_500);
});

it('reports a failed scan instead of claiming nothing was received', async () => {
  failScans = 99;
  await expect(findReceivedTokens(ACCOUNT)).rejects.toThrow('processing limit');
  // Nothing saved, so the next scan covers the same ledgers again.
  expect(mockStore.size).toBe(0);
});

it('reads every page of a busy ledger instead of skipping past it', async () => {
  // A thousand spam events in one ledger, then a real token in the same one.
  events = [
    ...Array.from({ length: 1_000 }, () => ({ contractId: FAKE, ledger: 15_000 })),
    { contractId: TOKEN_ID, ledger: 15_000 },
  ];
  expect(await findReceivedTokens(ACCOUNT)).toEqual([
    { code: 'HELLO', issuer, sacContractId: TOKEN_ID, name: 'HELLO' },
  ]);
});
