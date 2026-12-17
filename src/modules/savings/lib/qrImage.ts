/**
 * Карта файла:
 * - buildSavingsQrFile — белая PNG-картинка ~800px с QR, quiet zone,
 *   опциональным названием копилки и суммой
 * - shareQrFile / downloadQrFile / isIosDevice — сохранение через Web Share,
 *   скачивание `<a download="qr.png">` или ручное сохранение на iOS
 */

import QRCodeStyling from 'qr-code-styling'

export interface SavingsQrImageOptions {
  link: string
  title?: string | null
  amount?: number | null
}

const CANVAS_WIDTH = 800
const QR_SIZE = 640
const QUIET_ZONE = (CANVAS_WIDTH - QR_SIZE) / 2
const TITLE_HEIGHT = 110
const AMOUNT_HEIGHT = 100
const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif'
const QR_FILENAME = 'qr.png'

function formatQrAmount(amount: number): string {
  const formatted = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 2,
  }).format(amount)
  return `${formatted} сом`
}

function getQrPngBlob(link: string): Promise<Blob> {
  const qr = new QRCodeStyling({
    width: QR_SIZE,
    height: QR_SIZE,
    type: 'canvas',
    data: link,
    margin: 0,
    qrOptions: { errorCorrectionLevel: 'M' },
    dotsOptions: { color: '#18181b', type: 'rounded' },
    cornersSquareOptions: { color: '#18181b', type: 'extra-rounded' },
    cornersDotOptions: { color: '#18181b' },
    backgroundOptions: { color: '#ffffff' },
  })

  return qr.getRawData('png').then((rawData: unknown) => {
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
  })
}

async function loadQrImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob)
    } catch {
      // Safari может не уметь createImageBitmap для PNG — идём через Image.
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

function fitText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string,
): string {
  context.font = font
  if (context.measureText(text).width <= maxWidth) {
    return text
  }
  let cut = text
  while (cut.length > 1 && context.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1)
  }
  return `${cut.trim()}…`
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error('Не удалось сохранить QR в PNG'))
      }
    }, 'image/png')
  })
}

async function renderQrCanvas(options: SavingsQrImageOptions): Promise<HTMLCanvasElement> {
  const title = options.title?.trim() ?? ''
  const amount =
    typeof options.amount === 'number' && Number.isFinite(options.amount) && options.amount > 0
      ? options.amount
      : null
  const hasTitle = title.length > 0
  const headerHeight = hasTitle ? TITLE_HEIGHT : 0
  const footerHeight = amount !== null ? AMOUNT_HEIGHT : 0
  const canvasHeight = headerHeight + CANVAS_WIDTH + footerHeight

  const qrImage = await loadQrImage(await getQrPngBlob(options.link))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = CANVAS_WIDTH
    canvas.height = canvasHeight
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Canvas 2D недоступен')
    }

    // Белый фон = quiet zone вокруг QR (80px с каждой стороны).
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, CANVAS_WIDTH, canvasHeight)

    context.textAlign = 'center'
    context.textBaseline = 'middle'
    if (hasTitle) {
      const titleFont = `600 34px ${FONT_STACK}`
      const fitted = fitText(context, title, CANVAS_WIDTH - 80, titleFont)
      context.font = titleFont
      context.fillStyle = '#18181b'
      context.fillText(fitted, CANVAS_WIDTH / 2, headerHeight / 2)
    }

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(qrImage, QUIET_ZONE, headerHeight + QUIET_ZONE, QR_SIZE, QR_SIZE)

    if (amount !== null) {
      const amountFont = `700 44px ${FONT_STACK}`
      context.font = amountFont
      context.fillStyle = '#18181b'
      context.fillText(
        formatQrAmount(amount),
        CANVAS_WIDTH / 2,
        headerHeight + CANVAS_WIDTH + footerHeight / 2,
      )
    }

    return canvas
  } finally {
    if (typeof ImageBitmap !== 'undefined' && qrImage instanceof ImageBitmap) {
      qrImage.close()
    }
  }
}

export async function buildSavingsQrBlob(options: SavingsQrImageOptions): Promise<Blob> {
  const canvas = await renderQrCanvas(options)
  return canvasToBlob(canvas)
}

export async function buildSavingsQrFile(options: SavingsQrImageOptions): Promise<File> {
  const blob = await buildSavingsQrBlob(options)
  return new File([blob], QR_FILENAME, { type: 'image/png' })
}

export function downloadQrFile(file: File, filename = QR_FILENAME): void {
  const objectUrl = URL.createObjectURL(file)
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

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') {
    return false
  }
  const ua = navigator.userAgent ?? ''
  const iPhoneOrIPad = /iPhone|iPad|iPod/i.test(ua)
  const iPadDesktopMode =
    /Macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1
  return iPhoneOrIPad || iPadDesktopMode
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

export type ShareQrResult = 'shared' | 'cancelled' | 'unsupported'

/** Пробует системный шаринг файла (iOS/Android), не бросает исключение. */
export async function tryShareQrFile(file: File, title: string): Promise<ShareQrResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported'
  }
  const shareData: ShareData = {
    files: [file],
    title,
  }
  if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) {
    return 'unsupported'
  }
  try {
    await navigator.share(shareData)
    return 'shared'
  } catch (error) {
    return isAbortError(error) ? 'cancelled' : 'unsupported'
  }
}
