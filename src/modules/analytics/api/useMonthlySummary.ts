import { useCallback, useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { MonthlySummary } from '../model/types'
import { analyticsService } from './analyticsService'

export function useMonthlySummary(year: number, month: number): {
  summary: MonthlySummary | null
  loading: boolean
} {
  const [summary, setSummary] = useState<MonthlySummary | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const next = await analyticsService.getMonthlySummary(year, month)
    setSummary(next)
    setLoading(false)
  }, [year, month])

  useEffect(() => {
    void refresh()
    return subscribeFinanceChanges(() => {
      void refresh()
    })
  }, [refresh])

  return { summary, loading }
}
