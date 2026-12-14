import { useCallback, useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { Transaction, TransactionFilter } from '../model/types'
import { transactionService } from './transactionService'

interface UseTransactionsParams {
  year: number
  month: number
  filter: TransactionFilter
}

export function useTransactions({ year, month, filter }: UseTransactionsParams): {
  transactions: Transaction[]
  loading: boolean
} {
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const rows = await transactionService.list({ year, month, filter })
    setTransactions(rows)
    setLoading(false)
  }, [year, month, filter])

  useEffect(() => {
    void refresh()
    return subscribeFinanceChanges(() => {
      void refresh()
    })
  }, [refresh])

  return { transactions, loading }
}
