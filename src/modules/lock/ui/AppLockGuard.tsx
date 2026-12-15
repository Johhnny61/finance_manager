/**
 * Карта файла:
 * - AppLockGuard — непрозрачный оверлей блокировки над всеми маршрутами
 */

import { type ReactNode, useEffect, useState } from 'react'
import { useAppLock } from '../api/useAppLock'
import { LockScreen } from './LockScreen'

const LOCK_EXIT_MS = 300

interface AppLockGuardProps {
  children: ReactNode
}

/** Прячет приложение, пока не введён PIN или не пройдена биометрия. */
export function AppLockGuard({ children }: AppLockGuardProps) {
  const { locked, settings } = useAppLock()
  const [overlayMounted, setOverlayMounted] = useState(locked)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (locked) {
      setOverlayMounted(true)
      setClosing(false)
      return
    }
    if (!overlayMounted) {
      return
    }

    setClosing(true)
    const timer = window.setTimeout(() => {
      setOverlayMounted(false)
      setClosing(false)
    }, LOCK_EXIT_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [locked, overlayMounted])

  return (
    <>
      <div
        aria-hidden={locked}
        inert={locked}
        className={locked ? 'pointer-events-none select-none' : undefined}
      >
        {children}
      </div>
      {locked || overlayMounted ? (
        <LockScreen settings={settings} closing={closing && !locked} />
      ) : null}
    </>
  )
}
