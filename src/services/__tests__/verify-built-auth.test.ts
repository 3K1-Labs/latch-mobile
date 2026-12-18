// A server-built send or swap is signed only when it authorizes exactly what
// the user approved. Each "refuses" case is something a compromised or buggy
// latch-api could return. Swap trees mirror a recorded testnet simulation.

import { Address, Asset, hash, Keypair, nativeToScVal, StrKey, xdr } from '@stellar/stellar-sdk';
import type { BuiltTransaction, NetworkFee } from '@/src/api/transaction-build';
import { verifyBuiltTransaction } from '@/src/services/send-token';
import { approvedSwap, approvedTransfer, feeLimitForReview } from '@/src/services/verify-built-auth';

jest.mock('@/src/api/soroban-rpc', () => ({ loadRpcAccount: jest.fn() }));
jest.mock('@/src/api/smart-account', () => ({ sorobanCall: jest.fn(), toBase64: jest.fn() }));
jest.mock('@/src/api/transaction-relay', () => ({ accessToken: jest.fn(), submitBuiltTransaction: jest.fn() }));
jest.mock('@/src/api/account-admin', () => ({ fetchDefaultContextRule: jest.fn() }));
jest.mock('@/src/constants/api-host', () => ({ apiBaseUrl: () => 'https://api.test' }));
jest.mock('@/src/lib/passkey-webauthn', () => ({}));
jest.mock('@/src/constants/config', () => ({
  ACTIVE_NETWORK: { network: 'TESTNET' },
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const PASS = 'Test SDF Network ; September 2015';
const XLM = Asset.native().contractId(PASS);
const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5').contractId(PASS);
const contract = () => StrKey.encodeContract(Keypair.random().rawPublicKey());
const [WALLET, FORWARDER, ROUTER, TOKEN_OUT, ATTACKER] = Array.from({ length: 5 }, contract);
const RECIPIENT = Keypair.random().publicKey();

const addr = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' });
const u128 = (n: bigint) => nativeToScVal(n, { type: 'u128' });

type Call = { contract: string; fn: string; args: xdr.ScVal[]; subs?: Call[] };
const tree = (c: Call): xdr.SorobanAuthorizedInvocation =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(c.contract).toScAddress(),
        functionName: c.fn,
        args: c.args,
      }),
    ),
    subInvocations: (c.subs ?? []).map(tree),
  });
const count = (c: Call): number => 1 + (c.subs ?? []).reduce((n, s) => n + count(s), 0);

const transfer = (token: string, to: string, amount: bigint): Call => ({
  contract: token,
  fn: 'transfer',
  args: [addr(WALLET), addr(to), i128(amount)],
});
const approve = (token: string, spender: string, amount: bigint): Call => ({
  contract: token,
  fn: 'approve',
  args: [addr(WALLET), addr(spender), i128(amount), xdr.ScVal.scvU32(5000)],
});

const FEE: NetworkFee = { token: XLM, symbol: 'XLM', maxAmount: '0.014', maxAmountRaw: '140000' };

function forward(target: Call, opts: { feeToken?: string; fee?: bigint; subs?: Call[] } = {}): Call {
  const { feeToken = XLM, fee = 140_000n } = opts;
  return {
    contract: FORWARDER,
    fn: 'forward',
    args: [
      addr(feeToken),
      i128(fee),
      xdr.ScVal.scvU32(5000),
      addr(target.contract),
      xdr.ScVal.scvSymbol(target.fn),
      xdr.ScVal.scvVec(target.args),
    ],
    subs: opts.subs ?? [approve(feeToken, FORWARDER, fee), target],
  };
}

function build(root: Call, over: Partial<BuiltTransaction> = {}, wallet = WALLET): BuiltTransaction {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(wallet).toScAddress(),
        nonce: xdr.Int64.fromString('7'),
        signatureExpirationLedger: 4000,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: tree(root),
  });
  const contextRuleIds = over.contextRuleIds ?? Array.from({ length: count(root) }, (_, i) => (i ? 1 : 0));
  // Independent of the app's own hashing: the SDK's hash over the same preimage.
  const creds = entry.credentials().address();
  const payload = hash(
    xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: hash(Buffer.from(PASS)),
        nonce: creds.nonce(),
        invocation: entry.rootInvocation(),
        signatureExpirationLedger: creds.signatureExpirationLedger(),
      }),
    ).toXDR(),
  );
  const ids = xdr.ScVal.scvVec(contextRuleIds.map((id) => xdr.ScVal.scvU32(id))).toXDR();
  return {
    txXdr: '',
    authEntries: [entry.toXDR('base64')],
    smartAccountAuthEntryIndex: 0,
    contextRuleIds,
    authDigestHex: hash(Buffer.concat([payload, ids])).toString('hex'),
    validUntilLedger: 4000,
    networkFee: FEE,
    ...over,
  };
}

describe('sends', () => {
  const action = approvedTransfer({ from: WALLET, to: RECIPIENT, sacContractId: XLM, amountRaw: 50_000_000n });
  const good = transfer(XLM, RECIPIENT, 50_000_000n);
  const check = (b: BuiltTransaction, approvedFee?: NetworkFee) => () =>
    verifyBuiltTransaction(b, WALLET, action, approvedFee);

  it('accepts the approved transfer, with or without a fee approval', () => {
    const built = build(forward(good));
    expect(check(built)().authDigestHex).toBe(built.authDigestHex);
    expect(check(build(forward(good, { subs: [good] })))).not.toThrow();
  });

  it.each<[string, Call]>([
    ['a different recipient', forward(transfer(XLM, ATTACKER, 50_000_000n))],
    ['a different amount', forward(transfer(XLM, RECIPIENT, 50_000_001n))],
    ['a different token', forward(transfer(USDC, RECIPIENT, 50_000_000n))],
    ['an extra transfer', forward(good, { subs: [approve(XLM, FORWARDER, 140_000n), good, transfer(USDC, ATTACKER, 1n)] })],
    ['a fee approval to someone else', forward(good, { subs: [approve(XLM, ATTACKER, 140_000n), good] })],
    ['a larger fee approval', forward(good, { subs: [approve(XLM, FORWARDER, 999_999_999n), good] })],
    ['a fee above the one quoted', forward(good, { fee: 150_000n })],
    ['nested calls under the transfer', forward({ ...good, subs: [transfer(USDC, ATTACKER, 1n)] })],
    ['an account admin call', { contract: WALLET, fn: 'add_signer', args: [] }],
    ['a bare transfer', good],
  ])('refuses %s', (_name, root) => {
    expect(check(build(root))).toThrow('does not match');
  });

  it('refuses a digest for something else, and a wrong rule-id count', () => {
    expect(check(build(forward(good), { authDigestHex: 'ab'.repeat(32) }))).toThrow('digest differs');
    expect(check(build(forward(good), { contextRuleIds: [0] }))).toThrow('rule ids');
  });

  it("refuses another account's entry and a missing entry", () => {
    expect(check(build(forward(good), {}, ATTACKER))).toThrow('expected smart account');
    expect(check(build(forward(good), { smartAccountAuthEntryIndex: 3 }))).toThrow('no entry');
  });

  it('refuses a fee above the approved or default maximum', () => {
    const at = (raw: bigint) => build(forward(good, { fee: raw }), { networkFee: { ...FEE, maxAmountRaw: raw.toString() } });
    const limit = feeLimitForReview(FEE);
    expect(limit).toMatchObject({ maxAmount: '0.0175', maxAmountRaw: '175000' });
    expect(check(at(175_000n), limit)).not.toThrow();
    expect(check(at(175_001n), limit)).toThrow('above the approved maximum');
    expect(check(at(50_000_001n))).toThrow('above the approved maximum');
  });

  it('refuses a fee token that is not XLM or USDC, whatever it is called', () => {
    const fee = { ...FEE, token: ATTACKER };
    expect(check(build(forward(good, { feeToken: ATTACKER }), { networkFee: fee }))).toThrow('fee token');
    expect(() => feeLimitForReview(fee)).toThrow('fee token');
  });

  it('refuses a switch of fee token after review', () => {
    const b = build(forward(good, { feeToken: USDC }), { networkFee: { ...FEE, token: USDC } });
    expect(check(b)).not.toThrow();
    expect(check(b, feeLimitForReview(FEE))).toThrow('above the approved maximum');
  });
});

describe('swaps', () => {
  const chain = xdr.ScVal.scvVec([
    xdr.ScVal.scvVec([
      xdr.ScVal.scvVec([addr(XLM), addr(TOKEN_OUT)]),
      xdr.ScVal.scvBytes(Buffer.alloc(32, 1)),
      addr(TOKEN_OUT),
    ]),
  ]);
  const params = {
    account: WALLET,
    router: ROUTER,
    swapChainXdr: chain.toXDR('base64'),
    tokenIn: XLM,
    amountInRaw: '10000000',
    amountOutMinRaw: '99',
  };
  const trust: Call = { contract: TOKEN_OUT, fn: 'trust', args: [addr(WALLET)] };
  const swap = (subs: Call[], min = 99n): Call => ({
    contract: ROUTER,
    fn: 'swap_chained',
    args: [addr(WALLET), chain, addr(XLM), u128(10_000_000n), u128(min)],
    subs,
  });
  const payIn = transfer(XLM, ROUTER, 10_000_000n);
  const check = (root: Call) => () => verifyBuiltTransaction(build(root), WALLET, approvedSwap(params));

  it('accepts the approved swap, with or without the output-token trust call', () => {
    expect(check(forward(swap([payIn])))).not.toThrow();
    expect(check(forward(swap([trust, payIn])))).not.toThrow();
  });

  it.each<[string, Call]>([
    ['a lower minimum received', swap([payIn], 1n)],
    ['payment to someone else', swap([transfer(XLM, ATTACKER, 10_000_000n)])],
    ['a larger payment', swap([transfer(XLM, ROUTER, 10_000_001n)])],
    ['an extra transfer', swap([payIn, transfer(USDC, ATTACKER, 1n)])],
  ])('refuses %s', (_name, target) => {
    expect(check(forward(target))).toThrow('does not match');
  });

  it('refuses a route it cannot check', () => {
    expect(() => approvedSwap({ ...params, swapChainXdr: undefined })).toThrow('cannot be checked');
  });
});
