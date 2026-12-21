import {
  Account,
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';

import { sorobanCall } from '@/src/api/soroban-rpc';
import {
  checkSend,
  clearPendingSend,
  getPendingSend,
  type PendingSend,
  readApproval,
  savePendingSend,
  settleSend,
} from '../pending-send';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
jest.mock('@/src/api/soroban-rpc', () => ({
  ...jest.requireActual('@/src/api/soroban-rpc'),
  sorobanCall: jest.fn(),
}));

const contract = (byte: number) => Address.contract(Buffer.alloc(32, byte)).toString();
const ACCOUNT = contract(1);
const TOKEN = contract(2);
const FEE_TOKEN = contract(3);
const EXPIRES_AT = 10_000;

const send: PendingSend = {
  account: ACCOUNT,
  network: 'testnet',
  nonce: '-42',
  expiresAt: EXPIRES_AT,
  networkFee: { token: FEE_TOKEN, symbol: 'XLM', maxAmount: '1', maxAmountRaw: '10000000' },
  token: { sacContractId: TOKEN },
  recipient: { address: contract(4) },
  amount: '1',
};

function authEntry(account: string, nonce: string) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(account).toScAddress(),
        nonce: xdr.Int64.fromString(nonce),
        signatureExpirationLedger: EXPIRES_AT,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(TOKEN).toScAddress(),
          functionName: 'transfer',
          args: [],
        }),
      ),
      subInvocations: [],
    }),
  });
}

function envelope(account: string, nonce: string): string {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '1'), {
    fee: '100',
    networkPassphrase: 'test',
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: TOKEN,
        function: 'transfer',
        args: [],
        auth: [authEntry(account, nonce)],
      }),
    )
    .setTimeout(0)
    .build();
  return tx.toEnvelope().toXDR('base64');
}

/** A transaction the SDK can't decode, as swaps are for SDK 15. */
function undecodable(account: string, nonce: string): string {
  const encoded = btoa(`${atob(envelope(account, nonce))}\0\0\0\x16`);
  expect(() => xdr.TransactionEnvelope.fromXDR(encoded, 'base64')).toThrow();
  return encoded;
}

const rpcCall = sorobanCall as jest.Mock;
interface Network {
  recorded?: boolean;
  latestLedger?: number;
  eventsLedger?: number;
  oldestLedger?: number;
  /** Transactions that moved money out of the account, by hash. */
  transactions?: Record<string, string>;
  fails?: string;
}
function network({
  recorded = false,
  latestLedger = EXPIRES_AT + 1,
  eventsLedger = latestLedger,
  oldestLedger = 1,
  transactions = {},
  fails,
}: Network) {
  rpcCall.mockImplementation(async (_url: string, method: string, params: { hash: string }) => {
    if (method === fails) throw new Error('offline');
    if (method === 'getLedgerEntries') return { entries: recorded ? [{}] : [], latestLedger };
    if (method === 'getHealth') return { oldestLedger };
    if (method === 'getEvents') {
      return {
        events: Object.keys(transactions).map((txHash) => ({ txHash })),
        latestLedger: eventsLedger,
      };
    }
    return { status: 'SUCCESS', envelopeXdr: transactions[params.hash] };
  });
}

const check = () => checkSend('rpc', send);

beforeEach(() => {
  mockStore.clear();
  rpcCall.mockReset();
});

it('reads the code and expiry from the entry that gets signed', () => {
  expect(readApproval(authEntry(ACCOUNT, '-42'), send.networkFee)).toEqual({
    nonce: '-42',
    expiresAt: EXPIRES_AT,
    networkFee: send.networkFee,
  });
});

describe('sent', () => {
  it('is certain as soon as the code is recorded, and finds its transaction', async () => {
    network({
      recorded: true,
      latestLedger: EXPIRES_AT - 50,
      transactions: { other: envelope(ACCOUNT, '7'), mine: envelope(ACCOUNT, '-42') },
    });
    await expect(check()).resolves.toEqual({ outcome: 'sent', hash: 'mine' });
  });

  it('stays certain when the transaction cannot be looked up', async () => {
    network({ recorded: true, fails: 'getEvents' });
    await expect(check()).resolves.toEqual({ outcome: 'sent', hash: undefined });
  });

  it('is found by its transaction once the code record has been cleared', async () => {
    network({ latestLedger: EXPIRES_AT + 5000, transactions: { mine: envelope(ACCOUNT, '-42') } });
    await expect(check()).resolves.toEqual({ outcome: 'sent', hash: 'mine' });
  });
});

describe('transactions the SDK cannot decode', () => {
  it('still finds the one that used the approval', async () => {
    network({ transactions: { swap: undecodable(ACCOUNT, '-42') } });
    await expect(check()).resolves.toEqual({ outcome: 'sent', hash: 'swap' });
  });

  it('does not get stuck on someone’s earlier swap', async () => {
    network({ transactions: { swap: undecodable(ACCOUNT, '7') } });
    await expect(check()).resolves.toEqual({ outcome: 'not-sent' });
  });
});

describe('not sent', () => {
  it('needs the approval expired and no transaction using it', async () => {
    network({ transactions: { other: envelope(ACCOUNT, '7'), theirs: envelope(TOKEN, '-42') } });
    await expect(check()).resolves.toEqual({ outcome: 'not-sent' });
  });

  // Saying "Not sent" in any of these could have someone pay twice.
  it.each<[string, Network]>([
    ['the approval can still be used', { latestLedger: EXPIRES_AT - 1 }],
    ['it is the last ledger it can be used in', { latestLedger: EXPIRES_AT }],
    ['the transaction search is behind', { eventsLedger: EXPIRES_AT }],
  ])('is not claimed while %s', async (_, state) => {
    network(state);
    await expect(check().catch(() => null)).resolves.toBeNull();
  });

  it('is not claimed when a transaction comes back empty', async () => {
    network({ transactions: { other: '' } });
    await expect(check().catch(() => null)).resolves.toBeNull();
  });

  it.each(['getLedgerEntries', 'getHealth', 'getEvents', 'getTransaction'])(
    'is not claimed when %s fails',
    async (fails) => {
      network({ fails, transactions: { other: envelope(ACCOUNT, '7') } });
      await expect(check().catch(() => null)).resolves.toBeNull();
    },
  );

  it('is not claimed for a payment older than the network’s records', async () => {
    network({ latestLedger: EXPIRES_AT + 200_000, oldestLedger: EXPIRES_AT });
    await expect(check()).resolves.toEqual({ outcome: 'too-old' });
  });
});

describe('settleSend', () => {
  it('keeps looking through failures until it is certain', async () => {
    network({ recorded: true });
    rpcCall.mockRejectedValueOnce(new Error('offline'));
    rpcCall.mockResolvedValueOnce({ entries: [], latestLedger: EXPIRES_AT - 10 });
    await expect(settleSend('rpc', send, { intervalMs: 0 })).resolves.toMatchObject({
      outcome: 'sent',
    });
  });

  it('gives no answer when the page is left', async () => {
    await expect(settleSend('rpc', send, { isCancelled: () => true })).resolves.toBeNull();
  });
});

it('remembers one payment per account and network', async () => {
  await savePendingSend(send);
  await savePendingSend({ ...send, network: 'mainnet', nonce: '9' });
  await expect(getPendingSend(ACCOUNT, 'testnet')).resolves.toEqual(send);
  await clearPendingSend(ACCOUNT, 'testnet');
  await expect(getPendingSend(ACCOUNT, 'testnet')).resolves.toBeNull();
  await expect(getPendingSend(ACCOUNT, 'mainnet')).resolves.toMatchObject({ nonce: '9' });
});
