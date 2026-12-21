import { font } from '@/src/theme/fonts';
import { RoundBackButton, SetupButton } from '@/src/components/onboarding/SetupChrome';
import AddressBookSheet from '@/src/components/profile/AddressBookSheet';
import AmountEntryStep from '@/src/components/send-token/AmountEntryStep';
import RecipientStep from '@/src/components/send-token/RecipientStep';
import SendSummarySheet from '@/src/components/send-token/SendSummarySheet';
import TokenSelectionStep from '@/src/components/send-token/TokenSelectionStep';
import {
  Recipient,
  SendStatus,
  SendToken as SendTokenType,
} from '@/src/components/send-token/types';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import TxAuthModal from '@/src/components/shared/TxAuthModal';
import { getNetworkId, getTransactionExplorerUrl, STELLAR_RPC_URL } from '@/src/constants/config';
import { useAddressBookStore } from '@/src/store/address-book';
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { usePortfolio } from '@/src/hooks/use-portfolio';
import { Theme } from '@/src/theme/theme';
import { useTheme } from '@shopify/restyle';
import { priceOf } from '@/src/lib/token-trust';
import { usePrices } from '@/src/hooks/use-prices';
import { useDisplayFiat } from '@/src/hooks/use-display-fiat';
import { useTrackedTokens } from '@/src/hooks/use-tracked-tokens';
import { findDeployedNetwork } from '@/src/lib/account-network';
import { signingRaisesBiometricPrompt } from '@/src/lib/cosign-packet-flow';
import { createTransfer } from '@/src/lib/cosign-transport';
import { diagnoseAuthFailure, isAuthFailure } from '@/src/lib/tx-diagnostics';
import type { NetworkFee } from '@/src/api/transaction-build';
import { fetchChargedFee } from '@/src/lib/network-fee';
import { rememberRecipient } from '@/src/lib/recent-recipients';
import { isPasskeyCancelled } from '@/src/lib/passkey-failure';
import {
  clearPendingSend,
  getPendingSend,
  type Approval,
  type PendingSend,
  savePendingSend,
  settleSend,
} from '@/src/lib/pending-send';
import { describeFeeError, notSentMessage, SendUnconfirmedError } from '@/src/lib/send-outcome';
import { friendlyTxError, isWrongNetworkError, retryOnStaleFeeQuote } from '@/src/lib/tx-errors';
import {
  estimateSendFee,
  sendTokenFromPasskeyAccount,
  sendTokenFromSmartAccount,
} from '@/src/services/send-token';
import { getPasskeyStorageKeys, useWalletStore } from '@/src/store/wallet';
import { shortenAddress } from '@/src/utils';
import {
  fromRawAmount,
  groupAmount,
  maxSendable,
  toRawAmount,
  usdToTokenAmount,
} from '@/src/utils/send-amount';
import * as Sentry from '@sentry/react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Image as SvgImage } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const ICONS = {
  qr: require('@/src/assets/images/send/qr-scan.svg'),
  failed: require('@/src/assets/images/result/tx-failed.svg'),
};

/** Small enough to always leave room for the fee when all we want is the fee. */
const SMALLEST_AMOUNT = '0.0000001';

/** 'at-signing': shared wallets, where the fee is only known once everyone has signed. */
type FeeState = NetworkFee | 'loading' | 'at-signing' | { error: string; changeAmount: boolean };

const SendToken = () => {
  const theme = useTheme<Theme>();
  const statusBarStyle = useStatusBarStyle();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { address: scannedAddress } = useLocalSearchParams<{ address?: string }>();
  const { smartAccountAddress, accounts, activeAccountIndex, mnemonic } = useWalletStore();
  const activeAccount = accounts[activeAccountIndex];
  const { tokens: trackedTokens } = useTrackedTokens();
  const { data: prices } = usePrices();
  const { formatToken } = useDisplayFiat();
  const findAddressBookEntry = useAddressBookStore((s) => s.findByAddress);
  const rehydrateAddressBook = useAddressBookStore((s) => s.rehydrate);

  useEffect(() => {
    rehydrateAddressBook();
  }, [rehydrateAddressBook]);

  const { data: portfolio, refetch: refetchPortfolio } = usePortfolio(
    smartAccountAddress,
    activeAccount?.gAddress,
    trackedTokens,
  );

  // usePortfolio can serve a persisted snapshot for instant paint (see
  // dashboard-snapshot.ts). That is fine for glancing at a balance; it is not
  // authority to spend. Force a live read when this screen opens so Max and the
  // insufficient-funds check are based on the chain, not on last launch.
  useEffect(() => {
    void refetchPortfolio();
  }, [refetchPortfolio]);

  const refreshBalances = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['portfolio'] });
    queryClient.invalidateQueries({ queryKey: ['stellar-transactions'] });
  }, [queryClient]);

  const [selectedToken, setSelectedToken] = useState<SendTokenType | null>(null);
  const [selectedWallet, setSelectedWallet] = useState<Recipient | null>(null);
  const [amount, setAmount] = useState('0');
  const [status, setStatus] = useState<SendStatus>('initial');
  // Within 'sending': false while the passkey prompt is still waiting.
  const [isApproved, setIsApproved] = useState(false);

  // Leaving mid-send would hide whether the money went out.
  useEffect(() => {
    if (status !== 'sending') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [status]);
  const [txHash, setTxHash] = useState<string | undefined>(undefined);
  const [networkFee, setNetworkFee] = useState<NetworkFee | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);

  const [saveAddressVisible, setSaveAddressVisible] = useState(false);
  const [reviewVisible, setReviewVisible] = useState(false);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPromptMessage, setAuthPromptMessage] = useState('');
  const authResolveRef = useRef<((confirmed: boolean) => void) | null>(null);
  // What to offer after a failed send, when trying again can't help.
  const [errorAction, setErrorAction] = useState<'retry' | 'signers'>('retry');
  // The payment being checked while there's no clear answer about it.
  const [unsettled, setUnsettled] = useState<PendingSend<SendTokenType> | null>(null);

  const tokens = portfolio ?? [];

  // When signing raises its own OS prompt, TxAuthModal must not raise a second
  // one — see signingRaisesBiometricPrompt.
  const [signingPromptsForBiometrics, setSigningPromptsForBiometrics] = useState(false);
  useEffect(() => {
    signingRaisesBiometricPrompt(
      activeAccount?.isMultisig ? activeAccount.smartAccountAddress : undefined,
    )
      .then(setSigningPromptsForBiometrics)
      .catch(() => setSigningPromptsForBiometrics(false));
  }, [activeAccountIndex, activeAccount?.isMultisig, activeAccount?.smartAccountAddress]);

  // Where signing raises the phone's own Face ID or fingerprint prompt, that is
  // the check, and the Confirm transaction sheet would only add a second tap.
  // Everyone else (PIN-only passkeys, recovery-phrase accounts) still gets the
  // sheet, because for them it is the only check.
  const requestAuth = (message: string): Promise<boolean> =>
    signingPromptsForBiometrics
      ? Promise.resolve(true)
      : new Promise((resolve) => {
          authResolveRef.current = resolve;
          setAuthPromptMessage(message);
          setShowAuthModal(true);
        });

  const handleAuthResult = (confirmed: boolean) => {
    setShowAuthModal(false);
    authResolveRef.current?.(confirmed);
    authResolveRef.current = null;
  };

  const handleBack = () => {
    if (status !== 'initial') {
      router.back();
      return;
    }
    if (reviewVisible) {
      setReviewVisible(false);
    } else if (selectedWallet) {
      setSelectedWallet(null);
      changeAmount('0');
    } else if (selectedToken) {
      setSelectedToken(null);
    } else {
      router.back();
    }
  };

  const [feeEstimate, setFeeEstimate] = useState<FeeState>('loading');
  const [feeAttempt, setFeeAttempt] = useState(0);

  const quoteFee = useCallback(
    async (quotedAmount: string): Promise<NetworkFee> => {
      if (!selectedToken || !selectedWallet || !smartAccountAddress) {
        throw new Error('Nothing to quote');
      }
      const signer = activeAccount?.gAddress
        ? {
            keypair: (await import('@/src/lib/seed-wallet')).deriveWalletAtIndex(
              mnemonic!,
              activeAccount.index,
            ).keypair,
          }
        : { listIndex: activeAccountIndex };
      return estimateSendFee({
        smartAccountAddress,
        signer,
        sacContractId: selectedToken.sacContractId,
        destinationAddress: selectedWallet.address,
        amount: quotedAmount,
      });
    },
    [selectedToken, selectedWallet, smartAccountAddress, activeAccount, activeAccountIndex, mnemonic],
  );

  useEffect(() => {
    if (!reviewVisible || !selectedToken || !selectedWallet || !smartAccountAddress) return;
    // Shared wallets go through cosign, not build-send.
    if (activeAccount?.isMultisig) {
      setFeeEstimate('at-signing');
      return;
    }
    let cancelled = false;
    setFeeEstimate('loading');
    quoteFee(amount)
      .then((fee) => !cancelled && setFeeEstimate(fee))
      .catch((err) => {
        if (cancelled) return;
        const leavesNothing = toRawAmount(amount) === toRawAmount(selectedToken.amount);
        setFeeEstimate(describeFeeError(err, selectedToken.code, leavesNothing));
      });
    return () => {
      cancelled = true;
    };
  }, [
    reviewVisible,
    selectedToken,
    selectedWallet,
    smartAccountAddress,
    amount,
    activeAccount?.isMultisig,
    quoteFee,
    feeAttempt,
  ]);

  // Once it's sent, show what it cost rather than the most it could have cost.
  // If that can't be read it falls back to the limit, still labelled (max).
  const [chargedFee, setChargedFee] = useState<{ hash: string; amount: string | null }>();
  useEffect(() => {
    if (status !== 'success' || !txHash || !networkFee || !smartAccountAddress) return;
    let cancelled = false;
    fetchChargedFee(STELLAR_RPC_URL, txHash, smartAccountAddress, networkFee).then(
      (amount) => !cancelled && setChargedFee({ hash: txHash, amount }),
    );
    return () => {
      cancelled = true;
    };
  }, [status, txHash, networkFee, smartAccountAddress]);
  const charged = chargedFee?.hash === txHash ? chargedFee : undefined;

  const isSubmitted = status === 'success' || status === 'checking';
  const shownFee = isSubmitted && networkFee ? networkFee : feeEstimate;
  const feeError =
    !isSubmitted && typeof feeEstimate === 'object' && 'error' in feeEstimate
      ? feeEstimate
      : undefined;
  const feeLabel =
    status === 'success' && networkFee && charged?.amount !== null
      ? charged
        ? `${charged.amount} ${networkFee.symbol}`
        : 'Checking…'
      : shownFee === 'loading'
      ? 'Estimating…'
      : shownFee === 'at-signing'
        ? 'Calculated when signing'
        : 'error' in shownFee
          ? 'Unavailable'
          : `${shownFee.maxAmount} ${shownFee.symbol} (max)`;

  // Any change to the amount outdates a Max that is still being worked out.
  const maxRequest = useRef(0);
  const [isFindingMax, setIsFindingMax] = useState(false);
  const changeAmount = (next: string) => {
    maxRequest.current++;
    setIsFindingMax(false);
    setAmount(next);
  };

  // The design's token pill on the amount screen: pick another token without
  // losing the recipient.
  const handleChangeToken = () => {
    setSelectedToken(null);
    changeAmount('0');
  };

  // The wallet pays its own network fee, so Max has to leave room for it when
  // the fee comes out of the token being sent. If the fee can't be fetched, the
  // whole balance goes in and the review explains what's wrong.
  const handleMaxPress = async () => {
    if (!selectedToken) return;
    const everything = fromRawAmount(toRawAmount(selectedToken.amount));
    if (activeAccount?.isMultisig || everything === '0') {
      changeAmount(everything);
      return;
    }
    const request = ++maxRequest.current;
    setIsFindingMax(true);
    // One retry: the quote can fail for a moment, and giving up fills in an amount
    // that can't be sent.
    const quote = () => quoteFee(SMALLEST_AMOUNT);
    const fee = await quote().catch(quote).catch(() => null);
    if (request !== maxRequest.current) return;
    const reserved = fee?.token === selectedToken.sacContractId ? fee.maxAmountRaw : '0';
    changeAmount(maxSendable(selectedToken.amount, reserved) ?? everything);
  };

  const price = priceOf(prices, selectedToken)?.price;

  const handlePresetUSD = (usdAmount: number) => {
    const usdPrice = parseFloat(price ?? '0');
    if (usdPrice > 0) changeAmount(usdToTokenAmount(usdAmount, usdPrice));
  };

  const isAmountValid = () => {
    if (!selectedToken) return false;
    const entered = toRawAmount(amount);
    return entered > 0n && entered <= toRawAmount(selectedToken.amount);
  };

  const recipientName = selectedWallet
    ? (selectedWallet.label ?? shortenAddress(selectedWallet.address))
    : '';

  const headerTitle = () => {
    if (status === 'error') return '';
    if (!selectedToken) return 'Select token';
    if (!selectedWallet) return 'Recipient';
    return `Send to ${recipientName}`;
  };

  const handleSend = async () => {
    if (!selectedToken || !selectedWallet || !isAmountValid()) return;
    if (feeEstimate === 'loading' || feeError) return;
    setErrorAction('retry');

    const confirmed = await requestAuth(
      `Send ${groupAmount(amount)} ${selectedToken.code} to ${recipientName}`,
    );
    if (!confirmed) return;

    if (!smartAccountAddress) {
      setErrorMessage('No smart account found. Please complete wallet setup.');
      setStatus('error');
      return;
    }

    const activeAccount = accounts[activeAccountIndex];

    // A smart account is a contract on one specific network; on the other its
    // C-address resolves to nothing and the transfer dies deep in
    // re-simulation with an opaque Error(Auth, InvalidAction). Stop here —
    // before anything is signed or submitted — with a message that names the
    // fix. Only blocks on a known mismatch; a missing `network` (older
    // accounts) falls through and is recovered in the catch below.
    if (activeAccount?.network && activeAccount.network !== getNetworkId()) {
      const label = (n: string) => (n === 'testnet' ? 'Testnet' : 'Mainnet');
      setErrorMessage(
        `This account is on ${label(activeAccount.network)}, but the app is on ${label(getNetworkId())}. ` +
          'Switch networks under Profile → Network to use it.',
      );
      setStatus('error');
      return;
    }

    // Shared (multisig) wallets can't be signed from one device — their
    // signers are delegated member accounts with a threshold. Instead of
    // signing inline, open a cosign request that members approve, then any
    // member broadcasts (see src/lib/multisig-send.ts + /pending-approval).
    if (activeAccount?.isMultisig) {
      setIsApproved(false);
      setStatus('sending');
      try {
        if (__DEV__) {
          console.log('[multisig-send] Send tapped on multisig', {
            multisig: smartAccountAddress,
            token: selectedToken.code,
            sac: selectedToken.sacContractId,
            to: selectedWallet.address,
            amount,
            threshold: activeAccount.multisigThreshold,
            signers: activeAccount.multisigSigners,
          });
        }
        // Backend-free P2P path: build an assembled transfer, sign our own
        // member entry, and open the review screen to collect the rest +
        // submit (docs/multisig-p2p-cosign.md).
        const packet = await createTransfer({
          multisigAccount: activeAccount,
          sacContractId: selectedToken.sacContractId,
          destinationAddress: selectedWallet.address,
          amount,
        });
        router.replace({ pathname: '/cosign-review', params: { id: packet.id } });
      } catch (err) {
        if (__DEV__) {
          console.log(
            '[multisig-send] send threw:',
            err instanceof Error ? (err.stack ?? err.message) : err,
          );
        }
        if (isPasskeyCancelled(err)) {
          setStatus('initial');
          return;
        }
        setErrorMessage(notSentMessage(err));
        setStatus('error');
      }
      return;
    }

    const isPasskeyAccount = !activeAccount?.gAddress;
    const approvedFee =
      typeof feeEstimate === 'object' && !('error' in feeEstimate) ? feeEstimate : undefined;

    let submitted: PendingSend<SendTokenType> | null = null;
    // Saved before it's submitted, so closing the app can't lose track of it.
    const onApproved = async (approval: Approval) => {
      submitted = {
        ...approval,
        account: smartAccountAddress,
        network: getNetworkId(),
        token: selectedToken,
        recipient: selectedWallet,
        amount,
      };
      setIsApproved(true);
      await savePendingSend(submitted).catch(() => {});
    };
    const forgetSubmitted = () => {
      if (submitted) void clearPendingSend(submitted.account, submitted.network).catch(() => {});
    };

    const attemptSend = async () => {
      setIsApproved(!isPasskeyAccount);
      if (isPasskeyAccount) {
        return sendTokenFromPasskeyAccount({
          smartAccountAddress,
          listIndex: activeAccountIndex,
          sacContractId: selectedToken.sacContractId,
          destinationAddress: selectedWallet.address,
          amount,
          approvedFee,
          onApproved,
        });
      }
      const { deriveWalletAtIndex } = await import('@/src/lib/seed-wallet');
      const wallet = deriveWalletAtIndex(mnemonic!, activeAccount!.index);
      return sendTokenFromSmartAccount({
        smartAccountAddress,
        keypair: wallet.keypair,
        sacContractId: selectedToken.sacContractId,
        destinationAddress: selectedWallet.address,
        amount,
        approvedFee,
        onApproved,
      });
    };

    setIsApproved(!isPasskeyAccount);
    setStatus('sending');
    try {
      const result = await retryOnStaleFeeQuote(attemptSend);
      setTxHash(result.hash);
      setNetworkFee(result.networkFee);
      if (result.confirmed) {
        forgetSubmitted();
        setStatus('success');
      } else {
        setUnsettled(submitted);
        setStatus('checking');
      }
      refreshBalances();
      void rememberRecipient(smartAccountAddress, selectedWallet.address).catch(() => {});
    } catch (err) {
      // It may have gone through, so find out before saying anything or offering
      // Try again: that could pay twice.
      if (err instanceof SendUnconfirmedError) {
        setNetworkFee(approvedFee);
        setUnsettled(submitted);
        setStatus('checking');
        return;
      }
      forgetSubmitted();
      // Backing out of the passkey sheet isn't a failure: return to the review.
      if (isPasskeyCancelled(err)) {
        setStatus('initial');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Transaction failed';

      // The transfer trapped reading the account contract's own storage — the
      // account isn't deployed on the network the app is pointed at. Distinct
      // from a signer problem: check the chain for where it actually lives,
      // stamp that onto the account record so the pre-send guard catches it
      // next time, and say which way to switch.
      if (isWrongNetworkError(err)) {
        const here = getNetworkId();
        const label = (n: string) => (n === 'testnet' ? 'Testnet' : 'Mainnet');
        const deployedOn = await findDeployedNetwork(smartAccountAddress).catch(() => null);
        if (deployedOn) {
          void useWalletStore
            .getState()
            .setAccountNetwork(smartAccountAddress, deployedOn)
            .catch(() => {});
        }
        Sentry.captureMessage('send-token: account on wrong network', {
          level: 'warning',
          tags: {
            scope: 'send-token-wrong-network',
            appNetwork: here,
            accountNetwork: deployedOn ?? 'unknown',
            accountKind: isPasskeyAccount ? 'passkey' : 'mnemonic',
          },
          extra: {
            smartAccountAddress,
            activeAccountIndex,
            storedNetwork: activeAccount?.network ?? null,
          },
        });
        setErrorMessage(
          deployedOn
            ? `This account is on ${label(deployedOn)}, but the app is on ${label(here)}. ` +
                'Switch networks under Profile → Network to use it.'
            : `This account isn't deployed on ${label(here)}. If you created it on the other ` +
                'network, switch under Profile → Network.',
        );
        setStatus('error');
        return;
      }

      // On-chain auth rejection (Error(Auth, InvalidAction) / #3016) means the
      // device's signer isn't registered on the account. Read the account's
      // real signers to tell WHICH case it is, then guide the user.
      if (isAuthFailure(err) && !msg.startsWith('PASSKEY_KEY_MISMATCH')) {
        const presentedKeyDataHex = isPasskeyAccount
          ? await SecureStore.getItemAsync(getPasskeyStorageKeys(activeAccountIndex).keyDataHex)
          : (activeAccount?.publicKeyHex ?? null);
        const diag = await diagnoseAuthFailure(smartAccountAddress, presentedKeyDataHex);

        // The on-chain __check_auth rejected a locally-valid signature. This is
        // the failure that only reproduces on a shipped build, so capture the
        // full picture: which verdict diagnoseAuthFailure reached, whether the
        // device's key is even on the rule, the registered signer shapes and
        // their verifiers, and — for a passkey account — whether it's a synced
        // platform credential or a device-local key. No key material: signer
        // kinds, verifier contract addresses and booleans only.
        const passkeyKind = isPasskeyAccount
          ? ((await SecureStore.getItemAsync(getPasskeyStorageKeys(activeAccountIndex).kind)) ??
            'unset')
          : 'n/a';
        Sentry.captureException(err instanceof Error ? err : new Error(msg), {
          tags: {
            scope: 'send-token-auth-rejected',
            network: getNetworkId(),
            accountKind: isPasskeyAccount ? 'passkey' : 'mnemonic',
            passkeyKind,
            diagKind: diag.kind,
            presentedKeyRegistered: String(diag.presentedKeyRegistered),
          },
          extra: {
            smartAccountAddress,
            activeAccountIndex,
            sacContractId: selectedToken.sacContractId,
            ruleId: diag.ruleId ?? null,
            ruleReadError: diag.ruleReadError ?? null,
            registeredSigners: diag.registered.map((s) => ({
              kind: s.kind,
              verifierAddress: s.verifierAddress ?? null,
              foreignVerifier: Boolean(s.foreignVerifier),
              hasKeyData: Boolean(s.keyDataHex),
              delegatedAddress: s.address ?? null,
            })),
            rawError: msg,
          },
        });

        if (diag.kind === 'key-drift') {
          // The account expects a key this device no longer has.
          setErrorAction('signers');
          setErrorMessage(
            'This phone isn’t approved to send from this account anymore. Check the account’s signers to see which devices are.',
          );
          setStatus('error');
          return;
        }
        if (diag.kind === 'multisig') {
          // On-chain truth: this account's rule holds delegated member signers,
          // so it's a shared wallet that was created before the isMultisig flag
          // (the passkey-credential heuristic mis-cleared it). Tag it from the
          // chain data and turn this Send into an approval request — which is
          // the pending/awaiting-signatures flow the user expects.
          const delegated = diag.registered
            .filter((s) => s.kind === 'delegated' && s.address)
            .map((s) => s.address as string);
          const threshold = delegated.length || 2;
          try {
            await useWalletStore
              .getState()
              .markAccountMultisig(activeAccountIndex, threshold, delegated);
            // Re-read the now-tagged account and open the backend-free flow.
            const tagged = useWalletStore.getState().accounts[activeAccountIndex];
            const packet = await createTransfer({
              multisigAccount: tagged,
              sacContractId: selectedToken.sacContractId,
              destinationAddress: selectedWallet.address,
              amount,
            });
            router.replace({ pathname: '/cosign-review', params: { id: packet.id } });
          } catch (e2) {
            setErrorMessage(friendlyTxError(e2));
            setStatus('error');
          }
          return;
        }
      }

      if (msg.startsWith('PASSKEY_KEY_MISMATCH')) setErrorAction('signers');
      setErrorMessage(notSentMessage(err));
      setStatus('error');
    }
  };

  // A payment from earlier that never got an answer: finish checking it before
  // anything else can be sent from this account.
  useEffect(() => {
    if (!smartAccountAddress) return;
    let cancelled = false;
    getPendingSend<SendTokenType>(smartAccountAddress, getNetworkId()).then((earlier) => {
      if (cancelled || !earlier) return;
      setSelectedToken(earlier.token);
      setSelectedWallet(earlier.recipient);
      setAmount(earlier.amount);
      setNetworkFee(earlier.networkFee);
      setUnsettled(earlier);
      setStatus('checking');
    });
    return () => {
      cancelled = true;
    };
  }, [smartAccountAddress]);

  // Ends in Sent or Not sent, never a guess. See pending-send.ts.
  useEffect(() => {
    if (status !== 'checking' || !unsettled) return;
    let cancelled = false;
    settleSend(STELLAR_RPC_URL, unsettled, { isCancelled: () => cancelled }).then((result) => {
      if (cancelled || !result) return;
      void clearPendingSend(unsettled.account, unsettled.network).catch(() => {});
      refreshBalances();
      if (result.outcome === 'sent') {
        if (result.hash) setTxHash(result.hash);
        void rememberRecipient(unsettled.account, unsettled.recipient.address).catch(() => {});
        setStatus('success');
      } else if (result.outcome === 'not-sent') {
        setErrorAction('retry');
        setErrorMessage('Nothing left your account. It’s safe to try again.');
        setStatus('error');
      } else {
        setSelectedToken(null);
        setSelectedWallet(null);
        setAmount('0');
        setStatus('initial');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [status, unsettled, refreshBalances]);

  const networkLabel = getNetworkId() === 'testnet' ? 'Stellar Testnet' : 'Stellar Mainnet';
  const alreadySaved = !!selectedWallet && !!findAddressBookEntry(selectedWallet.address);

  const isGoingOut = status === 'checking' || (status === 'sending' && isApproved);
  const sendProgress =
    status === 'success'
      ? 'done'
      : isGoingOut
        ? 'sending'
        : status === 'sending'
          ? 'approving'
          : 'idle';
  // A shared wallet only opens a request here; nothing is sent until the others approve.
  const sendingLabel = activeAccount?.isMultisig
    ? 'Creating request…'
    : isApproved
      ? 'Sending…'
      : 'Waiting for approval…';

  const renderHeaderAction = () => {
    // Only choosing a recipient has an action here.
    if (status !== 'initial' || !selectedToken || selectedWallet) return <Box width={40} />;
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Scan QR code"
        activeOpacity={0.7}
        onPress={() => router.push({ pathname: '/qrcode-scan', params: { from: 'send' } })}
        style={[styles.headerButton, { backgroundColor: theme.colors.inputOutline }]}
      >
        <SvgImage
          source={ICONS.qr}
          contentFit="contain"
          tintColor={theme.colors.iconPrimary}
          style={styles.headerIcon}
        />
      </TouchableOpacity>
    );
  };

  const renderContent = () => {
    if (status === 'error') {
      return (
        <Box flex={1} paddingHorizontal="l" justifyContent="space-between" pb="xl">
          <Box flex={1} justifyContent="center" alignItems="center" px="m">
            <SvgImage
              source={ICONS.failed}
              contentFit="contain"
              style={styles.resultIllustration}
            />
            <Text
              fontSize={24}
              lineHeight={32}
              {...font('medium')}
              color="textPrimary"
              textAlign="center"
              mt="l"
              mb="s"
            >
              Not sent
            </Text>
            <Text fontSize={14} lineHeight={22} color="textSubheading" textAlign="center">
              {errorMessage}
            </Text>
          </Box>
          {errorAction === 'signers' ? (
            <SetupButton label="View signers" onPress={() => router.replace('/account-signers')} />
          ) : (
            <SetupButton
              label="Try again"
              onPress={() => {
                setReviewVisible(false);
                // The balance may have moved since this token was picked.
                setSelectedToken(
                  (picked) =>
                    tokens.find((t) => t.sacContractId === picked?.sacContractId) ?? picked,
                );
                setStatus('initial');
              }}
            />
          )}
        </Box>
      );
    }

    if (!selectedToken) {
      return <TokenSelectionStep tokens={tokens} onSelectToken={setSelectedToken} />;
    }

    if (!selectedWallet) {
      // Keyed on the scanned address so a scan returning here prefills the field.
      return (
        <RecipientStep
          key={scannedAddress ?? 'manual'}
          onSelectWallet={setSelectedWallet}
          initialAddress={scannedAddress}
        />
      );
    }

    return (
      <AmountEntryStep
        selectedToken={selectedToken}
        amount={amount}
        usdPrice={parseFloat(price ?? '0') || 0}
        fiatLabel={price ? formatToken(amount, price).text : undefined}
        isFindingMax={isFindingMax}
        canReview={isAmountValid() && !isFindingMax}
        onChangeAmount={changeAmount}
        onReview={() => setReviewVisible(true)}
        onMaxPress={handleMaxPress}
        onPresetPress={handlePresetUSD}
        onChangeToken={handleChangeToken}
      />
    );
  };

  return (
    <Box
      flex={1}
      backgroundColor="surfaceBase"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <StatusBar style={statusBarStyle} />
      <Stack.Screen options={{ gestureEnabled: status !== 'sending' }} />

      <Box
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        style={styles.header}
      >
        <RoundBackButton onPress={handleBack} />
        <Text
          flex={1}
          textAlign="center"
          fontSize={18}
          lineHeight={26}
          {...font('medium')}
          color="textPrimary"
          numberOfLines={1}
        >
          {headerTitle()}
        </Text>
        {renderHeaderAction()}
      </Box>

      {renderContent()}

      {selectedToken && selectedWallet && (
        <SendSummarySheet
          visible={
            isSubmitted || (reviewVisible && (status === 'initial' || status === 'sending'))
          }
          title={`${
            status === 'success' ? 'Sent' : isGoingOut ? 'Sending' : 'Send'
          } to ${recipientName}`}
          token={selectedToken}
          amount={groupAmount(amount)}
          fiatLabel={price ? formatToken(amount, price).text : undefined}
          rows={[
            // Longer than the usual 4 and 4, so a lookalike is far harder to pass off.
            // A saved recipient's name is in the title.
            { label: 'Recipient', value: shortenAddress(selectedWallet.address, 8), bold: true },
            { label: 'Network fee', value: feeLabel },
            // Swapped rather than added, so the sheet stays the same height.
            isSubmitted && txHash
              ? {
                  label: 'Transaction',
                  value: shortenAddress(txHash),
                  onPress: () => Linking.openURL(getTransactionExplorerUrl(txHash)),
                  accessibilityLabel: 'View on Stellar Expert',
                }
              : { label: 'Network', value: networkLabel },
          ]}
          notice={
            feeError
              ? { text: feeError.error, isError: true }
              : status === 'checking'
                ? {
                    text: 'Checking your payment. This can take up to 5 minutes, and you can leave this page.',
                  }
                : undefined
          }
          primaryLabel={
            isSubmitted
              ? 'Back to home'
              : status === 'sending'
                ? sendingLabel
                : feeError
                  ? feeError.changeAmount
                    ? 'Change amount'
                    : 'Check again'
                  : 'Send'
          }
          primaryDisabled={status === 'sending' || (!isSubmitted && feeEstimate === 'loading')}
          onPrimary={
            isSubmitted
              ? () => router.dismissTo('/(tabs)')
              : feeError
                ? () =>
                    feeError.changeAmount ? setReviewVisible(false) : setFeeAttempt((n) => n + 1)
                : handleSend
          }
          onClose={isSubmitted || status === 'sending' ? undefined : () => setReviewVisible(false)}
          secondaryLabel={
            status === 'success' && !alreadySaved ? 'Save to address book' : undefined
          }
          onSecondary={() => setSaveAddressVisible(true)}
          // A plain yes or no on the review; gone once it's on its way.
          onCancel={
            status === 'initial' && !feeError ? () => setReviewVisible(false) : undefined
          }
          progress={sendProgress}
        />
      )}

      <TxAuthModal
        visible={showAuthModal}
        promptMessage={authPromptMessage}
        onResult={handleAuthResult}
        signingPromptsForBiometrics={signingPromptsForBiometrics}
      />

      <AddressBookSheet
        visible={saveAddressVisible}
        onClose={() => setSaveAddressVisible(false)}
        prefillAddress={selectedWallet?.address}
      />

    </Box>
  );
};

const styles = StyleSheet.create({
  header: {
    height: 64,
    marginTop: 4,
    paddingHorizontal: 24,
    gap: 12,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultIllustration: {
    width: 243,
    height: 243,
  },
  headerIcon: {
    width: 20,
    height: 20,
  },
});

export default SendToken;
