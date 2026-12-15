/**
 * Карта файла:
 * - isBiometricSupported — Face ID / Touch ID только на мобильных устройствах
 * - registerPlatformCredential — navigator.credentials.create
 * - assertPlatformCredential — navigator.credentials.get
 */

import { base64ToBytes, bytesToBase64, randomBytes } from './pinCrypto'

/** Копирует байты в новый ArrayBuffer для WebAuthn BufferSource. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

/** Отличает телефон/планшет от компьютера, где биометрия не нужна. */
function isMobilePlatform(): boolean {
  const userAgent = navigator.userAgent
  if (/Android|iPhone|iPad|iPod/i.test(userAgent)) {
    return true
  }
  return /Macintosh/.test(userAgent) && navigator.maxTouchPoints > 1
}

/** Проверяет, что браузер умеет платформенный аутентификатор. */
async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (!window.PublicKeyCredential) {
    return false
  }

  if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
    return false
  }

  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

/** Биометрия доступна только на мобильном устройстве с Face ID / Touch ID. */
export async function isBiometricSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || !isMobilePlatform()) {
    return false
  }
  return isPlatformAuthenticatorAvailable()
}

interface RegisteredCredential {
  credentialId: string
  userId: string
}

/** Регистрирует локальный Face ID / Touch ID без отправки биометрии на сервер. */
export async function registerPlatformCredential(existingUserId: string | null): Promise<RegisteredCredential> {
  const userId = existingUserId ? base64ToBytes(existingUserId) : randomBytes(16)
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: toArrayBuffer(randomBytes(32)),
      rp: {
        name: 'Мои финансы',
        id: window.location.hostname,
      },
      user: {
        id: toArrayBuffer(userId),
        name: 'local-owner',
        displayName: 'Владелец',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  })

  if (!credential || credential.type !== 'public-key') {
    throw new Error('Не удалось включить Face ID / Touch ID')
  }

  const publicKey = credential as PublicKeyCredential
  return {
    credentialId: bytesToBase64(new Uint8Array(publicKey.rawId)),
    userId: bytesToBase64(userId),
  }
}

/** Запрашивает локальную биометрию по сохранённому credentialId. */
export async function assertPlatformCredential(credentialId: string): Promise<boolean> {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: toArrayBuffer(randomBytes(32)),
      rpId: window.location.hostname,
      allowCredentials: [
        {
          type: 'public-key',
          id: toArrayBuffer(base64ToBytes(credentialId)),
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  })

  return Boolean(assertion && assertion.type === 'public-key')
}
