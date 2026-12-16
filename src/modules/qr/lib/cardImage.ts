/**
 * Карта файла:
 * - buildElqrCardBlob / buildElqrCardFile — чистый PNG 1080×1080: QR с логотипом на белом фоне
 * - shareElqrCard — Web Share API с файлом, иначе скачивание
 */

import QRCodeStyling from 'qr-code-styling'
import { loadElqrLogoBadge } from './logo'
import { createElqrQrOptions } from './qrTheme'

const CARD_SIZE = 1080
const QR_SIZE = 880
const QR_OFFSET = (CARD_SIZE - QR_SIZE) / 2
const CARD_FILENAME = 'elqr.png'

export interface ElqrCardImageOptions {
  link: string
}

export type ElqrShareResult = 'shared' | 'downloaded' | 'cancelled'

async function getQrPngBlob(link: string, logo: string | null): Promise<Blob> {
  const qr = new QRCodeStyling(createElqrQrOptions(link, logo, QR_SIZE))
  const rawData: unknown = await qr.getRawData('png')

  if (rawData instanceof Blob) {
    return rawData
  }
  if (rawData instanceof ArrayBuffer) {
    return new Blob([rawData], { type: 'image/png' })
  }
  if (ArrayBuffer.isView(rawData)) {
    const bytes = new Uint8Array(rawData.buffer, rawData.byteOffset, rawData.byteLength)
    return new Blob([bytes.slice()], { type: 'image/png' })
  }

  throw new Error('QR: не удалось получить PNG')
}

async function loadQrImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob)
    } catch {
      // Safari может не уметь createImageBitmap для некоторых PNG — идём через Image.
    }
  }

  const objectUrl = URL.createObjectURL(blob)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('QR PNG не декодировался'))
      image.src = objectUrl
    })
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error('Не удалось сохранить PNG-карточку'))
      }
    }, 'image/png')
  })
}

async function drawCard(qrImage: CanvasImageSource): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_SIZE
  canvas.height = CARD_SIZE
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Canvas 2D недоступен')
  }

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, CARD_SIZE, CARD_SIZE)
  context.drawImage(qrImage, QR_OFFSET, QR_OFFSET, QR_SIZE, QR_SIZE)

  return canvasToBlob(canvas)
}

export async function buildElqrCardBlob(options: ElqrCardImageOptions): Promise<Blob> {
  const logo = await loadElqrLogoBadge()
  const qrBlob = await getQrPngBlob(options.link, logo)
  const qrImage = await loadQrImage(qrBlob)

  try {
    return await drawCard(qrImage)
  } finally {
    if (typeof ImageBitmap !== 'undefined' && qrImage instanceof ImageBitmap) {
      qrImage.close()
    }
  }
}

export async function buildElqrCardFile(options: ElqrCardImageOptions): Promise<File> {
  const blob = await buildElqrCardBlob(options)
  return new File([blob], CARD_FILENAME, { type: 'image/png' })
}

function downloadBlob(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename
  anchor.rel = 'noopener'
  try {
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000)
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

/**
 * Пробует системный шаринг файла (iOS/Android), иначе скачивает PNG.
 * Отмена пользователем — это 'cancelled', а не ошибка.
 */
export async function shareElqrCard(options: ElqrCardImageOptions): Promise<ElqrShareResult> {
  const file = await buildElqrCardFile(options)

  const shareData: ShareData = {
    files: [file],
    title: 'QR для оплаты',
  }

  if (typeof navigator.share === 'function') {
    const canShare =
      typeof navigator.canShare === 'function' ? navigator.canShare(shareData) : true
    if (canShare) {
      try {
        await navigator.share(shareData)
        return 'shared'
      } catch (error) {
        if (isAbortError(error)) {
          return 'cancelled'
        }
      }
    }
  }

  downloadBlob(file, CARD_FILENAME)
  return 'downloaded'
}
