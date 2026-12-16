/**
 * Checks a server-built send or swap against what the user approved, before
 * anything is signed. latch-api wraps the action in FeeForwarder.forward(), so
 * the entry must be exactly:
 *
 *   forward(fee_token, max_fee, expiration_ledger, target, fn, args)
 *     ├ fee_token.approve(wallet, forwarder, max_fee, expiration_ledger)  (only when the allowance is short)
 *     └ the approved transfer or swap
 *
 * The expected tree is rebuilt here and compared byte for byte, so any extra
 * or altered call is refused.
 */
import { Address, Asset, nativeToScVal, xdr } from '@stellar/stellar-sdk';

import { TransactionBuildError, type NetworkFee } from '@/src/api/transaction-build';
import { STELLAR_NETWORK_PASSPHRASE } from '@/src/constants/config';
import { getWellKnownTokens } from '@/src/constants/known-tokens';

/** The server's transaction isn't the one the user approved. Nothing was signed. */
export class BuiltTransactionMismatchError extends Error {
  constructor(reason: string) {
    super(`Prepared transaction does not match what was approved: ${reason}`);
    this.name = 'BuiltTransactionMismatchError';
  }
}

/** Most we sign for when no estimate was on screen: 5 XLM or 5 USDC (both 7 decimals). */
const FEE_CEILING_RAW = 50_000_000n;
/** Room above the quote, so a small move between review and signing isn't a failure. */
const FEE_HEADROOM_PCT = 125n;

type InvocationArgs = { contract: string; fn: string; args: xdr.ScVal[] };

export interface ApprovedAction {
  target: InvocationArgs;
  /** Each way the target's nested calls may look; must match one exactly. */
  nested: InvocationArgs[][];
}

const addressVal = (address: string) => new Address(address).toScVal();

export function approvedTransfer(p: {
  from: string;
  to: string;
  sacContractId: string;
  amountRaw: bigint;
}): ApprovedAction {
  return {
    target: {
      contract: p.sacContractId,
      fn: 'transfer',
      args: [addressVal(p.from), addressVal(p.to), nativeToScVal(p.amountRaw, { type: 'i128' })],
    },
    nested: [[]],
  };
}

export function approvedSwap(p: {
  account: string;
  router?: string;
  swapChainXdr?: string;
  tokenIn: string;
  amountInRaw: string;
  amountOutMinRaw: string;
}): ApprovedAction {
  if (!p.router || !p.swapChainXdr) {
    throw new BuiltTransactionMismatchError('this swap route cannot be checked');
  }
  const chain = xdr.ScVal.fromXDR(p.swapChainXdr, 'base64');
  // Each hop is (pool tokens, pool index, token out).
  const tokenOut = Address.fromScVal(chain.vec()!.at(-1)!.vec()![2]).toString();
  const transferIn: InvocationArgs = {
    contract: p.tokenIn,
    fn: 'transfer',
    args: [
      addressVal(p.account),
      addressVal(p.router),
      nativeToScVal(BigInt(p.amountInRaw), { type: 'i128' }),
    ],
  };
  // Aquarius may first have the output token open a trustline; it moves nothing.
  const trustOut: InvocationArgs = {
    contract: tokenOut,
    fn: 'trust',
    args: [addressVal(p.account)],
  };
  return {
    target: {
      contract: p.router,
      fn: 'swap_chained',
      args: [
        addressVal(p.account),
        chain,
        addressVal(p.tokenIn),
        nativeToScVal(BigInt(p.amountInRaw), { type: 'u128' }),
        nativeToScVal(BigInt(p.amountOutMinRaw), { type: 'u128' }),
      ],
    },
    nested: [[transferIn], [trustOut, transferIn]],
  };
}

function invocation(
  call: InvocationArgs,
  subs: xdr.SorobanAuthorizedInvocation[] = [],
): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(call.contract).toScAddress(),
        functionName: call.fn,
        args: call.args,
      }),
    ),
    subInvocations: subs,
  });
}

// Byte loop, not Buffer.equals: RN's Buffer polyfill is unreliable (see toBase64).
function sameInvocation(
  a: xdr.SorobanAuthorizedInvocation,
  b: xdr.SorobanAuthorizedInvocation,
): boolean {
  const x = new Uint8Array(a.toXDR());
  const y = new Uint8Array(b.toXDR());
  return x.length === y.length && x.every((byte, i) => byte === y[i]);
}

function feeTokenSymbol(token: string): 'XLM' | 'USDC' | null {
  if (token === Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE)) return 'XLM';
  const usdc = getWellKnownTokens().find((t) => t.code === 'USDC' && t.issuer);
  return usdc && token === new Asset('USDC', usdc.issuer!).contractId(STELLAR_NETWORK_PASSPHRASE)
    ? 'USDC'
    : null;
}

function formatUnits(raw: bigint): string {
  const digits = raw.toString().padStart(8, '0');
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, '');
}

/** Rebuilds the fee from its token and raw amount, so a display string can't disagree with them. */
function checkedFee(fee: NetworkFee, scalePct = 100n): NetworkFee {
  const symbol = feeTokenSymbol(fee.token);
  if (!symbol) throw new BuiltTransactionMismatchError('unexpected fee token');
  if (!/^[1-9]\d*$/.test(fee.maxAmountRaw)) {
    throw new BuiltTransactionMismatchError('invalid network fee');
  }
  const raw = (BigInt(fee.maxAmountRaw) * scalePct + 99n) / 100n;
  return { token: fee.token, symbol, maxAmountRaw: raw.toString(), maxAmount: formatUnits(raw) };
}

/** The maximum fee to show for review. Signing is then refused above exactly this. */
export function feeLimitForReview(quoted: NetworkFee): NetworkFee {
  return checkedFee(quoted, FEE_HEADROOM_PCT);
}

/**
 * Throws unless `entry` authorizes exactly `action` plus a fee within
 * `approvedFee` (or the ceiling when none was shown). Returns the checked fee.
 */
export function verifyApprovedAction(p: {
  entry: xdr.SorobanAuthorizationEntry;
  account: string;
  action: ApprovedAction;
  fee: NetworkFee;
  approvedFee?: NetworkFee;
}): NetworkFee {
  const { action } = p;
  const fee = checkedFee(p.fee);
  const feeRaw = BigInt(fee.maxAmountRaw);
  const feeChanged = p.approvedFee
    ? fee.token !== p.approvedFee.token || feeRaw > BigInt(p.approvedFee.maxAmountRaw)
    : feeRaw > FEE_CEILING_RAW;
  if (feeChanged) {
    throw new TransactionBuildError('network fee is above the approved maximum', 'FEE_QUOTE_STALE', 200);
  }

  const root = p.entry.rootInvocation();
  const rootFn = root.function();
  if (rootFn.switch().name !== 'sorobanAuthorizedFunctionTypeContractFn') {
    throw new BuiltTransactionMismatchError('not a contract call');
  }
  // Not known on the phone: the forwarder's address and the fee expiry. Both are
  // harmless to accept, since every other call is pinned and the fee is capped.
  const forwarder = Address.fromScAddress(rootFn.contractFn().contractAddress()).toString();
  const expiration = rootFn.contractFn().args()[2];
  if (expiration?.switch().name !== 'scvU32') {
    throw new BuiltTransactionMismatchError('unexpected fee terms');
  }

  const maxFee = nativeToScVal(feeRaw, { type: 'i128' });
  const forward: InvocationArgs = {
    contract: forwarder,
    fn: 'forward',
    args: [
      addressVal(fee.token),
      maxFee,
      expiration,
      addressVal(action.target.contract),
      xdr.ScVal.scvSymbol(action.target.fn),
      xdr.ScVal.scvVec(action.target.args),
    ],
  };
  const approveFee = invocation({
    contract: fee.token,
    fn: 'approve',
    args: [addressVal(p.account), addressVal(forwarder), maxFee, expiration],
  });

  const matches = action.nested.some((calls) => {
    const target = invocation(action.target, calls.map((c) => invocation(c)));
    return (
      sameInvocation(root, invocation(forward, [approveFee, target])) ||
      sameInvocation(root, invocation(forward, [target]))
    );
  });
  if (!matches) throw new BuiltTransactionMismatchError('the calls differ');
  return fee;
}
