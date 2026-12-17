import { useEffect } from 'react'

let lockCount = 0
let previousOverflow: string | null = null

/**
 * Блокирует прокрутку документа через overflow: hidden на body.
 * Использует ref-count, чтобы вложенные шторки не снимали блокировку раньше времени.
 */
export function useScrollLock(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) {
      return
    }

    lockCount += 1
    if (lockCount === 1) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }

    return () => {
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) {
        document.body.style.overflow = previousOverflow ?? ''
        previousOverflow = null
      }
    }
  }, [isOpen])
}
