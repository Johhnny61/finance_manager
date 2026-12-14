/**
 * Карта файла:
 * - defaultSettings — выключенная защита
 * - readLockSettings / writeLockSettings — persist в localStorage
 * - clearLockSettings — сброс PIN и WebAuthn при выходе
 */

import { notifyLockChanges } from './lockEvents'
import type { LockSettings } from '../model/types'

const STORAGE_KEY = 'finance.lock.settings'

const defaultSettings: LockSettings = {
  enabled: false,
  pinSalt: '',
  pinHash: '',
  biometricEnabled: false,
  webauthnCredentialId: null,
  webauthnUserId: null,
  autoLock: 'immediate',
}

/** Проверяет форму сохранённых настроек без доверия к JSON. */
function isLockSettings(value: unknown): value is LockSettings {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const row = value as Record<string, unknown>
  const autoLock = row.autoLock
  const autoLockValid = autoLock === 'immediate' || autoLock === '1m' || autoLock === '5m'

  return (
    typeof row.enabled === 'boolean' &&
    typeof row.pinSalt === 'string' &&
    typeof row.pinHash === 'string' &&
    typeof row.biometricEnabled === 'boolean' &&
    (row.webauthnCredentialId === null || typeof row.webauthnCredentialId === 'string') &&
    (row.webauthnUserId === null || typeof row.webauthnUserId === 'string') &&
    autoLockValid
  )
}

/** Читает настройки блокировки или возвращает безопасный дефолт. */
export function readLockSettings(): LockSettings {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    return { ...defaultSettings }
  }

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isLockSettings(parsed)) {
      return { ...defaultSettings }
    }
    return parsed
  } catch {
    return { ...defaultSettings }
  }
}

/** Сохраняет настройки. PIN в открытом виде никогда не записывается. */
export function writeLockSettings(settings: LockSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  notifyLockChanges()
}

/** Полностью удаляет локальную защиту. */
export function clearLockSettings(): void {
  localStorage.removeItem(STORAGE_KEY)
  notifyLockChanges()
}
