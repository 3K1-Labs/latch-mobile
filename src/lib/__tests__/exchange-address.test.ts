import {
  forgetExchangeAddresses,
  timeLeft,
  loadExchangeAddress,
  saveExchangeAddress,
} from '../exchange-address';

const mockSaved = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockSaved.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockSaved.set(k, v)),
  getAllKeys: jest.fn(async () => [...mockSaved.keys()]),
  multiRemove: jest.fn(async (keys: string[]) => keys.forEach((k) => mockSaved.delete(k))),
}));
jest.mock('@/src/api/latch-auth', () => ({
  isDepositIntentExpired: (at?: string) => !at || !(Date.parse(at) > Date.now()),
}));

const intent = (msLeft: number) => ({
  intent_id: 'i',
  memo_id: '18446744073709551615',
  pool_address: 'GPOOL',
  expires_at: new Date(Date.now() + msLeft).toISOString(),
});

beforeEach(() => mockSaved.clear());

it('gives back the same memo, digit for digit, until it expires', async () => {
  await saveExchangeAddress('testnet', 'CONE', intent(60_000));
  expect((await loadExchangeAddress('testnet', 'CONE'))?.memo_id).toBe('18446744073709551615');

  await saveExchangeAddress('testnet', 'CONE', intent(-1));
  expect(await loadExchangeAddress('testnet', 'CONE')).toBeNull();
});

it('never shows a memo for another account or network', async () => {
  await saveExchangeAddress('testnet', 'CONE', intent(60_000));
  expect(await loadExchangeAddress('testnet', 'CTWO')).toBeNull();
  expect(await loadExchangeAddress('mainnet', 'CONE')).toBeNull();
});

it('ignores a damaged save, and forgets only its own on log out', async () => {
  mockSaved.set('latch.exchangeAddress.v1:testnet:CONE', '{broken');
  mockSaved.set('other', 'kept');
  expect(await loadExchangeAddress('testnet', 'CONE')).toBeNull();
  await forgetExchangeAddresses();
  expect([...mockSaved.keys()]).toEqual(['other']);
});

describe('timeLeft', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const at = (ms: number) => new Date(now + ms).toISOString();
  const H = 60 * 60 * 1000;

  it('shows a fresh memo as 7 days', () => {
    expect(timeLeft(at(7 * 24 * H - 5000), now)).toBe('7 days');
  });
  it('uses the singular for one day and one hour', () => {
    expect(timeLeft(at(24 * H), now)).toBe('1 day');
    expect(timeLeft(at(30 * 60 * 1000), now)).toBe('1 hour');
  });
  it('never rounds the days up', () => {
    expect(timeLeft(at(37 * H), now)).toBe('1 day');
    expect(timeLeft(at(47 * H), now)).toBe('1 day');
  });
  it('counts hours on the last day', () => {
    expect(timeLeft(at(5 * H), now)).toBe('5 hours');
  });
});
