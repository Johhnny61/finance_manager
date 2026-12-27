/**
 * Карта файла:
 * - loadElqrLogoBadge — грузит /logo.png, обрезает прозрачные поля по альфа-каналу
 *   и собирает белый скруглённый PNG-бейдж для центра QR (module-level cache)
 * - loadElqrBadgeIcon — вырезает фирменную иконку из /elqr-logo.png для бейджа ELQR
 */

const LOGO_URL = `${import.meta.env.BASE_URL}logo.png`
const ELQR_LOGO_URL = `${import.meta.env.BASE_URL}elqr-logo.png`
const BADGE_SIZE = 512
const ELQR_ICON_SIZE = 256
const ALPHA_THRESHOLD = 10
const BADGE_PADDING_RATIO = 0.16

interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

let badgePromise: Promise<string | null> | null = null
let badgeIconPromise: Promise<string | null> | null = null

function loadImage(src: string, label = 'logo.png'): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`${label} не загрузился`))
    image.src = src
  })
}

async function fetchImageAsset(url: string, label: string): Promise<HTMLImageElement> {
  try {
    const response = await fetch(url, { cache: 'force-cache' })
    if (!response.ok) {
      throw new Error(`${label}: HTTP ${response.status}`)
    }
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    try {
      return await loadImage(objectUrl, label)
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    }
  } catch {
    // Фолбэк: прямое открытие картинки (например, если fetch запрещён политикой).
    return loadImage(url, label)
  }
}

function fetchLogoImage(): Promise<HTMLImageElement> {
  return fetchImageAsset(LOGO_URL, 'logo.png')
}

function findAlphaBounds(data: Uint8ClampedArray, width: number, height: number): Bounds | null {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4
    for (let x = 0; x < width; x += 1) {
      const alpha = data[rowOffset + x * 4 + 3] ?? 0
      if (alpha <= ALPHA_THRESHOLD) {
        continue
      }
      if (x < minX) {
        minX = x
      }
      if (x > maxX) {
        maxX = x
      }
      if (y < minY) {
        minY = y
      }
      if (y > maxY) {
        maxY = y
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null
  }

  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

function fillRoundedRect(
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
  context.fill()
}

const CUSTOM_LOGO_STORAGE_PREFIX = 'myfinance.elqr.customLogo:'

function customLogoKey(userId?: string | null): string {
  return `${CUSTOM_LOGO_STORAGE_PREFIX}${userId?.trim() || 'local'}`
}

export function readStoredCustomLogo(userId?: string | null): string | null {
  try {
    const value = window.localStorage.getItem(customLogoKey(userId))
    return value && value.startsWith('data:image/') ? value : null
  } catch {
    return null
  }
}

export function saveStoredCustomLogo(dataUrl: string | null, userId?: string | null): boolean {
  try {
    const key = customLogoKey(userId)
    if (!dataUrl) {
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, dataUrl)
    }
    return true
  } catch {
    return false
  }
}

const MAX_BADGE_DATA_URL_LENGTH = 950_000

function renderBadgeFromImage(image: HTMLImageElement): string | null {
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height
  if (!width || !height) {
    return null
  }

  const source = document.createElement('canvas')
  source.width = width
  source.height = height
  const sourceContext = source.getContext('2d')
  if (!sourceContext) {
    return null
  }
  sourceContext.drawImage(image, 0, 0)

  let bounds: Bounds | null = null
  try {
    const pixels = sourceContext.getImageData(0, 0, width, height)
    bounds = findAlphaBounds(pixels.data, width, height)
  } catch {
    // getImageData может быть запрещён (tainted canvas) — тогда используем весь логотип.
  }

  const crop = bounds ?? { x: 0, y: 0, width, height }

  const badge = document.createElement('canvas')
  badge.width = BADGE_SIZE
  badge.height = BADGE_SIZE
  const context = badge.getContext('2d')
  if (!context) {
    return null
  }

  context.clearRect(0, 0, BADGE_SIZE, BADGE_SIZE)
  context.fillStyle = '#ffffff'
  fillRoundedRect(context, 0, 0, BADGE_SIZE, BADGE_SIZE, BADGE_SIZE * 0.22)

  const padding = BADGE_SIZE * BADGE_PADDING_RATIO
  const available = BADGE_SIZE - padding * 2
  const scale = Math.min(available / crop.width, available / crop.height)
  const drawWidth = crop.width * scale
  const drawHeight = crop.height * scale
  const drawX = (BADGE_SIZE - drawWidth) / 2
  const drawY = (BADGE_SIZE - drawHeight) / 2

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(
    source,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  )

  const png = badge.toDataURL('image/png')
  if (png.length <= MAX_BADGE_DATA_URL_LENGTH) {
    return png
  }

  const webp = badge.toDataURL('image/webp', 0.88)
  if (webp.startsWith('data:image/webp;base64,') && webp.length <= MAX_BADGE_DATA_URL_LENGTH) {
    return webp
  }

  return badge.toDataURL('image/jpeg', 0.9)
}

async function buildLogoBadge(): Promise<string | null> {
  if (typeof document === 'undefined') {
    return null
  }

  const image = await fetchLogoImage()
  return renderBadgeFromImage(image)
}

export async function buildCustomLogoBadge(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await loadImage(objectUrl, file.name || 'logo')
    const dataUrl = renderBadgeFromImage(image)
    if (!dataUrl) {
      throw new Error('Не удалось обработать изображение')
    }
    return dataUrl
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
}

/** Возвращает dataURL готового логотипа-бейджа (своего или дефолтного) либо null. */
export function loadElqrLogoBadge(customLogoDataUrl?: string | null): Promise<string | null> {
  if (customLogoDataUrl) {
    return Promise.resolve(customLogoDataUrl)
  }
  if (!badgePromise) {
    badgePromise = buildLogoBadge().catch(() => null)
  }
  return badgePromise
}

function findFirstIconBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Bounds | null {
  // В elqr-logo.png слева расположена иконка, справа — текстовая часть ELQR.
  // Берём первую непрерывную группу колонок с непрозрачными пикселями.
  let minX = -1
  let maxX = -1
  for (let x = 0; x < width; x += 1) {
    let hasContent = false
    for (let y = 0; y < height; y += 1) {
      const alpha = data[(y * width + x) * 4 + 3] ?? 0
      if (alpha > ALPHA_THRESHOLD) {
        hasContent = true
        break
      }
    }
    if (hasContent) {
      if (minX < 0) {
        minX = x
      }
      maxX = x
    } else if (minX >= 0) {
      break
    }
  }

  if (minX < 0 || maxX < minX) {
    return null
  }

  let minY = height
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3] ?? 0
      if (alpha > ALPHA_THRESHOLD) {
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        break
      }
    }
  }

  if (maxY < minY) {
    return null
  }

  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

async function buildElqrBadgeIcon(): Promise<string | null> {
  if (typeof document === 'undefined') {
    return null
  }

  const image = await fetchImageAsset(ELQR_LOGO_URL, 'elqr-logo.png')
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height
  if (!width || !height) {
    return null
  }

  const source = document.createElement('canvas')
  source.width = width
  source.height = height
  const sourceContext = source.getContext('2d')
  if (!sourceContext) {
    return null
  }
  sourceContext.drawImage(image, 0, 0)

  let bounds: Bounds | null = null
  try {
    const pixels = sourceContext.getImageData(0, 0, width, height)
    bounds = findFirstIconBounds(pixels.data, width, height)
  } catch {
    // getImageData может быть запрещён (tainted canvas) — тогда используем весь логотип.
  }

  const crop = bounds ?? { x: 0, y: 0, width, height }
  const icon = document.createElement('canvas')
  icon.width = ELQR_ICON_SIZE
  icon.height = ELQR_ICON_SIZE
  const context = icon.getContext('2d')
  if (!context) {
    return null
  }

  context.clearRect(0, 0, ELQR_ICON_SIZE, ELQR_ICON_SIZE)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  const scale = Math.min(ELQR_ICON_SIZE / crop.width, ELQR_ICON_SIZE / crop.height)
  const drawWidth = crop.width * scale
  const drawHeight = crop.height * scale
  context.drawImage(
    source,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    (ELQR_ICON_SIZE - drawWidth) / 2,
    (ELQR_ICON_SIZE - drawHeight) / 2,
    drawWidth,
    drawHeight,
  )

  return icon.toDataURL('image/png')
}

/** Возвращает dataURL фирменной иконки ELQR из /elqr-logo.png или null. */
export function loadElqrBadgeIcon(): Promise<string | null> {
  if (!badgeIconPromise) {
    badgeIconPromise = buildElqrBadgeIcon().catch(() => null)
  }
  return badgeIconPromise
}
