import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';

import type { StellarPayment } from '@/src/hooks/use-stellar-transactions';
import { fetchChargedFee, foldNetworkFees, formatFeeAmount, parseFeeEvent } from '../network-fee';

const mockCall = jest.fn();
jest.mock('@/src/api/soroban-rpc', () => ({ sorobanCall: (...a: unknown[]) => mockCall(...a) }));

const address = (byte: number) => Address.contract(Buffer.alloc(32, byte)).toString();
const [ME, FEE, ANA, XLM] = [1, 2, 3, 4].map(address);

const pay = (hash: string, to: string, over: Partial<StellarPayment> = {}): StellarPayment => ({
  id: `${hash}-${to}`,
  transactionHash: hash,
  type: 'invoke_host_function',
  txType: 'unknown',
  from: ME,
  to,
  amount: '0.0034996',
  assetType: 'native',
  createdAt: '2026-12-20T03:01:46Z',
  ...over,
});
const fold = (rows: StellarPayment[]) => foldNetworkFees(rows, ME, new Set([FEE]));

const topics = (name: string, payer = ME) => [
  xdr.ScVal.scvSymbol(name),
  new Address(payer).toScVal(),
  new Address(FEE).toScVal(),
];
const data = (amount: bigint) =>
  xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('amount'),
      val: nativeToScVal(amount, { type: 'i128' }),
    }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('token'), val: new Address(XLM).toScVal() }),
  ]);
const b64 = (v: xdr.ScVal) => v.toXDR('base64');

describe('foldNetworkFees', () => {
  it('moves the fee onto the payment it belongs to', () => {
    const rows = fold([pay('t1', FEE), pay('t1', ANA, { amount: '5' })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      to: ANA,
      amount: '5',
      networkFee: { amount: '0.0034996', code: 'XLM' },
    });
  });

  it('keeps a fee that has no payment beside it, marked as a fee', () => {
    expect(fold([pay('t1', FEE)])).toEqual([expect.objectContaining({ isNetworkFee: true })]);
  });

  it('never hides a large payment, whatever the contract claims', () => {
    expect(fold([pay('t1', FEE, { amount: '5.0000001' }), pay('t1', ANA)])).toHaveLength(2);
  });

  it('never hides other tokens, incoming money or other contracts', () => {
    const rows = [
      pay('t1', FEE, { assetCode: 'AQUA' }),
      pay('t2', ME, { from: FEE }),
      pay('t3', ANA),
      pay('t3', address(9)),
    ];
    expect(fold(rows)).toHaveLength(4);
    expect(fold(rows).some((r) => r.isNetworkFee || r.networkFee)).toBe(false);
  });
});

describe('parseFeeEvent', () => {
  it('reads who paid, in what, and how much', () => {
    expect(parseFeeEvent(topics('fee_collected').map(b64), b64(data(34996n)))).toEqual({
      payer: ME,
      token: XLM,
      amountRaw: 34996n,
    });
  });

  it('ignores everything else', () => {
    expect(parseFeeEvent(topics('transfer').map(b64), b64(data(1n)))).toBeNull();
    expect(parseFeeEvent(['junk', 'junk'], 'junk')).toBeNull();
    expect(parseFeeEvent([], '')).toBeNull();
  });
});

describe('fetchChargedFee', () => {
  const approved = { token: XLM, symbol: 'XLM', maxAmount: '0.3463245', maxAmountRaw: '3463245' };
  const event = (payer: string, amount: bigint) =>
    new xdr.ContractEvent({
      ext: new xdr.ExtensionPoint(0),
      contractId: Buffer.alloc(32, 2) as unknown as xdr.Hash,
      type: xdr.ContractEventType.contract(),
      body: new xdr.ContractEventBody(
        0,
        new xdr.ContractEventV0({ topics: topics('fee_collected', payer), data: data(amount) }),
      ),
    }).toXDR('base64');
  const tx = (...events: string[]) => ({
    status: 'SUCCESS',
    events: { contractEventsXdr: [events] },
  });
  const run = () => fetchChargedFee('rpc', 'hash', ME, approved, { attempts: 2, intervalMs: 0 });

  beforeEach(() => mockCall.mockReset());

  it('returns what was charged', async () => {
    mockCall.mockResolvedValue(tx(event(ME, 34996n)));
    await expect(run()).resolves.toBe('0.0034996');
  });

  it('looks again when the transaction is not readable yet', async () => {
    mockCall
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(tx(event(ME, 34996n)));
    await expect(run()).resolves.toBe('0.0034996');
  });

  it('gives up rather than show a fee that was not approved or not ours', async () => {
    mockCall.mockResolvedValue(tx(event(ANA, 1n), event(ME, 3463246n)));
    await expect(run()).resolves.toBeNull();
    mockCall.mockResolvedValue({ status: 'NOT_FOUND' });
    await expect(run()).resolves.toBeNull();
  });
});

it('formats raw units without trailing zeros', () => {
  expect([34996n, 10_000_000n, 1n].map(formatFeeAmount)).toEqual(['0.0034996', '1', '0.0000001']);
});
