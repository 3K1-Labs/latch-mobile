import { Address, Keypair, scValToNative, StrKey, xdr } from '@stellar/stellar-sdk';

import { authDigestFor, signSmartAccountAuthEntry } from '../send-token';

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

jest.mock('@/src/api/soroban-rpc', () => ({
  loadRpcAccount: jest.fn(),
}));

jest.mock('@/src/api/smart-account', () => ({
  parseSimResult: jest.fn(),
  sorobanCall: jest.fn(),
  toBase64: jest.fn(),
  txToBase64: jest.fn(),
}));

jest.mock('@/src/api/transaction-relay', () => ({
  bundlerAddress: jest.fn(),
  submitViaBundler: jest.fn(),
}));

jest.mock('@/src/api/account-admin', () => ({
  fetchDefaultContextRule: jest.fn(),
}));

jest.mock('@/src/lib/passkey-webauthn', () => ({
  encodeWebAuthnSigData: jest.fn(),
  getStoredKeyDataHex: jest.fn(),
  signWithStoredPasskeyAtIndex: jest.fn(),
}));

jest.mock('@/src/constants/config', () => ({
  getNetworkId: jest.fn(() => 'testnet'),
  PASSKEY_RP_ID: 'uselatch.app',
  STELLAR_FACTORY_ADDRESS: 'CFACTORYTEST',
  STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
  STELLAR_RPC_URL: 'https://rpc.test',
}));

function buildAuthEntry(smartAccountAddress: string): xdr.SorobanAuthorizationEntry {
  const rootInvocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(smartAccountAddress).toScAddress(),
        functionName: 'transfer',
        args: [],
      }),
    ),
    subInvocations: [],
  });

  const credentials = xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({
      address: new Address(smartAccountAddress).toScAddress(),
      nonce: xdr.Int64.fromString('12345'),
      signatureExpirationLedger: 0,
      signature: xdr.ScVal.scvVoid(),
    }),
  );

  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation });
}

describe('signSmartAccountAuthEntry', () => {
  it('signs the raw 32-byte authDigest without wrapping with STELLAR_AUTH_PREFIX', () => {
    const smartAccountAddress = StrKey.encodeContract(Buffer.alloc(32, 7));
    const verifierAddress = StrKey.encodeContract(Buffer.alloc(32, 9));
    const keypair = Keypair.random();
    const entry = buildAuthEntry(smartAccountAddress);

    signSmartAccountAuthEntry(entry, keypair, 500, verifierAddress, 0);

    const addrCreds = entry.credentials().address();
    expect(addrCreds.signatureExpirationLedger()).toBe(500);

    const expectedDigest = authDigestFor(entry, 0);
    expect(expectedDigest).toHaveLength(32);

    const sigMap = scValToNative(addrCreds.signature()) as {
      context_rule_ids: number[];
      signers: unknown;
    };
    expect(sigMap.context_rule_ids).toEqual([0]);

    // Extract raw signature bytes from the AuthPayload XDR map.
    const topEntries = addrCreds.signature().map() ?? [];
    const signersEntry = topEntries.find(
      (e) => scValToNative(e.key()) === 'signers',
    );
    expect(signersEntry).toBeDefined();
    const signerPairs = signersEntry!.val().map() ?? [];
    expect(signerPairs).toHaveLength(1);

    const sigBytes = signerPairs[0].val().bytes();
    expect(keypair.verify(expectedDigest, sigBytes)).toBe(true);

    // Must NOT sign the legacy Phantom-wrapped prefix format.
    const legacyWrapped = Buffer.from(
      `Stellar Smart Account Auth:\n${expectedDigest.toString('hex').toLowerCase()}`,
      'utf8',
    );
    expect(keypair.verify(legacyWrapped, sigBytes)).toBe(false);
  });
});
