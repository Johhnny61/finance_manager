import { useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { Transaction, TransactionFilter } from '../model/types'
import { transactionService } from './transactionService'

interface UseTransactionsParams {
  year: number
  month: number
  filter: TransactionFilter
}

interface TransactionsState {
  key: string
  rows: Transaction[]
}

export function useTransactions({ year, month, filter }: UseTransactionsParams): {
  transactions: Transaction[]
  loading: boolean
} {
  const queryKey = `${year}-${month}-${filter}`
  const [state, setState] = useState<TransactionsState>({ key: '', rows: [] })

  useEffect(() => {
    let active = true
    let inFlight = false
    let pending = false

    const load = async () => {
      if (inFlight) {
        pending = true
        return
      }
      inFlight = true
      try {
        const rows = await transactionService.list({ year, month, filter })
        if (active) {
          setState({ key: queryKey, rows })
        }
      } catch {
        if (active) {
          setState({ key: queryKey, rows: [] })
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
  }, [filter, month, queryKey, year])

  const matches = state.key === queryKey
  return {
    transactions: matches ? state.rows : [],
    loading: !matches,
  }
}
