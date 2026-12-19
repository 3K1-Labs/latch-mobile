import { getPasskeyProviderName, savePasskeyProvider } from '@/src/lib/passkey-provider';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
  setItem: jest.fn((k: string, v: string) => Promise.resolve(void mockStore.set(k, v))),
}));

beforeEach(() => mockStore.clear());

it('names the app that saved the passkey', async () => {
  await savePasskeyProvider('aa', 'bada5566-a7aa-401f-bd96-45619a55120d');
  expect(await getPasskeyProviderName('aa')).toBe('1Password');
});

it.each([undefined, '00000000-0000-0000-0000-000000000000'])(
  'does not guess when the provider is %s',
  async (aaguid) => {
    await savePasskeyProvider('aa', aaguid);
    expect(await getPasskeyProviderName('aa')).toBeNull();
  },
);

it('ignores a record left by another passkey', async () => {
  await savePasskeyProvider('old', 'bada5566-a7aa-401f-bd96-45619a55120d');
  expect(await getPasskeyProviderName('new')).toBeNull();
  expect(await getPasskeyProviderName(null)).toBeNull();
});
