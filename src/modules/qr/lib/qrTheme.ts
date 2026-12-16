/**
 * Карта файла:
 * - createElqrQrOptions — единый стиль QR (H, rounded dots, extra-rounded corners, логотип)
 */

import type { Options } from 'qr-code-styling'

export const ELQR_QR_SIZE = 280

export function createElqrQrOptions(
  data: string,
  logoDataUrl: string | null,
  size: number = ELQR_QR_SIZE,
): Partial<Options> {
  return {
    type: 'canvas',
    width: size,
    height: size,
    data,
    margin: Math.max(4, Math.round(size * 0.028)),
    qrOptions: {
      errorCorrectionLevel: 'H',
    },
    image: logoDataUrl ?? undefined,
    imageOptions: {
      hideBackgroundDots: true,
      imageSize: 0.34,
      margin: Math.max(4, Math.round(size * 0.014)),
      crossOrigin: 'anonymous',
      saveAsBlob: false,
    },
    dotsOptions: {
      type: 'rounded',
      color: '#000000',
    },
    cornersSquareOptions: {
      type: 'extra-rounded',
      color: '#000000',
    },
    cornersDotOptions: {
      type: 'dot',
      color: '#000000',
    },
    backgroundOptions: {
      color: '#ffffff',
      round: 0,
    },
  }
}
