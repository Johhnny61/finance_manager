/**
 * Карта файла:
 * - buildElqrCardBlob / buildElqrCardFile — тёмная PNG-карточка 1080×1200:
 *   шапка «Мои финансы · QR для оплаты», белая подложка с QR, логотипом и бейджем ELQR
 * - shareElqrCard — Web Share API с файлом, иначе скачивание
 */

import QRCodeStyling from 'qr-code-styling'
import { loadElqrBadgeIcon, loadElqrLogoBadge } from './logo'
import { createElqrQrOptions } from './qrTheme'

const CARD_WIDTH = 1080
const CARD_HEIGHT = 1200
const CARD_FILENAME = 'elqr.png'
const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif'

const PANEL_X = 140
const PANEL_Y = 176
const PANEL_WIDTH = 800
const PANEL_HEIGHT = 896
const PANEL_RADIUS = 64
const QR_SIZE = 680
const QR_OFFSET_X = PANEL_X + (PANEL_WIDTH - QR_SIZE) / 2
const QR_OFFSET_Y = PANEL_Y + 60

export interface ElqrCardImageOptions {
  link: string
  customLogo?: string | null
}

export type ElqrShareResult = 'shared' | 'downloaded' | 'cancelled'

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

function loadDataUrlImage(dataUrl: string | null): Promise<HTMLImageElement | null> {
  if (!dataUrl) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = dataUrl
  })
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

function drawFallbackElqrIcon(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  const gradient = context.createLinearGradient(x, y, x + size, y + size)
  gradient.addColorStop(0, '#8b5cf6')
  gradient.addColorStop(1, '#2dd4bf')
  context.save()
  context.fillStyle = gradient
  roundRectPath(context, x, y, size, size, size * 0.25)
  context.fill()

  const cell = size * 0.208
  const offset = size * 0.25
  context.fillStyle = '#ffffff'
  context.globalAlpha = 0.9
  roundRectPath(context, x + offset, y + offset, cell, cell, size * 0.05)
  context.fill()
  roundRectPath(context, x + size - offset - cell, y + offset, cell, cell, size * 0.05)
  context.fill()
  roundRectPath(context, x + offset, y + size - offset - cell, cell, cell, size * 0.05)
  context.fill()

  context.globalAlpha = 1
  context.fillStyle = '#111827'
  roundRectPath(
    context,
    x + size * 0.563,
    y + size * 0.563,
    size * 0.167,
    size * 0.167,
    size * 0.04,
  )
  context.fill()
  context.restore()
}

function drawElqrBadge(
  context: CanvasRenderingContext2D,
  badgeIcon: HTMLImageElement | null,
): void {
  const text = 'ELQR'
  const fontSize = 42
  const iconSize = 60
  const gap = 16
  const paddingX = 38
  const pillHeight = 96

  context.save()
  context.font = `700 ${fontSize}px ${FONT_STACK}`
  const textWidth = context.measureText(text).width
  const pillWidth = paddingX * 2 + iconSize + gap + textWidth
  const pillX = (CARD_WIDTH - pillWidth) / 2
  const pillY = QR_OFFSET_Y + QR_SIZE + 20

  context.fillStyle = '#f4f4f5'
  roundRectPath(context, pillX, pillY, pillWidth, pillHeight, pillHeight / 2)
  context.fill()
  context.strokeStyle = '#e4e4e7'
  context.lineWidth = 2
  context.stroke()

  const iconX = pillX + paddingX
  const iconY = pillY + (pillHeight - iconSize) / 2
  if (badgeIcon) {
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(badgeIcon, iconX, iconY, iconSize, iconSize)
  } else {
    drawFallbackElqrIcon(context, iconX, iconY, iconSize)
  }

  context.fillStyle = '#111827'
  context.font = `700 ${fontSize}px ${FONT_STACK}`
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.fillText(text, iconX + iconSize + gap, pillY + pillHeight / 2 + 2)
  context.restore()
}

async function drawCard(
  qrImage: CanvasImageSource,
  badgeIcon: HTMLImageElement | null,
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

  const glow = context.createRadialGradient(CARD_WIDTH / 2, 110, 40, CARD_WIDTH / 2, 110, 760)
  glow.addColorStop(0, 'rgba(82, 82, 91, 0.5)')
  glow.addColorStop(0.55, 'rgba(24, 24, 27, 0.22)')
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, CARD_WIDTH, 920)

  context.textAlign = 'left'
  context.textBaseline = 'alphabetic'
  context.fillStyle = '#fafafa'
  context.font = `700 42px ${FONT_STACK}`
  context.fillText('Мои финансы', 84, 116)

  context.textAlign = 'right'
  context.fillStyle = '#71717a'
  context.font = `500 24px ${FONT_STACK}`
  context.fillText('QR для оплаты', CARD_WIDTH - 84, 112)

  context.save()
  context.shadowColor = 'rgba(0, 0, 0, 0.55)'
  context.shadowBlur = 70
  context.shadowOffsetY = 26
  context.fillStyle = '#ffffff'
  roundRectPath(
    context,
    PANEL_X,
    PANEL_Y,
    PANEL_WIDTH,
    PANEL_HEIGHT,
    PANEL_RADIUS,
  )
  context.fill()
  context.restore()

  context.drawImage(qrImage, QR_OFFSET_X, QR_OFFSET_Y, QR_SIZE, QR_SIZE)

  drawElqrBadge(context, badgeIcon)

  return canvasToBlob(canvas)
}

export async function buildElqrCardBlob(options: ElqrCardImageOptions): Promise<Blob> {
  const [logo, badgeIconDataUrl] = await Promise.all([
    loadElqrLogoBadge(options.customLogo),
    loadElqrBadgeIcon(),
  ])
  const [qrBlob, badgeIcon] = await Promise.all([
    getQrPngBlob(options.link, logo),
    loadDataUrlImage(badgeIconDataUrl),
  ])
  const qrImage = await loadQrImage(qrBlob)

  try {
    return await drawCard(qrImage, badgeIcon)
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
