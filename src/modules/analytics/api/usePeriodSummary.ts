import { useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { DbBankId } from '@/shared/model/database'
import type { PeriodSummary } from '../model/types'
import { analyticsService } from './analyticsService'

interface PeriodSummaryState {
  key: string
  summary: PeriodSummary | null
}

export function usePeriodSummary(
  from: string,
  to: string,
  bank: DbBankId | 'all' = 'all',
): {
  summary: PeriodSummary | null
  loading: boolean
} {
  const queryKey = `${from}..${to}..${bank}`
  const [state, setState] = useState<PeriodSummaryState>({ key: '', summary: null })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let inFlight = false
    let pending = false

    setLoading(true)

    const load = async () => {
      if (inFlight) {
        pending = true
        return
      }
      inFlight = true
      try {
        const next = await analyticsService.getPeriodSummary({ from, to, bank })
        if (active) {
          setState({ key: queryKey, summary: next })
          setLoading(false)
        }
      } catch {
        if (active) {
          setState({ key: queryKey, summary: null })
          setLoading(false)
        }
      } finally {
        inFlight = false
        if (pending && active) {
          pending = false
          void load()
        }
      }
    }

    void load()
    const unsubscribe = subscribeFinanceChanges(() => {
      void load()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [bank, from, queryKey, to])

  const matches = state.key === queryKey
  // Пока грузится новый период/банк, отдаём последнюю сводку — компоненты
  // остаются смонтированными и плавно прокручивают цифры к новым значениям.
  return {
    summary: state.summary,
    loading: loading || !matches,
  }
}
