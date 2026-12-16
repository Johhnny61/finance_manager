/**
 * Карта файла:
 * - compressImageFile — сжимает фото чека до maxSize (по умолчанию 1200px)
 *   и отдаёт base64 + data URL для превью и Gemini Vision
 */

export interface CompressedImage {
  base64: string
  mimeType: string
  dataUrl: string
}

interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

const MAX_FILE_BYTES = 25 * 1024 * 1024

async function decodeWithElement(file: File): Promise<DecodedImage> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('decode-failed'))
      image.src = objectUrl
    })

    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height
    return {
      source: image,
      width,
      height,
      release: () => URL.revokeObjectURL(objectUrl),
    }
  } catch {
    URL.revokeObjectURL(objectUrl)
    throw new Error('Не удалось прочитать изображение. Попробуйте другое фото.')
  }
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      }
    } catch {
      // Safari и некоторые форматы не поддерживают createImageBitmap — идём через <img>.
    }
  }

  return decodeWithElement(file)
}

export async function compressImageFile(
  file: File,
  maxSize = 1200,
): Promise<CompressedImage> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Выберите изображение чека (JPEG, PNG или WebP).')
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Фото слишком большое. Выберите файл до 25 МБ.')
  }

  const decoded = await decodeImage(file)

  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Не удалось определить размер изображения.')
    }

    const limit = Math.max(1, Math.round(maxSize))
    const scale = Math.min(1, limit / Math.max(decoded.width, decoded.height))
    const width = Math.max(1, Math.round(decoded.width * scale))
    const height = Math.max(1, Math.round(decoded.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Браузер не поддерживает обработку изображений.')
    }

    // Белый фон нужен, чтобы прозрачный PNG не стал чёрным в JPEG.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(decoded.source, 0, 0, width, height)

    const dataUrl = canvas.toDataURL('image/jpeg', 0.8)
    const commaIndex = dataUrl.indexOf(',')
    if (commaIndex < 0) {
      throw new Error('Не удалось подготовить фото чека.')
    }

    const base64 = dataUrl.slice(commaIndex + 1)
    if (!base64) {
      throw new Error('Не удалось подготовить фото чека.')
    }

    return {
      base64,
      mimeType: 'image/jpeg',
      dataUrl,
    }
  } finally {
    decoded.release()
  }
}
