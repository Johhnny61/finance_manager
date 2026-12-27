/**
 * Карта файла:
 * - bytesToBase64 / base64ToBytes — кодирование соли и хэша
 * - randomBytes — криптостойкая соль
 * - hashPin — SHA-256(соль || PIN) через Web Crypto
 * - timingSafeEqual — сравнение хэшей без раннего выхода
 */

/** Кодирует байты в base64 для localStorage. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

/** Декодирует base64 обратно в байты. */
export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

/** Копирует байты в новый ArrayBuffer для Web Crypto. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

/** Генерирует криптостойкий массив случайных байт. */
export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

const PBKDF2_ITERATIONS = 100_000
const PBKDF2_KEY_BITS = 256

/** Считает PBKDF2-HMAC-SHA256 от соли и PIN (основной алгоритм). */
export async function hashPin(pin: string, salt: Uint8Array): Promise<string> {
  const pinBytes = new TextEncoder().encode(pin)
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(pinBytes),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_BITS,
  )
  return bytesToBase64(new Uint8Array(derived))
}

/** Устаревший однораундовый SHA-256 — используется только для миграции старых PIN. */
export async function hashPinLegacy(pin: string, salt: Uint8Array): Promise<string> {
  const pinBytes = new TextEncoder().encode(pin)
  const payload = new Uint8Array(salt.length + pinBytes.length)
  payload.set(salt)
  payload.set(pinBytes, salt.length)
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(payload))
  return bytesToBase64(new Uint8Array(digest))
}

/** Сравнивает две строки за постоянное время. */
export function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false
  }

  let diff = 0
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return diff === 0
}
