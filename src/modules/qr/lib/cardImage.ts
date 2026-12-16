/**
 * Карта файла:
 * - buildElqrCardBlob / buildElqrCardFile — красивая PNG-карточка 1080×1280 с QR, суммой и брендом
 * - shareElqrCard — Web Share API с файлом, иначе скачивание
 * - buildElqrShareText — текст для шаринга
 */

import QRCodeStyling from 'qr-code-styling'
import { loadElqrLogoBadge } from './logo'
import { createElqrQrOptions } from './qrTheme'

const CARD_WIDTH = 1080
const CARD_HEIGHT = 1280
const CARD_FILENAME = 'elqr.png'
const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif'
const AMOUNT_FORMATTER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export interface ElqrCardImageOptions {
  link: string
  amount?: number
  comment?: string
}

export type ElqrShareResult = 'shared' | 'downloaded' | 'cancelled'

export function buildElqrShareText(options: ElqrCardImageOptions): string {
  const parts: string[] = []
  if (typeof options.amount === 'number' && Number.isFinite(options.amount) && options.amount > 0) {
    parts.push(`QR на ${formatCardAmount(options.amount)}`)
  } else {
    parts.push('Мой QR для оплаты')
  }
  const comment = options.comment?.trim()
  if (comment) {
    parts.push(comment)
  }
  return parts.join(' · ')
}

function formatCardAmount(amount: number): string {
  return `${AMOUNT_FORMATTER.format(amount)} сом`
}

function roundRectPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2)
  context.beginPath()
  context.moveTo(x + r, y)
  context.lineTo(x + width - r, y)
  context.arcTo(x + width, y, x + width, y + r, r)
  context.lineTo(x + width, y + height - r)
  context.arcTo(x + width, y + height, x + width - r, y + height, r)
  context.lineTo(x + r, y + height)
  context.arcTo(x, y + height, x, y + height - r, r)
  context.lineTo(x, y + r)
  context.arcTo(x, y, x + r, y, r)
  context.closePath()
}

async function getQrPngBlob(link: string, logo: string | null): Promise<Blob> {
  const qr = new QRCodeStyling(createElqrQrOptions(link, logo, 760))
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

function fitText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (context.measureText(text).width <= maxWidth) {
    return text
  }
  const characters = Array.from(text)
  while (characters.length > 0 && context.measureText(`${characters.join('')}…`).width > maxWidth) {
    characters.pop()
  }
  return `${characters.join('')}…`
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

async function drawCard(
  qrImage: CanvasImageSource,
  options: ElqrCardImageOptions,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Canvas 2D недоступен')
  }

  context.fillStyle = '#000000'
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  const glow = context.createRadialGradient(CARD_WIDTH / 2, 120, 40, CARD_WIDTH / 2, 120, 780)
  glow.addColorStop(0, 'rgba(82, 82, 91, 0.5)')
  glow.addColorStop(0.55, 'rgba(24, 24, 27, 0.22)')
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, CARD_WIDTH, 940)

  context.textAlign = 'left'
  context.textBaseline = 'alphabetic'
  context.fillStyle = '#fafafa'
  context.font = `700 42px ${FONT_STACK}`
  context.fillText('Мои финансы', 84, 126)

  context.textAlign = 'right'
  context.fillStyle = '#71717a'
  context.font = `500 25px ${FONT_STACK}`
  context.fillText('QR для оплаты', CARD_WIDTH - 84, 122)

  const panelX = 140
  const panelY = 190
  const panelSize = 800
  context.save()
  context.shadowColor = 'rgba(0, 0, 0, 0.55)'
  context.shadowBlur = 70
  context.shadowOffsetY = 26
  context.fillStyle = '#ffffff'
  roundRectPath(context, panelX, panelY, panelSize, panelSize, 72)
  context.fill()
  context.restore()

  const qrSize = 680
  context.drawImage(qrImage, panelX + 60, panelY + 60, qrSize, qrSize)

  const hasAmount =
    typeof options.amount === 'number' && Number.isFinite(options.amount) && options.amount > 0
  const comment = options.comment?.trim() ?? ''

  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'

  if (hasAmount && options.amount !== undefined) {
    context.fillStyle = '#fafafa'
    context.font = `800 78px ${FONT_STACK}`
    context.fillText(
      fitText(context, formatCardAmount(options.amount), 920),
      CARD_WIDTH / 2,
      1128,
    )
  } else {
    context.fillStyle = '#fafafa'
    context.font = `800 62px ${FONT_STACK}`
    context.fillText('Свободная сумма', CARD_WIDTH / 2, 1116)
  }

  if (comment) {
    context.fillStyle = '#a1a1aa'
    context.font = `500 36px ${FONT_STACK}`
    context.fillText(fitText(context, `«${comment}»`, 880), CARD_WIDTH / 2, 1182)
  } else if (!hasAmount) {
    context.fillStyle = '#a1a1aa'
    context.font = `500 34px ${FONT_STACK}`
    context.fillText('Плательщик введёт сумму сам', CARD_WIDTH / 2, 1182)
  }

  context.fillStyle = '#52525b'
  context.font = `500 25px ${FONT_STACK}`
  context.fillText('Мои финансы · оплата по QR', CARD_WIDTH / 2, 1238)

  return canvasToBlob(canvas)
}

export async function buildElqrCardBlob(options: ElqrCardImageOptions): Promise<Blob> {
  const logo = await loadElqrLogoBadge()
  const qrBlob = await getQrPngBlob(options.link, logo)
  const qrImage = await loadQrImage(qrBlob)

  try {
    return await drawCard(qrImage, options)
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
    text: buildElqrShareText(options),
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
