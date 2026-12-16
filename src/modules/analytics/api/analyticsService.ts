import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { inMonth, toDateKey } from '@/shared/lib/formatters'
import type { DbBankId, DbCategory, DbTransaction, MoneyKind } from '@/shared/model/database'
import type { CategoryShare, MonthlySummary, PeriodSummary } from '../model/types'

const UNCATEGORIZED_COLOR = '#71717a'
const UNCATEGORIZED_ICON = 'circle-ellipsis'

function normalizedCategoryName(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim()
  return trimmed || 'Без категории'
}

function categoryShareKey(row: DbTransaction): string {
  if (row.category_id) {
    return row.category_id
  }
  return `name:${normalizedCategoryName(row.category_name)}`
}

function buildCategoryShares(
  rows: DbTransaction[],
  categories: DbCategory[],
  kind: MoneyKind,
  total: number,
): CategoryShare[] {
  const categoryById = new Map(categories.map((category) => [category.id, category]))
  const categoryByName = new Map(
    categories.map((category) => [category.name.trim().toLowerCase(), category]),
  )
  const buckets = new Map<string, CategoryShare>()

  for (const row of rows) {
    if (row.kind !== kind) {
      continue
    }

    const key = categoryShareKey(row)
    const rawName = normalizedCategoryName(row.category_name)
    const category =
      (row.category_id ? categoryById.get(row.category_id) : undefined) ??
      (row.category_name ? categoryByName.get(rawName.toLowerCase()) : undefined)
    const current = buckets.get(key) ?? {
      category_id: row.category_id,
      category_name: category?.name ?? rawName,
      color: category?.color ?? UNCATEGORIZED_COLOR,
      icon: category?.icon ?? UNCATEGORIZED_ICON,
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

function isInLocalDayRange(iso: string, fromKey: string, toKey: string): boolean {
  const key = toDateKey(iso)
  return key >= fromKey && key <= toKey
}

function toPeriodSummary(
  rows: DbTransaction[],
  categories: DbCategory[],
  from: string,
  to: string,
): PeriodSummary {
  const periodRows = rows.filter((row) => isInLocalDayRange(row.occurred_at, from, to))
  const income = periodRows
    .filter((row) => row.kind === 'income')
    .reduce((sum, row) => sum + row.amount, 0)
  const expense = periodRows
    .filter((row) => row.kind === 'expense')
    .reduce((sum, row) => sum + row.amount, 0)

  return {
    from,
    to,
    income,
    expense,
    balance: 0,
    byCategory: buildCategoryShares(periodRows, categories, 'expense', expense),
    byIncomeCategory: buildCategoryShares(periodRows, categories, 'income', income),
  }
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

  async getPeriodSummary({
    from,
    to,
    bank,
  }: {
    from: string
    to: string
    bank?: DbBankId | 'all'
  }): Promise<PeriodSummary> {
    const adapter = getFinanceAdapter()
    const [transactions, categories, profile] = await Promise.all([
      adapter.listTransactions(),
      adapter.listCategories(),
      adapter.getProfile().catch(() => null),
    ])

    const normalizedFrom = from <= to ? from : to
    const normalizedTo = from <= to ? to : from
    const scopedTransactions =
      bank && bank !== 'all'
        ? transactions.filter((row) => row.bank === bank)
        : transactions
    const summary = toPeriodSummary(
      scopedTransactions,
      categories,
      normalizedFrom,
      normalizedTo,
    )

    let totalIncome = 0
    let totalExpense = 0
    for (const row of transactions) {
      if (row.kind === 'income') {
        totalIncome += row.amount
      } else {
        totalExpense += row.amount
      }
    }

    return {
      ...summary,
      balance: (profile?.initial_balance ?? 0) + totalIncome - totalExpense,
    }
  },
}
