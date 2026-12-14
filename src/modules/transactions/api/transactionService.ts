import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { inMonth } from '@/shared/lib/formatters'
import type { CreateTransactionDTO, Transaction, TransactionFilter, UpdateTransactionDTO } from '../model/types'

function matchesFilter(row: Transaction, filter: TransactionFilter): boolean {
  if (filter === 'unreviewed') {
    return !row.is_reviewed
  }
  if (filter === 'income' || filter === 'expense') {
    return row.kind === filter
  }
  return true
}

export const transactionService = {
  async list(params?: {
    year?: number
    month?: number
    filter?: TransactionFilter
  }): Promise<Transaction[]> {
    let rows = await getFinanceAdapter().listTransactions()

    const year = params?.year
    const month = params?.month
    if (year !== undefined && month !== undefined) {
      rows = rows.filter((row) => inMonth(row.occurred_at, year, month))
    }

    if (params?.filter) {
      rows = rows.filter((row) => matchesFilter(row, params.filter ?? 'all'))
    }

    return rows
  },

  async create(payload: CreateTransactionDTO): Promise<Transaction> {
    return getFinanceAdapter().createTransaction(payload)
  },

  async update(id: string, payload: UpdateTransactionDTO): Promise<Transaction> {
    return getFinanceAdapter().updateTransaction(id, payload)
  },

  async remove(id: string): Promise<void> {
    return getFinanceAdapter().deleteTransaction(id)
  },
}
