/** Brand colours for the card. The dots stay black: ours are too pale to scan as dots. */
export const QR_COLORS = {
  yellow: '#FFC508',
  white: '#FFFFFF',
  green: '#76B101',
  lightGreen: '#EDFFAC',
  lightYellow: '#FFECC3',
} as const;
export type QrColor = keyof typeof QR_COLORS;
