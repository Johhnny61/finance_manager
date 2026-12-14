import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { inMonth } from '@/shared/lib/formatters'
import type { CategoryExpenseShare, MonthlySummary } from '../model/types'

export const analyticsService = {
  async getMonthlySummary(year: number, month: number): Promise<MonthlySummary> {
    const adapter = getFinanceAdapter()
    const [transactions, categories] = await Promise.all([
      adapter.listTransactions(),
      adapter.listCategories(),
    ])

    const monthRows = transactions.filter((row) => inMonth(row.occurred_at, year, month))
    const income = monthRows
      .filter((row) => row.kind === 'income')
      .reduce((sum, row) => sum + row.amount, 0)
    const expense = monthRows
      .filter((row) => row.kind === 'expense')
      .reduce((sum, row) => sum + row.amount, 0)

    const categoryName = new Map(categories.map((category) => [category.id, category]))
    const buckets = new Map<string, CategoryExpenseShare>()

    for (const row of monthRows) {
      if (row.kind !== 'expense') {
        continue
      }

      const key = row.category_id ?? row.category_name ?? 'uncategorized'
      const category = row.category_id ? categoryName.get(row.category_id) : undefined
      const current = buckets.get(key) ?? {
        category_id: row.category_id,
        category_name: category?.name ?? row.category_name ?? 'Без категории',
        color: category?.color ?? '#71717a',
        amount: 0,
        share: 0,
      }
      current.amount += row.amount
      buckets.set(key, current)
    }

    const byCategory = [...buckets.values()]
      .toSorted((a, b) => b.amount - a.amount)
      .map((item) => ({
        ...item,
        share: expense > 0 ? item.amount / expense : 0,
      }))

    return {
      year,
      month,
      income,
      expense,
      balance: income - expense,
      byCategory,
    }
  },
}
