import { useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { Transaction } from '../model/types'
import { transactionService } from './transactionService'

function sortByOccurredDesc(rows: Transaction[]): Transaction[] {
  return rows.toSorted(
    (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
  )
}

/**
 * Полный журнал операций (без ограничения по месяцу) с обновлением по событиям
 * финансовых изменений. Нужен для истории, балансов по банкам и ленты операций.
 */
export function useTransactionJournal(): {
  transactions: Transaction[]
  loading: boolean
} {
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)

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
        const rows = await transactionService.list()
        if (active) {
          setTransactions(sortByOccurredDesc(rows))
          setLoading(false)
        }
      } catch {
        if (active) {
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
  }, [])

  return { transactions, loading }
}
