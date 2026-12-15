import { useEffect, useState } from 'react'

export const SHEET_TRANSITION_MS = 300

/** Держит компонент в дереве, пока не завершится анимация закрытия. */
export function usePresence(open: boolean, duration = SHEET_TRANSITION_MS + 20): boolean {
  const [present, setPresent] = useState(open)

  useEffect(() => {
    if (open) {
      setPresent(true)
      return
    }

    const timer = window.setTimeout(() => {
      setPresent(false)
    }, duration)

    return () => {
      window.clearTimeout(timer)
    }
  }, [duration, open])

  return open || present
}
