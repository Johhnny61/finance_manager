/**
 * Карта файла:
 * - AppLockGuard — непрозрачный оверлей блокировки над всеми маршрутами
 */

import type { ReactNode } from 'react'
import { useAppLock } from '../api/useAppLock'
import { LockScreen } from './LockScreen'

interface AppLockGuardProps {
  children: ReactNode
}

/** Прячет приложение, пока не введён PIN или не пройдена биометрия. */
export function AppLockGuard({ children }: AppLockGuardProps) {
  const { locked, settings } = useAppLock()

  return (
    <>
      <div
        aria-hidden={locked}
        inert={locked}
        className={locked ? 'pointer-events-none select-none' : undefined}
      >
        {children}
      </div>
      {locked ? <LockScreen settings={settings} /> : null}
    </>
  )
}
