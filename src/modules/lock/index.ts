/**
 * Карта файла:
 * - публичный API модуля локальной блокировки
 */

export { lockService } from './api/lockService'
export { useAppLock, useLockSettings } from './api/useAppLock'
export type { AutoLockMode, LockSettings } from './model/types'
export { AppLockGuard } from './ui/AppLockGuard'
export { LockScreen } from './ui/LockScreen'
export { SecuritySettings } from './ui/SecuritySettings'
