declare module 'react-native-qrcode-svg/src/genMatrix' {
  export default function genMatrix(
    value: string,
    errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H',
  ): number[][];
}
