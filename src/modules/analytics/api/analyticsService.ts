import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { inMonth } from '@/shared/lib/formatters'
import type { DbCategory, DbTransaction, MoneyKind } from '@/shared/model/database'
import type { CategoryShare, MonthlySummary } from '../model/types'

function buildCategoryShares(
  rows: DbTransaction[],
  categories: DbCategory[],
  kind: MoneyKind,
  total: number,
): CategoryShare[] {
  const categoryName = new Map(categories.map((category) => [category.id, category]))
  const buckets = new Map<string, CategoryShare>()

  for (const row of rows) {
    if (row.kind !== kind) {
      continue
    }

    const key = row.category_id ?? row.category_name ?? 'uncategorized'
    const category = row.category_id ? categoryName.get(row.category_id) : undefined
    const rawName = category?.name ?? row.category_name ?? ''
    const current = buckets.get(key) ?? {
      category_id: row.category_id,
      category_name: rawName.trim() || 'Без категории',
      color: category?.color ?? '#71717a',
      amount: 0,
      share: 0,
    }
    current.amount += row.amount
    buckets.set(key, current)
  }

  return [...buckets.values()]
    .toSorted((a, b) => b.amount - a.amount)
    .map((item) => ({
      ...item,
      share: total > 0 ? item.amount / total : 0,
    }))
}

export const analyticsService = {
  async getMonthlySummary(year: number, month: number): Promise<MonthlySummary> {
    const adapter = getFinanceAdapter()
    const [transactions, categories, profile] = await Promise.all([
      adapter.listTransactions(),
      adapter.listCategories(),
      adapter.getProfile().catch(() => null),
    ])

    const monthRows = transactions.filter((row) => inMonth(row.occurred_at, year, month))
    const income = monthRows
      .filter((row) => row.kind === 'income')
      .reduce((sum, row) => sum + row.amount, 0)
    const expense = monthRows
      .filter((row) => row.kind === 'expense')
      .reduce((sum, row) => sum + row.amount, 0)

    const allIncome = transactions
      .filter((row) => row.kind === 'income')
      .reduce((sum, row) => sum + row.amount, 0)
    const allExpense = transactions
      .filter((row) => row.kind === 'expense')
      .reduce((sum, row) => sum + row.amount, 0)
    const initialBalance = profile?.initial_balance ?? 0

    return {
      year,
      month,
      income,
      expense,
      balance: initialBalance + allIncome - allExpense,
      byCategory: buildCategoryShares(monthRows, categories, 'expense', expense),
      byIncomeCategory: buildCategoryShares(monthRows, categories, 'income', income),
    }
  },
}
