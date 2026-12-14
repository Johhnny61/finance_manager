/**
 * Карта файла:
 * - useLockSettings — актуальные настройки защиты
 * - useAppLock — подписка на настройки и статус блокировки
 */

import { useCallback, useEffect, useState } from 'react'
import { subscribeLockChanges } from './lockEvents'
import { lockService } from './lockService'
import type { LockSettings } from '../model/types'

interface AppLockState {
  locked: boolean
  settings: LockSettings
}

/** Подписывает экран настроек на изменения PIN и биометрии. */
export function useLockSettings(): LockSettings {
  const [settings, setSettings] = useState<LockSettings>(() => lockService.getSettings())

  useEffect(() => {
    return subscribeLockChanges(() => {
      setSettings(lockService.getSettings())
    })
  }, [])

  return settings
}

/** Возвращает, нужно ли показывать LockScreen, и актуальные настройки. */
export function useAppLock(): AppLockState {
  const settings = useLockSettings()
  const [locked, setLocked] = useState(() => lockService.shouldLock())

  const refresh = useCallback(() => {
    setLocked(lockService.shouldLock())
  }, [])

  useEffect(() => {
    return subscribeLockChanges(refresh)
  }, [refresh])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        lockService.onAppHidden()
        return
      }
      if (document.visibilityState === 'visible') {
        lockService.onAppVisible()
      }
    }

    const onPageHide = () => {
      lockService.onAppHidden()
    }

    const onPageShow = () => {
      lockService.onAppVisible()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])

  return { locked, settings }
}
