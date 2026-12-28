import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import {
  isDepositIntentExpired,
  ONRAMP_INTENT_TTL_SECONDS,
  type DepositIntent,
} from '@/src/api/latch-auth';
import { getNetworkId } from '@/src/constants/config';
import { loadExchangeAddress, saveExchangeAddress } from '@/src/lib/exchange-address';
import { useCreateDepositIntent } from './use-deposit';

const queryKey = (network: string, account: string | null) => ['exchange-address', network, account];

/**
 * The G-address and memo for this account on this network. `intent` is
 * undefined once it expires, even while the screen is open.
 */
export function useExchangeAddress(account: string | null) {
  const queryClient = useQueryClient();
  const network = getNetworkId();
  const { data, isLoading } = useQuery({
    queryKey: queryKey(network, account),
    queryFn: () => loadExchangeAddress(network, account!),
    enabled: !!account,
    staleTime: Infinity,
  });
  const { mutateAsync, isPending } = useCreateDepositIntent();

  // Nothing else would redraw the screen at the moment the memo runs out.
  const [, redraw] = useState(0);
  const expiresAt = data?.expires_at;
  useEffect(() => {
    const left = expiresAt ? Date.parse(expiresAt) - Date.now() : 0;
    if (!(left > 0)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [expiresAt]);

  const getAddress = async () => {
    if (!account || isPending) return;
    try {
      const { mintedOn, ...intent } = await mutateAsync({
        smartAccountAddress: account,
        expiresIn: ONRAMP_INTENT_TTL_SECONDS,
      });
      await saveExchangeAddress(mintedOn, account, intent);
      queryClient.setQueryData<DepositIntent>(queryKey(mintedOn, account), intent);
    } catch {
      // useCreateDepositIntent has already told the person.
    }
  };

  return {
    intent: data && !isDepositIntentExpired(data.expires_at) ? data : undefined,
    isLoading,
    isGetting: isPending,
    getAddress,
  };
}
