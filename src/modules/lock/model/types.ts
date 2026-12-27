/**
 * Карта файла:
 * - AutoLockMode — таймер автоблокировки
 * - LockSettings — локальные настройки защиты (без открытого PIN)
 * - PinChallengeMode — режимы ввода PIN
 */

export type AutoLockMode = 'immediate' | '1m' | '5m'
export type PinHashAlgorithm = 'sha256' | 'pbkdf2'

export interface LockSettings {
  enabled: boolean
  pinSalt: string
  pinHash: string
  pinAlgorithm?: PinHashAlgorithm
  failedAttempts?: number
  lockoutUntil?: number | null
  biometricEnabled: boolean
  webauthnCredentialId: string | null
  webauthnUserId: string | null
  autoLock: AutoLockMode
}

export type PinChallengeMode = 'unlock' | 'create' | 'confirm' | 'verify'
