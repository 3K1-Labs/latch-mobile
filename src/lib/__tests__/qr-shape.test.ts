import { qrShape } from '../qr-shape';

const ADDRESS = 'CBMP322KS4OWYGRJS33EFVEKPPQC2QFDNM3YZ5THFAMKODHOEJQBA7YL';

it('leaves the corners and the middle clear for the caller to draw', () => {
  const { size, path } = qrShape(ADDRESS);
  expect(size).toBe(37);
  const modules = [...path.matchAll(/M([\d.]+) (\d+)H/g)].map((m) => [Math.floor(+m[1]), +m[2]]);
  expect(modules.length).toBeGreaterThan(400);
  for (const [x, y] of modules) {
    expect(Math.abs(x - 18) <= 4 && Math.abs(y - 18) <= 4).toBe(false);
    expect((x < 7 && y < 7) || (x > 29 && y < 7) || (x < 7 && y > 29)).toBe(false);
  }
});
