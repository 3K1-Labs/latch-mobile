import { font } from '@/src/theme/fonts';
import { RoundBackButton, SetupButton } from '@/src/components/onboarding/SetupChrome';
import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import SwapCard from '@/src/components/swap/SwapCard';
import SwapRoutePickerSheet from '@/src/components/swap/SwapRoutePickerSheet';
import SwapResultSheet, { type SwapResult } from '@/src/components/swap/SwapResultSheet';
import RunningLight from '@/src/components/shared/RunningLight';
import { FALLBACK_FROM, FALLBACK_TO, tokenColor } from '@/src/components/swap/token-color';
import TxAuthModal from '@/src/components/shared/TxAuthModal';
import SwapTokenPickerSheet from '@/src/components/swap/SwapTokenPickerSheet';
import { swapTokenImage } from '@/src/components/swap/token-image';
import { getNetworkId, STELLAR_NETWORK_PASSPHRASE, STELLAR_RPC_URL } from '@/src/constants/config';
import { getWellKnownTokens } from '@/src/constants/known-tokens';
import { usePortfolio } from '@/src/hooks/use-portfolio';
import { priceOf } from '@/src/lib/token-trust';
import { usePrices } from '@/src/hooks/use-prices';
import { useDisplayFiat } from '@/src/hooks/use-display-fiat';
import { ImplausibleQuoteError, QUOTE_REFRESH_MS, useSwapQuote } from '@/src/hooks/use-swap-quote';
import type { NetworkFee } from '@/src/api/transaction-build';
import { signingRaisesBiometricPrompt } from '@/src/lib/cosign-packet-flow';
import { createSwap } from '@/src/lib/cosign-transport';
import { isPasskeyCancelled } from '@/src/lib/passkey-failure';
import { settleSend, type Approval } from '@/src/lib/pending-send';
import {
  clearPendingSwap,
  getPendingSwap,
  savePendingSwap,
  type PendingSwap,
  type PendingSwapLeg,
} from '@/src/lib/pending-swap';
import { notSwappedMessage, SendUnconfirmedError } from '@/src/lib/send-outcome';
import { retryOnStaleFeeQuote } from '@/src/lib/tx-errors';
import {
  estimateSwapFee,
  executeSwapFromPasskeyAccount,
  executeSwapFromSmartAccount,
} from '@/src/services/swap/execute-swap';
import { useTokenIcon, useTokenList } from '@/src/hooks/use-token-list';
import { useTrackedTokens } from '@/src/hooks/use-tracked-tokens';
import { useTabBarScroll } from '@/src/context/tab-bar-scroll';
import { getActiveSwapProvider, listSwapProviders } from '@/src/services/swap/registry';
import type { SwapToken } from '@/src/services/swap/types';
import { useWalletStore } from '@/src/store/wallet';
import { Theme } from '@/src/theme/theme';
import { useAppTheme } from '@/src/theme/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import { Asset } from '@stellar/stellar-sdk';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFormik } from 'formik';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
} from 'react-native';
import Toast from 'react-native-toast-message';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Yup from 'yup';

const DEFAULT_SLIPPAGE_BPS = 50; // 0.5%

const ICONS = {
  chevronRight: require('@/src/assets/images/home/chevron.svg'),
};

// Enough to read at a glance; the exact figure is in the activity.
const fmtShort = (value: string) =>
  parseFloat(value).toLocaleString('en-US', { maximumFractionDigits: 4 });

const fmt = (value: string | number) =>
  (typeof value === 'number' ? value : parseFloat(value)).toLocaleString('en-US', {
    maximumFractionDigits: 7,
  });

// Round down so a quick-fill amount never exceeds what was asked for, and keep
// it within Stellar's 7-decimal precision without exponent notation.
const toAmountString = (value: number) =>
  (Math.floor(value * 1e7) / 1e7).toFixed(7).replace(/\.?0+$/, '');

const withIcon = ({ code, amount, iconUrl }: PendingSwapLeg) => ({
  code,
  amount,
  icon: iconUrl ? { uri: iconUrl } : swapTokenImage(code),
});

const Swap = () => {
  const theme = useTheme<Theme>();
  const { isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const tabBarScroll = useTabBarScroll();
  const queryClient = useQueryClient();
  const { smartAccountAddress, accounts, activeAccountIndex, mnemonic } = useWalletStore();
  const activeAccount = accounts[activeAccountIndex];
  const { tokens: trackedTokens } = useTrackedTokens();
  const { data: prices, refetch: refetchPrices } = usePrices();
  const { formatToken, formatUsdValue } = useDisplayFiat();
  const { data: portfolio, refetch: refetchPortfolio } = usePortfolio(
    smartAccountAddress,
    activeAccount?.gAddress,
    trackedTokens,
  );
  // Mounted for its refetch only — useTokenIcon already reads this same
  // ['token-list'] query, so the extra observer shares the cached result.
  const { refetch: refetchTokenList } = useTokenList();

  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    // RefreshControl can fire again mid-flight (release, pull again); a second
    // pass would reset `refreshing` when the FIRST one finishes and leave the
    // spinner detached from the requests still running.
    if (refreshing) return;
    setRefreshing(true);
    try {
      // The swap quote is deliberately not refetched here. Re-pricing the leg
      // the user is reading, under their finger, is a different action from
      // refreshing what they hold — useFocusEffect already handles staleness on
      // re-entry.
      const results = await Promise.all([refetchPrices(), refetchPortfolio(), refetchTokenList()]);
      // refetch() resolves with the failure rather than rejecting, so a failed
      // pull is silent unless the results are inspected. React Query keeps the
      // last successful data on the query, so the screen still shows it.
      if (results.some((r) => r.isError)) {
        Toast.show({ type: 'error', text1: "Couldn't refresh balances" });
      }
    } finally {
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      queryClient.invalidateQueries({ queryKey: ['prices'] });
      queryClient.invalidateQueries({ queryKey: ['portfolio'] });
      // Cached quotes are priced at the moment they were fetched. Returning to
      // this screen must never re-render one as if it were current.
      queryClient.invalidateQueries({ queryKey: ['swap-quote'] });
    }, [queryClient]),
  );

  // Tokens the account actually HOLDS (non-zero balance). Used to seed the
  // From leg and to supply real balances; both pickers list the full
  // swappable universe so a quote can be fetched without holding the token.
  const tokens = useMemo(() => portfolio ?? [], [portfolio]);

  // fromToken/toToken hold a *snapshot* of the token object, so any balance read
  // off them is frozen at the moment of selection — and the initial selection
  // happens before usePortfolio resolves, when every candidate still carries the
  // `amount: '0'` placeholder from swappableTokens. Balances are therefore looked
  // up live by SAC id instead of read from the selection.
  const heldBySac = useMemo(() => new Map(tokens.map((t) => [t.sacContractId, t])), [tokens]);
  const balanceOf = useCallback(
    (token: SwapToken | null) =>
      token ? (heldBySac.get(token.sacContractId)?.amount ?? '0') : '0',
    [heldBySac],
  );

  // Full swappable universe for the "To" leg: well-known + tracked tokens (which
  // you may not hold yet), with held balances overlaid. usePortfolio drops
  // zero-balance tokens, so it alone can't populate the destination picker.
  const swappableTokens = useMemo<SwapToken[]>(() => {
    const map = new Map<string, SwapToken>();
    const addConfig = (code: string, issuer: string | undefined, sacContractId: string) => {
      if (!map.has(sacContractId)) {
        map.set(sacContractId, { code, issuer, sacContractId, amount: '0', usdValue: 0 });
      }
    };
    addConfig('XLM', undefined, Asset.native().contractId(STELLAR_NETWORK_PASSPHRASE));
    // for (const t of [...getWellKnownTokens(), ...trackedTokens]) {
    for (const t of getWellKnownTokens()) {
      try {
        const sac =
          t.sacContractId ?? new Asset(t.code, t.issuer!).contractId(STELLAR_NETWORK_PASSPHRASE);
        addConfig(t.code, t.issuer, sac);
      } catch {
        // skip tokens we can't resolve a SAC id for
      }
    }
    // Held balances override the zero-balance placeholders.
    for (const held of tokens) map.set(held.sacContractId, held);
    return Array.from(map.values());
  }, [
    // trackedTokens,
    tokens,
  ]);

  // undefined → use the network's default (first) provider. A stale id from a
  // previous network is harmless: getActiveSwapProvider falls back to the
  // default when the id isn't registered for the active network.
  const [selectedProviderId, setSelectedProviderId] = useState<string | undefined>(undefined);
  const provider = getActiveSwapProvider(selectedProviderId);
  const availableProviders = listSwapProviders();

  const [fromToken, setFromToken] = useState<SwapToken | null>(null);
  const [toToken, setToToken] = useState<SwapToken | null>(null);
  // True while From holds a pre-portfolio placeholder that may still be replaced
  // by a held token. Any deliberate act by the user clears it — a late re-seed
  // must never overwrite a choice they made themselves.
  const fromSeedProvisional = useRef(false);
  const [pickerSide, setPickerSide] = useState<'from' | 'to' | null>(null);
  const [showRoutePicker, setShowRoutePicker] = useState(false);
  const [slippageBps, setSlippageBps] = useState(DEFAULT_SLIPPAGE_BPS);
  const [showSlippageOptions, setShowSlippageOptions] = useState(false);
  const [customSlippage, setCustomSlippage] = useState('');
  const [showUsdRate, setShowUsdRate] = useState(false);
  const [stage, setStage] = useState<'idle' | 'swapping' | 'approved' | 'done'>('idle');
  const [result, setResult] = useState<SwapResult | null>(null);
  // Approved, but nothing has said yet whether it went through.
  const [unsettled, setUnsettled] = useState<PendingSwap | null>(null);
  const swapInFlight = useRef(false);

  const applyCustomSlippage = (pct: string) => {
    setCustomSlippage(pct);
    const bps = Math.round(parseFloat(pct) * 100);
    if (Number.isFinite(bps) && bps > 0 && bps <= 5000) setSlippageBps(bps);
  };

  // Remote token icons from the Soroswap token list (same source as the picker)
  // so a selected token keeps its real logo instead of the local-asset fallback.
  const fromIconUrl = useTokenIcon(fromToken?.code, fromToken?.issuer);
  const toIconUrl = useTokenIcon(toToken?.code, toToken?.issuer);
  const fromIcon = fromIconUrl
    ? { uri: fromIconUrl }
    : swapTokenImage(fromToken?.unverified ? undefined : fromToken?.code);
  const toIcon = toIconUrl
    ? { uri: toIconUrl }
    : swapTokenImage(toToken?.unverified ? undefined : toToken?.code);

  // Seed From from a held token when there is one, otherwise fall back to the
  // swappable universe. Quoting is a read-only price lookup, so an empty
  // portfolio must not leave From null — that would disable useSwapQuote and
  // hide the whole details block (route/rate/slippage) behind `quote &&`.
  // Approve stays correctly blocked by `insufficient` below.
  useEffect(() => {
    const holdingsLoaded = tokens.length > 0;
    const fromCandidates = holdingsLoaded ? tokens : swappableTokens;

    if (!fromToken && fromCandidates.length > 0) {
      // A seed taken before the portfolio resolves is a placeholder rather than
      // a choice — it comes from swappableTokens, where every entry reads
      // `amount: '0'`.
      fromSeedProvisional.current = !holdingsLoaded;
      setFromToken(fromCandidates[0]);
      return;
    }

    // Holdings landed after a provisional seed. Re-apply the intent above (From
    // defaults to a token the account holds), which the cold-start ordering
    // otherwise defeats: on first visit the effect always runs against an empty
    // portfolio, so From would keep whichever token happened to sort first in
    // the swappable universe.
    if (fromSeedProvisional.current && holdingsLoaded) {
      fromSeedProvisional.current = false;
      const held = tokens[0];
      setFromToken(held);
      if (toToken?.sacContractId === held.sacContractId) {
        setToToken(swappableTokens.find((t) => t.sacContractId !== held.sacContractId) ?? null);
      }
      return;
    }

    if (!toToken && swappableTokens.length > 0) {
      const fromSac = fromToken?.sacContractId ?? fromCandidates[0]?.sacContractId;
      setToToken(swappableTokens.find((t) => t.sacContractId !== fromSac) ?? null);
    }
  }, [tokens, swappableTokens, fromToken, toToken]);

  const rotation = useSharedValue(0);
  const animatedIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  const handleFlip = () => {
    fromSeedProvisional.current = false;
    rotation.value = withTiming(rotation.value + 180, { duration: 300 });
    setFromToken(toToken);
    setToToken(fromToken);
  };

  const formik = useFormik({
    initialValues: { amount: '' },
    validationSchema: Yup.object({
      amount: Yup.number().positive().required(),
    }),
    onSubmit: () => {},
  });

  const handleAmountChange = (text: string) => {
    // Strip commas, allow only digits and a single decimal point
    const stripped = text.replace(/,/g, '').replace(/[^0-9.]/g, '');
    const parts = stripped.split('.');
    const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : stripped;
    formik.setFieldValue('amount', sanitized);
  };

  // Debounce the amount so we don't hit the aggregator on every keystroke.
  const [debouncedAmount, setDebouncedAmount] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebouncedAmount(formik.values.amount), 300);
    return () => clearTimeout(id);
  }, [formik.values.amount]);

  // Tab screens stay mounted, so leaving the tab clears nothing on its own —
  // the typed amount and its quote would still be on screen, with Approve
  // still armed, when the user comes back minutes later. Clear on blur.
  // Read through a ref: Formik hands back a new object every render, so
  // depending on it directly would re-run this effect (and its cleanup) on
  // every keystroke and wipe the field as it is typed.
  const formikRef = useRef(formik);
  formikRef.current = formik;
  useFocusEffect(
    useCallback(
      () => () => {
        formikRef.current.resetForm();
        setDebouncedAmount('');
      },
      [],
    ),
  );

  // Pick up a swap from earlier that never got an answer. Nothing else can be
  // swapped from this account until it has one.
  useFocusEffect(
    useCallback(() => {
      if (!smartAccountAddress) return;
      let cancelled = false;
      getPendingSwap(smartAccountAddress, getNetworkId()).then((earlier) => {
        if (!cancelled && !swapInFlight.current) setUnsettled(earlier);
      });
      return () => {
        cancelled = true;
      };
    }, [smartAccountAddress]),
  );

  const showSwapped = useCallback(
    async (from: PendingSwapLeg, to: PendingSwapLeg) => {
      queryClient.invalidateQueries({ queryKey: ['portfolio'] });
      queryClient.invalidateQueries({ queryKey: ['stellar-transactions'] });
      // Let the light close into a full ring before the sheet comes up.
      setStage('done');
      await new Promise((resolve) => setTimeout(resolve, 900));
      formikRef.current.resetForm();
      setDebouncedAmount('');
      setResult({ ok: true, from: withIcon(from), to: withIcon(to) });
      setStage('idle');
    },
    [queryClient],
  );

  // Ends in complete or failed, never a guess: a swap that only looks failed
  // would invite swapping twice. See pending-send.ts.
  useEffect(() => {
    if (!unsettled) return;
    let cancelled = false;
    const isCancelled = () => cancelled || getNetworkId() !== unsettled.network;
    settleSend(STELLAR_RPC_URL, unsettled, { isCancelled }).then(async (settled) => {
      if (isCancelled() || !settled) return;
      await clearPendingSwap(unsettled.account, unsettled.network).catch(() => {});
      setUnsettled(null);
      if (settled.outcome === 'sent') {
        await showSwapped(unsettled.from, unsettled.to);
      } else if (settled.outcome === 'not-sent') {
        setResult({
          ok: false,
          message: 'Nothing left your account. It’s safe to try again.',
          from: withIcon(unsettled.from),
          to: withIcon(unsettled.to),
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [unsettled, showSwapped]);

  const {
    data: quote,
    isFetching: quoteFetching,
    error: quoteError,
    dataUpdatedAt: quoteUpdatedAt,
  } = useSwapQuote({
    fromSacId: fromToken?.sacContractId,
    toSacId: toToken?.sacContractId,
    amountIn: debouncedAmount,
    slippageBps,
    providerId: provider.id,
    fromCode: fromToken?.unverified ? undefined : fromToken?.code,
    toCode: toToken?.unverified ? undefined : toToken?.code,
  });
  // A debounce gap or an in-flight refetch means "waiting", not "no route".
  const quotePending = quoteFetching || debouncedAmount !== formik.values.amount;
  const badPrice = quoteError instanceof ImplausibleQuoteError && !quotePending;
  const noRoute = !!quoteError && !quotePending && !badPrice;

  const fromBalance = parseFloat(balanceOf(fromToken));
  const amountNum = parseFloat(formik.values.amount || '0');
  const insufficient = amountNum > fromBalance;
  const busy = stage !== 'idle' || !!unsettled;
  const canSwap =
    !busy && !!fromToken && !!toToken && amountNum > 0 && !insufficient && !!quote && !quotePending;

  // Where signing raises the phone's own Face ID or passkey prompt, that is the
  // check, and the Confirm transaction sheet would only add a second step.
  // PIN-only passkeys and recovery-phrase accounts still get the sheet, because
  // for them it is the only check (see signingRaisesBiometricPrompt).
  const [signingPromptsForBiometrics, setSigningPromptsForBiometrics] = useState(false);
  useEffect(() => {
    signingRaisesBiometricPrompt(
      activeAccount?.isMultisig ? activeAccount.smartAccountAddress : undefined,
    )
      .then(setSigningPromptsForBiometrics)
      .catch(() => setSigningPromptsForBiometrics(false));
  }, [activeAccountIndex, activeAccount?.isMultisig, activeAccount?.smartAccountAddress]);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPromptMessage, setAuthPromptMessage] = useState('');
  const authResolveRef = useRef<((confirmed: boolean) => void) | null>(null);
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

  // The fee for this exact swap. build-swap only simulates: nothing is signed or
  // sent. It is also the most the swap may cost — signing above it is refused.
  const [feeEstimate, setFeeEstimate] = useState<NetworkFee | 'loading' | 'failed'>('loading');
  const quoteReady = !!quote && !quotePending && amountNum > 0;
  useEffect(() => {
    if (!quoteReady || !quote || !smartAccountAddress) return;
    // Shared wallets go through cosign, not build-swap.
    if (activeAccount?.isMultisig) {
      setFeeEstimate('failed');
      return;
    }
    let cancelled = false;
    (async () => {
      const op = await provider.buildSwapOperation(quote, smartAccountAddress);
      const signer = activeAccount?.gAddress
        ? {
            keypair: (await import('@/src/lib/seed-wallet')).deriveWalletAtIndex(
              mnemonic!,
              activeAccount.index,
            ).keypair,
          }
        : { listIndex: activeAccountIndex };
      return estimateSwapFee({ ...op, smartAccountAddress, signer });
    })()
      .then((fee) => !cancelled && setFeeEstimate(fee))
      .catch(() => !cancelled && setFeeEstimate('failed'));
    return () => {
      cancelled = true;
    };
  }, [
    quoteReady,
    quote,
    smartAccountAddress,
    activeAccount,
    activeAccountIndex,
    mnemonic,
    provider,
  ]);
  useEffect(() => {
    // A price refresh mid-swap isn't a new swap: keep showing what was approved.
    if (!quoteReady && !busy) setFeeEstimate('loading');
  }, [quoteReady, busy]);

  const xlmPrice = prices?.XLM?.price;
  const feeLabel =
    feeEstimate === 'loading'
      ? 'Estimating…'
      : feeEstimate === 'failed'
        ? 'Calculated when signing'
        : `${feeEstimate.maxAmount} ${feeEstimate.symbol}` +
          (feeEstimate.symbol === 'XLM' && xlmPrice
            ? ` (${formatToken(feeEstimate.maxAmount, xlmPrice).text.replace(/^≈/, '')})`
            : '');

  const handleSwap = async () => {
    if (!canSwap || !fromToken || !toToken || !quote || !smartAccountAddress) return;
    const swapQuote = quote;
    const amountIn = formik.values.amount;
    const sold: PendingSwapLeg = {
      code: fromToken.code,
      amount: fmt(amountIn),
      iconUrl: fromIconUrl ?? undefined,
    };
    const bought = (amount: string): PendingSwapLeg => ({
      code: toToken.code,
      amount: fmtShort(amount),
      iconUrl: toIconUrl ?? undefined,
    });

    const confirmed = await requestAuth(
      `Swap ${fmt(amountIn)} ${fromToken.code} for about ${fmt(swapQuote.amountOut)} ${toToken.code}`,
    );
    if (!confirmed) return;

    let submitted: PendingSwap | null = null;
    const forgetSubmitted = async () => {
      if (submitted) await clearPendingSwap(submitted.account, submitted.network).catch(() => {});
    };

    swapInFlight.current = true;
    setStage('swapping');
    try {
      const {
        operation,
        swapChainXdr,
        effectiveQuote,
        tokenInContractId,
        amountInRaw,
        amountOutMinRaw,
        routerContractId,
      } = await provider.buildSwapOperation(swapQuote, smartAccountAddress);

      if (activeAccount?.isMultisig) {
        const packet = await createSwap({
          multisigAccount: activeAccount,
          operation,
          swapMeta: {
            fromCode: fromToken.code,
            toCode: toToken.code,
            amountIn,
            amountOut: effectiveQuote.amountOut,
          },
        });
        router.push({ pathname: '/cosign-review', params: { id: packet.id } });
        return;
      }

      const approvedFee = typeof feeEstimate === 'object' ? feeEstimate : undefined;
      const swapParams = {
        smartAccountAddress,
        operation,
        swapChainXdr,
        tokenInContractId,
        amountInRaw,
        amountOutMinRaw,
        routerContractId,
        approvedFee,
        // Saved before it's submitted, so closing the app can't lose track of it.
        onApproved: async (approval: Approval) => {
          setStage('approved');
          submitted = {
            ...approval,
            account: smartAccountAddress,
            network: getNetworkId(),
            token: { sacContractId: tokenInContractId },
            from: sold,
            to: bought(effectiveQuote.amountOut),
          };
          await savePendingSwap(submitted).catch(() => {});
        },
      };
      const attemptSwap = async () => {
        // A retry asks for approval again.
        setStage('swapping');
        if (!activeAccount?.gAddress) {
          return executeSwapFromPasskeyAccount({ ...swapParams, listIndex: activeAccountIndex });
        }
        const { deriveWalletAtIndex } = await import('@/src/lib/seed-wallet');
        const wallet = deriveWalletAtIndex(mnemonic!, activeAccount.index);
        return executeSwapFromSmartAccount({ ...swapParams, keypair: wallet.keypair });
      };

      const { confirmed: settled } = await retryOnStaleFeeQuote(attemptSwap);
      if (!settled) {
        setUnsettled(submitted);
        return;
      }
      await forgetSubmitted();
      await showSwapped(sold, bought(effectiveQuote.amountOut));
    } catch (err) {
      if (__DEV__) {
        console.log('[swap-exec] FAILED:', err instanceof Error ? err.message : err);
      }
      // It may have gone through, so find out before saying anything or offering
      // Try again: that could swap twice.
      if (err instanceof SendUnconfirmedError) {
        setUnsettled(submitted);
        return;
      }
      await forgetSubmitted();
      // Closing the passkey prompt is a "no", not a failure.
      if (isPasskeyCancelled(err)) return;
      setResult({
        ok: false,
        message: notSwappedMessage(err),
        from: withIcon(sold),
        to: withIcon(bought(swapQuote.amountOut)),
      });
    } finally {
      swapInFlight.current = false;
      setStage('idle');
    }
  };

  const handleSelectToken = (token: SwapToken) => {
    fromSeedProvisional.current = false;
    if (pickerSide === 'from') {
      if (token.sacContractId === toToken?.sacContractId) setToToken(fromToken);
      setFromToken(token);
    } else if (pickerSide === 'to') {
      if (token.sacContractId === fromToken?.sacContractId) setFromToken(toToken);
      setToToken(token);
    }
    setPickerSide(null);
  };

  const fromValue = formatToken(
    formik.values.amount || '0',
    priceOf(prices, fromToken)?.price,
  ).text;
  // A cleared amount must not keep showing the last quote's output.
  const quotedOut = amountNum > 0 ? quote?.amountOut : undefined;
  const toAmount = quotedOut ?? '';
  const toValue = formatToken(quotedOut ?? '0', priceOf(prices, toToken)?.price).text;

  const fromUsdPrice = parseFloat(priceOf(prices, fromToken)?.price ?? '');
  // An unpriced token falls back to the token-denominated rate rather than
  // claiming it is worth $0.00.
  const usdRateLabel =
    fromToken && fromUsdPrice > 0
      ? `1 ${fromToken.code} = ${formatUsdValue(fromUsdPrice, { approx: true }).text.replace(/^≈/, '')}`
      : null;
  const rateLabel =
    quote && fromToken && toToken
      ? ((showUsdRate ? usdRateLabel : null) ??
        `1 ${fromToken.code} = ${quote.rate.toLocaleString('en-US', { maximumFractionDigits: 7 })} ${toToken.code}`)
      : '—';

  const fillMax = () => {
    const bal = parseFloat(balanceOf(fromToken));
    if (bal > 0) handleAmountChange(toAmountString(bal));
  };
  const showDetails = !!fromToken && !!toToken && amountNum > 0 && !insufficient;
  const slippageLabel = `${(slippageBps / 100).toFixed(slippageBps % 100 === 0 ? 1 : 2)}%`;

  const buttonLabel =
    stage === 'done'
      ? 'Swapped'
      : busy
        ? 'Swapping…'
        : !amountNum
          ? 'Enter an amount'
          : insufficient
            ? `Not enough ${fromToken?.code ?? ''}`
            : quotePending && !quote
              ? 'Getting a price…'
              : badPrice
                ? 'Price unavailable, try again'
                : noRoute
                  ? 'No route for this pair'
                  : 'Swap';

  return (
    <Box flex={1} backgroundColor="surfaceBase" style={{ paddingTop: insets.top }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <Box flexDirection="row" alignItems="center" justifyContent="center" style={styles.header}>
        <RoundBackButton onPress={() => router.back()} style={styles.backButton} />
        <Text fontSize={20} lineHeight={28} {...font('medium')} color="textPrimary">
          Swap
        </Text>
      </Box>

      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          {...tabBarScroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          // `bounces={false}` was removed rather than tightened: iOS drives
          // RefreshControl off the overscroll bounce, and any narrowing of it
          // (alwaysBounceVertical) makes the pull unreachable whenever the form is
          // shorter than the viewport.
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme.colors.primary700}
            />
          }
          style={styles.fill}
        >
          <Box style={styles.cards} pointerEvents={busy ? 'none' : 'auto'}>
            <SwapCard
              tokenCode={fromToken?.code ?? '—'}
              tokenIcon={fromIcon}
              amount={formik.values.amount}
              fiatValue={fromValue}
              balance={`${fmt(balanceOf(fromToken))} ${fromToken?.code ?? ''}`}
              onMax={parseFloat(balanceOf(fromToken)) > 0 ? fillMax : undefined}
              editable
              onAmountChange={handleAmountChange}
              onTokenSelect={() => setPickerSide('from')}
            />

            <SwapCard
              tokenCode={toToken?.code ?? '—'}
              tokenIcon={toIcon}
              amount={toAmount}
              fiatValue={quotedOut ? toValue : undefined}
              pending={quotePending && !!quotedOut && !busy}
              onTokenSelect={() => setPickerSide('to')}
            />

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Switch tokens"
              onPress={handleFlip}
              activeOpacity={0.8}
              style={[
                styles.flip,
                { backgroundColor: theme.colors.inputBox, borderColor: theme.colors.surfaceBase },
              ]}
            >
              <Animated.View style={animatedIconStyle}>
                <Ionicons name="arrow-down" size={24} color={theme.colors.iconPrimary} />
              </Animated.View>
            </TouchableOpacity>
          </Box>

          {showDetails && (
            <Box style={styles.details}>
              <DetailRow
                label="Rate"
                extra={
                  quote && !quotePending ? <QuoteTimer updatedAt={quoteUpdatedAt} /> : undefined
                }
              >
                <TouchableOpacity
                  activeOpacity={0.7}
                  disabled={!quote}
                  onPress={() => setShowUsdRate((v) => !v)}
                  style={styles.rowValue}
                  accessibilityHint="Switches between token and dollar rate"
                >
                  <DetailValue>{rateLabel}</DetailValue>
                </TouchableOpacity>
              </DetailRow>

              <DetailRow label="Network fee">
                <DetailValue>{quote ? feeLabel : '—'}</DetailValue>
              </DetailRow>

              <DetailRow label="Slippage">
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setShowSlippageOptions((v) => !v)}
                  style={styles.rowValue}
                >
                  <DetailValue>{slippageLabel}</DetailValue>
                  <Image
                    source={ICONS.chevronRight}
                    contentFit="contain"
                    tintColor={theme.colors.iconPrimary}
                    style={[styles.chevron, showSlippageOptions && styles.chevronDown]}
                  />
                </TouchableOpacity>
              </DetailRow>

              {showSlippageOptions && (
                <Box flexDirection="row" alignItems="center" flexWrap="wrap" gap="s">
                  {[10, 50, 100].map((bps) => {
                    const selected = slippageBps === bps && !customSlippage;
                    return (
                      <TouchableOpacity
                        key={bps}
                        activeOpacity={0.7}
                        onPress={() => {
                          setCustomSlippage('');
                          setSlippageBps(bps);
                        }}
                      >
                        <Box
                          borderRadius={40}
                          borderWidth={1.5}
                          borderColor={selected ? 'textPrimary' : 'inputOutline'}
                          backgroundColor="inputBox"
                          style={styles.slippageChip}
                        >
                          <Text fontSize={16} lineHeight={22} color="textPrimary">
                            {(bps / 100).toFixed(1)}%
                          </Text>
                        </Box>
                      </TouchableOpacity>
                    );
                  })}
                  <Box
                    flexDirection="row"
                    alignItems="center"
                    borderRadius={40}
                    borderWidth={1.5}
                    borderColor={customSlippage ? 'textPrimary' : 'inputOutline'}
                    backgroundColor="inputBox"
                    style={styles.slippageChip}
                  >
                    <TextInput
                      style={[styles.slippageInput, { color: theme.colors.textPrimary }]}
                      value={customSlippage}
                      onChangeText={applyCustomSlippage}
                      placeholder="Custom"
                      placeholderTextColor={theme.colors.textPlaceholder}
                      keyboardType="decimal-pad"
                    />
                    <Text fontSize={16} lineHeight={22} color="textSubheading">
                      %
                    </Text>
                  </Box>
                </Box>
              )}

              <DetailRow label="Minimum received">
                <DetailValue>
                  {quote ? `${fmt(quote.minReceived)} ${toToken?.code ?? ''}` : '—'}
                </DetailValue>
              </DetailRow>

              <DetailRow label="Price impact">
                <DetailValue>{quote ? `${quote.priceImpactPct.toFixed(2)}%` : '—'}</DetailValue>
              </DetailRow>
            </Box>
          )}
        </ScrollView>

        <Box style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <RunningLight
            state={
              stage === 'swapping'
                ? 'running'
                : stage !== 'idle'
                  ? stage
                  : unsettled
                    ? 'approved'
                    : 'off'
            }
            from={tokenColor(fromToken?.unverified ? undefined : fromToken?.code, FALLBACK_FROM)}
            to={tokenColor(
              unsettled?.to.code ?? (toToken?.unverified ? undefined : toToken?.code),
              FALLBACK_TO,
            )}
          >
            <SetupButton label={buttonLabel} disabled={!canSwap} busy={busy} onPress={handleSwap} />
          </RunningLight>
          {unsettled ? (
            <Text
              fontSize={14}
              lineHeight={20}
              color="textSubheading"
              textAlign="center"
              style={styles.provider}
            >
              Confirming {unsettled.from.amount} {unsettled.from.code} → {unsettled.to.amount}{' '}
              {unsettled.to.code}. You can leave this screen.
            </Text>
          ) : (
            <TouchableOpacity
              activeOpacity={0.7}
              disabled={availableProviders.length < 2}
              onPress={() => setShowRoutePicker(true)}
              style={styles.provider}
            >
              <Image source={provider.icon} style={styles.providerIcon} />
              <Text fontSize={14} lineHeight={20} color="textSubheading">
                Swaps through {provider.name}
              </Text>
            </TouchableOpacity>
          )}
        </Box>
      </KeyboardAvoidingView>

      <SwapTokenPickerSheet
        visible={pickerSide !== null}
        title="Select Token"
        tokens={swappableTokens}
        excludeSacId={pickerSide === 'from' ? toToken?.sacContractId : fromToken?.sacContractId}
        onClose={() => setPickerSide(null)}
        onSelect={handleSelectToken}
      />

      <SwapRoutePickerSheet
        visible={showRoutePicker}
        providers={availableProviders}
        selectedId={provider.id}
        onClose={() => setShowRoutePicker(false)}
        onSelect={(id) => {
          // Invalidate the cache for the previous provider so keepPreviousData
          // doesn't show stale data from the old provider while the new quote
          // is in flight.
          queryClient.invalidateQueries({ queryKey: ['swap-quote'] });
          setSelectedProviderId(id);
          setShowRoutePicker(false);
        }}
      />

      <TxAuthModal
        visible={showAuthModal}
        promptMessage={authPromptMessage}
        onResult={handleAuthResult}
        signingPromptsForBiometrics={signingPromptsForBiometrics}
      />

      <SwapResultSheet
        result={result}
        onClose={() => setResult(null)}
        onViewActivity={() => {
          setResult(null);
          router.push('/(tabs)/history');
        }}
        onTryAgain={() => setResult(null)}
      />
    </Box>
  );
};

const DetailRow = ({
  label,
  extra,
  children,
}: {
  label: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm">
    <Box flexDirection="row" alignItems="center" gap="sm">
      <Text fontSize={17} lineHeight={24} color="textSubheading">
        {label}
      </Text>
      {extra}
    </Box>
    {children}
  </Box>
);

const DetailValue = ({ children }: { children: React.ReactNode }) => (
  <Text fontSize={17} lineHeight={24} color="textPrimary" numberOfLines={1} flexShrink={1}>
    {children}
  </Text>
);

/** Seconds until the shown price is fetched again. */
const QuoteTimer = ({ updatedAt }: { updatedAt: number }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((updatedAt + QUOTE_REFRESH_MS - now) / 1000));
  return (
    <Text fontSize={17} lineHeight={24} color="textSubheading" style={styles.timer}>
      0:{String(left).padStart(2, '0')}
    </Text>
  );
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  header: {
    height: 64,
    marginTop: 4,
  },
  backButton: {
    position: 'absolute',
    left: 24,
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 24,
  },
  cards: {
    gap: 6,
  },
  flip: {
    position: 'absolute',
    alignSelf: 'center',
    // Straddles the gap between the two cards.
    top: 140 + 3 - 28,
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  details: {
    marginTop: 28,
    gap: 20,
  },
  rowValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  timer: {
    fontVariant: ['tabular-nums'],
  },
  chevron: {
    width: 18,
    height: 18,
  },
  chevronDown: {
    transform: [{ rotate: '90deg' }],
  },
  slippageChip: {
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  slippageInput: {
    minWidth: 64,
    padding: 0,
    fontSize: 16,
    ...font('regular'),
    textAlign: 'right',
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  provider: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 14,
  },
  providerIcon: {
    width: 18,
    height: 18,
    borderRadius: 4,
  },
});

export default Swap;
