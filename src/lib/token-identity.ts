/**
 * token-identity.ts — reads what a token contract is from the chain itself.
 *
 * Only a Stellar asset's contract is run by the network, so only its name,
 * issuer and transfers can be taken at face value. Any other contract can call
 * itself "USDC" and announce transfers that never happened; those come back
 * with `custom: true` and callers must not treat them as money received.
 */
import { Address, Asset, scValToNative, xdr } from '@stellar/stellar-sdk';

import { STELLAR_NETWORK_PASSPHRASE } from '../constants/config';
import { getWellKnownTokens } from '../constants/known-tokens';
import { sorobanRpc, xdrBase64 } from './soroban-rpc';

export interface TokenIdentity {
  code: string;
  /** Absent for XLM and for custom contracts. */
  issuer?: string;
  custom?: boolean;
}

// The RPC accepts at most 200 keys a call.
export const LEDGER_KEYS_PER_CALL = 200;

// A contract's identity never changes and its id is unique per network, so this
// survives network switches safely.
const known = new Map<string, TokenIdentity>();

/**
 * XLM and the tokens the app ships, worked out without the network, so a
 * failed lookup never loses them. Read per call: the shipped list follows a
 * network switch.
 */
function shippedTokens(): Map<string, TokenIdentity> {
  const shipped = new Map<string, TokenIdentity>([
    [Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE), { code: 'XLM' }],
  ]);
  for (const { code, issuer } of getWellKnownTokens()) {
    if (!issuer) continue;
    try {
      shipped.set(new Asset(code, issuer).contractId(STELLAR_NETWORK_PASSPHRASE), { code, issuer });
    } catch {
      // a malformed entry is simply not shipped
    }
  }
  return shipped;
}

function instanceKey(contractId: string): string {
  return xdrBase64(
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contractId).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent(),
      }),
    ),
  );
}

export function parseTokenInstance(contractId: string, entryXdr: string): TokenIdentity | null {
  try {
    const instance = xdr.LedgerEntryData.fromXDR(entryXdr, 'base64').contractData().val().instance();
    const metadata = (instance.storage() ?? [])
      .map((e) => [scValToNative(e.key()), scValToNative(e.val())] as const)
      .find(([key]) => key === 'METADATA')?.[1];
    if (!metadata) return null;

    const isStellarAsset =
      instance.executable().switch().value ===
      xdr.ContractExecutableType.contractExecutableStellarAsset().value;
    if (!isStellarAsset) return { code: String(metadata.symbol), custom: true };

    if (metadata.name === 'native') return { code: 'XLM' };
    const [code, issuer] = String(metadata.name).split(':');
    const derived = new Asset(code, issuer).contractId(STELLAR_NETWORK_PASSPHRASE);
    return derived === contractId ? { code, issuer } : null;
  } catch {
    return null;
  }
}

/**
 * Identities for these contracts. A contract that isn't a token is left out.
 * Rejects when the network can't be asked, so "unknown" always means unknown.
 */
export async function identifyTokens(contractIds: string[]): Promise<Map<string, TokenIdentity>> {
  const shipped = shippedTokens();
  const missing = [...new Set(contractIds)].filter((id) => !known.has(id) && !shipped.has(id));
  for (let i = 0; i < missing.length; i += LEDGER_KEYS_PER_CALL) {
    const keys = new Map(
      missing.slice(i, i + LEDGER_KEYS_PER_CALL).map((id) => [instanceKey(id), id]),
    );
    const resp = await sorobanRpc('getLedgerEntries', { keys: [...keys.keys()] });
    if (resp?.error) throw new Error(`getLedgerEntries: ${resp.error.message ?? 'RPC error'}`);
    for (const entry of resp?.result?.entries ?? []) {
      const id = keys.get(entry.key);
      const identity = id && parseTokenInstance(id, entry.xdr);
      if (id && identity) known.set(id, identity);
    }
  }
  return knownTokens(contractIds);
}

/**
 * Identities known without asking the network: the tokens we ship and any
 * already read. What to fall back on when the network can't be asked, so XLM
 * and USDC never go missing; anything else waits for the next try.
 */
export function knownTokens(contractIds: string[]): Map<string, TokenIdentity> {
  const shipped = shippedTokens();
  const found = new Map<string, TokenIdentity>();
  for (const id of contractIds) {
    const identity = shipped.get(id) ?? known.get(id);
    if (identity) found.set(id, identity);
  }
  return found;
}
