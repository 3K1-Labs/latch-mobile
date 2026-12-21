import { clearPendingSend, getPendingSend } from '../pending-send';
import {
  clearPendingSwap,
  getPendingSwap,
  type PendingSwap,
  savePendingSwap,
} from '../pending-swap';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

const swap: PendingSwap = {
  account: 'CME',
  network: 'testnet',
  nonce: '42',
  expiresAt: 100,
  networkFee: { token: 'CFEE', symbol: 'XLM', maxAmount: '1', maxAmountRaw: '10000000' },
  token: { sacContractId: 'CXLM' },
  from: { code: 'XLM', amount: '5' },
  to: { code: 'USDC', amount: '3.2228' },
};

it('remembers a swap per account and network until it is cleared', async () => {
  await savePendingSwap(swap);
  expect(await getPendingSwap('CME', 'testnet')).toEqual(swap);
  expect(await getPendingSwap('CME', 'mainnet')).toBeNull();
  expect(await getPendingSwap('COTHER', 'testnet')).toBeNull();
  await clearPendingSwap('CME', 'testnet');
  expect(await getPendingSwap('CME', 'testnet')).toBeNull();
});

it('is kept apart from an unfinished payment', async () => {
  await savePendingSwap(swap);
  expect(await getPendingSend('CME', 'testnet')).toBeNull();
  await clearPendingSend('CME', 'testnet');
  expect(await getPendingSwap('CME', 'testnet')).toEqual(swap);
});
