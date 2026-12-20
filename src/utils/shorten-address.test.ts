import { shortenAddress } from './shorten-address';

describe('shortenAddress', () => {
  it('shows the first 4 and last 4 characters', () => {
    expect(shortenAddress('CBMP322KS4OWYGRJS33EFVEKPPQC2QFDNM3YZ5THFAMKODHOEJQBA7YL')).toBe(
      'CBMP…A7YL',
    );
  });

  it('leaves short values whole and shows a dash when there is none', () => {
    expect(shortenAddress('ABCDEFGH')).toBe('ABCDEFGH');
    expect(shortenAddress(null)).toBe('—');
  });
});
