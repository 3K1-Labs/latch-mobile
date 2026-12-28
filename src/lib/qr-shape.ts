import genMatrix from 'react-native-qrcode-svg/src/genMatrix';

/** Modules left clear each side of the middle, for the Latch mark. */
const MARK_REACH = 4;
export const CORNER_SIZE = 7;

export interface QrShape {
  /** Modules along one side; the path is drawn in these units. */
  size: number;
  path: string;
}

/**
 * Draws a QR code as one path with rounded ends. The three corner squares are
 * left out for the caller to draw, and the middle is left clear for the mark:
 * level H can lose 30% of the code, and the gap is about 6%.
 */
export function qrShape(value: string): QrShape {
  const rows = genMatrix(value, 'H');
  const size = rows.length;
  const middle = (size - 1) / 2;
  const far = size - CORNER_SIZE;

  const isOn = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false;
    const inCorner =
      (x < CORNER_SIZE && y < CORNER_SIZE) ||
      (x >= far && y < CORNER_SIZE) ||
      (x < CORNER_SIZE && y >= far);
    const inMark = Math.abs(x - middle) <= MARK_REACH && Math.abs(y - middle) <= MARK_REACH;
    return !inCorner && !inMark && !!rows[y][x];
  };

  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isOn(x, y)) continue;
      const up = isOn(x, y - 1);
      const down = isOn(x, y + 1);
      const left = isOn(x - 1, y);
      const right = isOn(x + 1, y);
      // Round a corner only where nothing joins it.
      const tl = up || left ? 0 : 0.5;
      const tr = up || right ? 0 : 0.5;
      const br = down || right ? 0 : 0.5;
      const bl = down || left ? 0 : 0.5;
      path +=
        `M${x + tl} ${y}H${x + 1 - tr}Q${x + 1} ${y} ${x + 1} ${y + tr}` +
        `V${y + 1 - br}Q${x + 1} ${y + 1} ${x + 1 - br} ${y + 1}` +
        `H${x + bl}Q${x} ${y + 1} ${x} ${y + 1 - bl}V${y + tl}Q${x} ${y} ${x + tl} ${y}Z`;
    }
  }
  return { size, path };
}
