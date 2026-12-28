import { splitToFit } from './split-to-fit';

const ADDRESS = 'CBMP322KS4OWYGRJS33EFVEKPPQC2QFDNM3YZ5THFAMKODHOEJQBA7YL';
const MEMO = '18446744073709551615'; // the longest a memo can be

describe('splitToFit', () => {
  it('leaves the address on two even rows at the normal text size', () => {
    expect(splitToFit(ADDRESS, { width: 319, fontSize: 15, minRows: 2 })).toEqual({
      rows: [ADDRESS.slice(0, 28), ADDRESS.slice(28)],
      fontSize: 15,
    });
  });

  // The deposit address shares its row with a copy button: 222 on a 360-wide phone, 255 on 393.
  it.each([222, 255])('keeps the deposit address on two rows in %ipt', (width) => {
    const { rows } = splitToFit(ADDRESS, { width, fontSize: 14, minRows: 2 });
    expect(rows).toEqual([ADDRESS.slice(0, 28), ADDRESS.slice(28)]);
  });

  it('picks a size at which an average row fits', () => {
    for (const [value, charWidth] of [
      [ADDRESS, 0.67],
      [MEMO, 0.6],
    ] as const) {
      for (let width = 120; width <= 440; width += 10) {
        for (const size of [14, 15, 22, 30, 44]) {
          const { rows, fontSize } = splitToFit(value, { width, fontSize: size });
          expect(rows[0].length * charWidth * fontSize).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  it('leaves a short memo on one row at full size', () => {
    expect(splitToFit('1234567890', { width: 264, fontSize: 22 })).toEqual({
      rows: ['1234567890'],
      fontSize: 22,
    });
  });

  it('shrinks a little before using another row', () => {
    const { rows, fontSize } = splitToFit(MEMO, { width: 264, fontSize: 22 });
    expect(rows).toEqual([MEMO]);
    expect(fontSize).toBeLessThan(22);
  });

  it('uses more rows for larger text', () => {
    const { rows } = splitToFit(ADDRESS, { width: 319, fontSize: 30, minRows: 2 });
    expect(rows.length).toBeGreaterThan(2);
  });

  it('never drops, repeats or reorders a character, or shrinks too far', () => {
    for (const value of [ADDRESS, MEMO, '7']) {
      for (let width = 0; width <= 440; width += 11) {
        for (const fontSize of [14, 15, 22, 30, 44, 70]) {
          for (const minRows of [1, 2]) {
            const fit = splitToFit(value, { width, fontSize, minRows });
            expect(fit.rows.join('')).toBe(value);
            expect(fit.fontSize).toBeGreaterThanOrEqual(fontSize * 0.75);
            expect(fit.fontSize).toBeLessThanOrEqual(fontSize);
          }
        }
      }
    }
  });
});
