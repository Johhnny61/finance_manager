/**
 * Карта файла:
 * - in-memory сессия разблокировки (не переживает холодный старт)
 * - markAppHidden / evaluateAutoLock — таймер при сворачивании
 */

import type { AutoLockMode } from '../model/types'
import { notifyLockChanges } from './lockEvents'
import { readLockSettings } from './lockStorage'

let unlocked = false
let lastHiddenAt: number | null = null
let autoLockPaused = 0

/** Возвращает, разблокировано ли приложение в текущей сессии JS. */
export function isSessionUnlocked(): boolean {
  return unlocked
}

/** Помечает приложение как разблокированное до сворачивания/перезапуска. */
export function unlockSession(): void {
  unlocked = true
  notifyLockChanges()
}

/** Блокирует UI до PIN или биометрии. */
export function lockSession(): void {
  unlocked = false
  notifyLockChanges()
}

/**
 * На время Face ID / WebAuthn отключает автоблокировку:
 * системный диалог даёт visibility=hidden и иначе сразу снова запирает приложение.
 */
export function pauseAutoLock(): () => void {
  autoLockPaused += 1
  return () => {
    autoLockPaused = Math.max(0, autoLockPaused - 1)
    lastHiddenAt = null
  }
}

/** Запоминает момент ухода в фон. При режиме «сразу» блокирует немедленно. */
export function markAppHidden(): void {
  if (autoLockPaused > 0) {
    return
  }
  lastHiddenAt = Date.now()
  const settings = readLockSettings()
  if (settings.enabled && settings.autoLock === 'immediate' && unlocked) {
    unlocked = false
    notifyLockChanges()
  }
}

/** Переводит режим автоблокировки в миллисекунды. */
export function autoLockDelayMs(mode: AutoLockMode): number {
  if (mode === '1m') {
    return 60_000
  }
  if (mode === '5m') {
    return 300_000
  }
  return 0
}

/** При возврате из фона блокирует, если вышел таймер. */
export function evaluateAutoLock(): void {
  if (autoLockPaused > 0) {
    return
  }

  const settings = readLockSettings()
  if (!settings.enabled || !unlocked) {
    lastHiddenAt = null
    return
  }

  if (settings.autoLock === 'immediate') {
    unlocked = false
    lastHiddenAt = null
    notifyLockChanges()
    return
  }

  if (lastHiddenAt === null) {
    return
  }

  const elapsed = Date.now() - lastHiddenAt
  lastHiddenAt = null
  if (elapsed >= autoLockDelayMs(settings.autoLock)) {
    unlocked = false
    notifyLockChanges()
  }
}
