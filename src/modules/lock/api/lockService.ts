/**
 * Карта файла:
 * - lockService — единственная точка входа модуля: PIN, биометрия, выход
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import { evaluateAutoLock, isSessionUnlocked, markAppHidden, pauseAutoLock, unlockSession } from './lockSession'
import { clearLockSettings, readLockSettings, writeLockSettings } from './lockStorage'
import { base64ToBytes, bytesToBase64, hashPin, randomBytes, timingSafeEqual } from './pinCrypto'
import { assertPlatformCredential, isBiometricSupported, registerPlatformCredential } from './webauthn'
import type { AutoLockMode, LockSettings } from '../model/types'

/** Проверяет, что PIN — ровно 4 цифры. */
function assertFourDigitPin(pin: string): void {
  if (!/^\d{4}$/.test(pin)) {
    throw new Error('PIN должен состоять из 4 цифр')
  }
}

export const lockService = {
  /** Возвращает текущие настройки защиты. */
  getSettings(): LockSettings {
    return readLockSettings()
  },

  /** Нужно ли показывать экран блокировки поверх приложения. */
  shouldLock(): boolean {
    const settings = readLockSettings()
    if (!settings.enabled || settings.pinHash.length === 0) {
      return false
    }
    return !isSessionUnlocked()
  },

  /** Повторно включает защиту, если PIN уже сохранён. */
  reenable(): void {
    const current = readLockSettings()
    if (current.pinHash.length === 0) {
      throw new Error('Сначала установите PIN')
    }
    writeLockSettings({ ...current, enabled: true })
    unlockSession()
  },

  /** Включает защиту и сохраняет только хэш PIN с солью. */
  async enableWithPin(pin: string): Promise<void> {
    assertFourDigitPin(pin)
    const salt = randomBytes(16)
    const pinHash = await hashPin(pin, salt)
    const current = readLockSettings()
    writeLockSettings({
      ...current,
      enabled: true,
      pinSalt: bytesToBase64(salt),
      pinHash,
    })
    unlockSession()
  },

  /** Меняет PIN после проверки текущего кода. */
  async changePin(currentPin: string, nextPin: string): Promise<void> {
    const valid = await lockService.verifyPin(currentPin)
    if (!valid) {
      throw new Error('Неверный текущий PIN')
    }
    await lockService.enableWithPin(nextPin)
  },

  /** Сверяет введённый PIN с SHA-256 хэшем. */
  async verifyPin(pin: string): Promise<boolean> {
    const settings = readLockSettings()
    if (settings.pinHash.length === 0 || settings.pinSalt.length === 0) {
      return false
    }
    if (!/^\d{4}$/.test(pin)) {
      return false
    }
    const computed = await hashPin(pin, base64ToBytes(settings.pinSalt))
    return timingSafeEqual(computed, settings.pinHash)
  },

  /** Разблокирует приложение PIN-кодом. */
  async unlockWithPin(pin: string): Promise<boolean> {
    const valid = await lockService.verifyPin(pin)
    if (valid) {
      unlockSession()
    }
    return valid
  },

  /** Выключает защиту после успешной проверки PIN. */
  async disable(pin: string): Promise<void> {
    const valid = await lockService.verifyPin(pin)
    if (!valid) {
      throw new Error('Неверный PIN')
    }
    const current = readLockSettings()
    writeLockSettings({
      ...current,
      enabled: false,
      biometricEnabled: false,
    })
    unlockSession()
  },

  /** Сохраняет таймер автоблокировки. */
  setAutoLock(autoLock: AutoLockMode): void {
    writeLockSettings({ ...readLockSettings(), autoLock })
  },

  /** Сообщает, есть ли на устройстве Face ID / Touch ID. */
  isBiometricAvailable(): Promise<boolean> {
    return isBiometricSupported()
  },

  /** Включает Face ID / Touch ID через WebAuthn platform authenticator. */
  async enableBiometric(): Promise<void> {
    const available = await isBiometricSupported()
    if (!available) {
      throw new Error('Face ID / Touch ID недоступны на этом устройстве')
    }

    const resume = pauseAutoLock()
    try {
      const current = readLockSettings()
      const registered = await registerPlatformCredential(current.webauthnUserId)
      writeLockSettings({
        ...current,
        biometricEnabled: true,
        webauthnCredentialId: registered.credentialId,
        webauthnUserId: registered.userId,
      })
    } finally {
      resume()
    }
  },

  /** Выключает вход по биометрии, не удаляя PIN. */
  disableBiometric(): void {
    writeLockSettings({
      ...readLockSettings(),
      biometricEnabled: false,
    })
  },

  /** Запрашивает системный Face ID / Touch ID и разблокирует при успехе. */
  async unlockWithBiometric(): Promise<boolean> {
    const settings = readLockSettings()
    if (!settings.biometricEnabled || !settings.webauthnCredentialId) {
      return false
    }

    const resume = pauseAutoLock()
    try {
      const ok = await assertPlatformCredential(settings.webauthnCredentialId)
      if (ok) {
        unlockSession()
      }
      return ok
    } catch {
      return false
    } finally {
      resume()
    }
  },

  /** Сбрасывает локальный PIN и сессию Supabase, если пользователь забыл код. */
  async logout(): Promise<void> {
    clearLockSettings()
    unlockSession()
    if (isSupabaseConfigured()) {
      try {
        await getSupabaseClient().auth.signOut()
      } catch {
        return
      }
    }
  },

  /** Фиксирует сворачивание вкладки/PWA. */
  onAppHidden(): void {
    markAppHidden()
  },

  /** Проверяет таймер при возврате на передний план. */
  onAppVisible(): void {
    evaluateAutoLock()
  },
}
