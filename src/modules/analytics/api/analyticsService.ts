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

function toMonthIndex(iso: string | null | undefined): number | null {
  if (!iso) {
    return null
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return date.getFullYear() * 12 + date.getMonth()
}

export const analyticsService = {
  async getMonthlySummary(year: number, month: number): Promise<MonthlySummary> {
    const adapter = getFinanceAdapter()
    const [transactions, categories, profile] = await Promise.all([
      adapter.listTransactions(),
      adapter.listCategories(),
      adapter.getProfile().catch(() => null),
    ])

    const selectedMonthIndex = year * 12 + (month - 1)
    const monthRows = transactions.filter((row) => inMonth(row.occurred_at, year, month))
    const income = monthRows
      .filter((row) => row.kind === 'income')
      .reduce((sum, row) => sum + row.amount, 0)
    const expense = monthRows
      .filter((row) => row.kind === 'expense')
      .reduce((sum, row) => sum + row.amount, 0)

    // Накопительный баланс на конец выбранного месяца: начальный баланс
    // учитывается только начиная с месяца регистрации/первой операции.
    const transactionMonths = transactions
      .map((row) => toMonthIndex(row.occurred_at))
      .filter((index): index is number => index !== null)
    const firstTransactionMonth =
      transactionMonths.length > 0 ? Math.min(...transactionMonths) : null
    const registrationMonth = toMonthIndex(profile?.created_at)
    const startMonth =
      registrationMonth !== null && firstTransactionMonth !== null
        ? Math.min(registrationMonth, firstTransactionMonth)
        : (registrationMonth ?? firstTransactionMonth)
    const includeInitialBalance = startMonth === null || selectedMonthIndex >= startMonth
    const initialBalance = includeInitialBalance ? (profile?.initial_balance ?? 0) : 0

    let incomeToMonthEnd = 0
    let expenseToMonthEnd = 0
    for (const row of transactions) {
      const rowMonth = toMonthIndex(row.occurred_at)
      if (rowMonth === null || rowMonth > selectedMonthIndex) {
        continue
      }
      if (row.kind === 'income') {
        incomeToMonthEnd += row.amount
      } else {
        expenseToMonthEnd += row.amount
      }
    }

    return {
      year,
      month,
      income,
      expense,
      balance: initialBalance + incomeToMonthEnd - expenseToMonthEnd,
      byCategory: buildCategoryShares(monthRows, categories, 'expense', expense),
      byIncomeCategory: buildCategoryShares(monthRows, categories, 'income', income),
    }
  },
}
