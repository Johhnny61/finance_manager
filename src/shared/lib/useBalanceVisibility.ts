/**
 * Карта файла:
 * - useBalanceVisibility — маскировка сумм баланса с сохранением в localStorage
 *   (ключ finance_hide_balance) и тактильным откликом при переключении
 */

import { useCallback, useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'

export const BALANCE_VISIBILITY_STORAGE_KEY = 'finance_hide_balance'

function readInitialHidden(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.localStorage.getItem(BALANCE_VISIBILITY_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function persistHidden(hidden: boolean): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(BALANCE_VISIBILITY_STORAGE_KEY, hidden ? '1' : '0')
  } catch {
    // localStorage может быть недоступен в приватном режиме.
  }
}

export interface BalanceVisibility {
  hidden: boolean
  toggle: () => void
  setHidden: (next: boolean) => void
}

export function useBalanceVisibility(): BalanceVisibility {
  const [hidden, setHiddenState] = useState<boolean>(readInitialHidden)

  const setHidden = useCallback((next: boolean) => {
    setHiddenState(next)
    persistHidden(next)
  }, [])

  const toggle = useCallback(() => {
    triggerHaptic('light')
    setHiddenState((current) => {
      const next = !current
      persistHidden(next)
      return next
    })
  }, [])

  return { hidden, toggle, setHidden }
}
