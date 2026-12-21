import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRecentRecipients, pickRecentRecipients, rememberRecipient } from '../recent-recipients';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

const send = (transactionHash: string, to: string) => ({
  transactionHash,
  to,
  from: 'ME',
  txType: 'send',
});

beforeEach(() => mockStore.clear());

it('never offers the fee contract', () => {
  // Every user-paid transfer has two outgoing payments: the fee and the transfer.
  const history = [send('t1', 'FEE'), send('t1', 'ANA'), send('t2', 'FEE'), send('t2', 'BEN')];
  expect(pickRecentRecipients('ME', [], history)).toEqual([]);
  expect(pickRecentRecipients('ME', ['BEN', 'ANA'], history)).toEqual(['BEN', 'ANA']);
});

it('never offers a fee that was the only payment', () => {
  const fee = { ...send('t1', 'FEE'), isNetworkFee: true };
  expect(pickRecentRecipients('ME', [], [fee])).toEqual([]);
});

it('still uses history where only one payment left the account', () => {
  expect(pickRecentRecipients('ME', ['ANA'], [send('t1', 'BEN'), send('t2', 'ANA')])).toEqual([
    'ANA',
    'BEN',
  ]);
});

it('keeps each account separate, newest first, without repeats', async () => {
  await rememberRecipient('ME', 'ANA');
  await rememberRecipient('ME', 'BEN');
  await rememberRecipient('ME', 'ANA');
  await rememberRecipient('OTHER', 'CAT');
  await expect(getRecentRecipients('ME')).resolves.toEqual(['ANA', 'BEN']);
  await expect(getRecentRecipients('NEW')).resolves.toEqual([]);
});

it('treats unreadable storage as empty', async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('{broken');
  await expect(getRecentRecipients('ME')).resolves.toEqual([]);
});
