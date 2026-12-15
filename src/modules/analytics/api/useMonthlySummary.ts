import { useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { MonthlySummary } from '../model/types'
import { analyticsService } from './analyticsService'

interface SummaryState {
  key: string
  summary: MonthlySummary | null
}

export function useMonthlySummary(year: number, month: number): {
  summary: MonthlySummary | null
  loading: boolean
} {
  const queryKey = `${year}-${month}`
  const [state, setState] = useState<SummaryState>({ key: '', summary: null })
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
        const next = await analyticsService.getMonthlySummary(year, month)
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
  }, [month, queryKey, year])

  const matches = state.key === queryKey
  return {
    summary: matches ? state.summary : null,
    loading: loading || !matches,
  }
}
