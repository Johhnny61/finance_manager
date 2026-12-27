import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { categoryIdentityKey } from '@/shared/lib/categoryIdentity'
import { inMonth, toDateKey } from '@/shared/lib/formatters'
import {
  computeLatestBankBalance,
  computeTotalBalance,
  countsInExpense,
  countsInIncome,
} from '@/shared/lib/transactionRules'
import type { DbBankId, DbCategory, DbTransaction, MoneyKind } from '@/shared/model/database'
import type { CategoryShare, MonthlySummary, PeriodSummary } from '../model/types'

const UNCATEGORIZED_COLOR = '#71717a'
const UNCATEGORIZED_ICON = 'circle-ellipsis'

function normalizedCategoryName(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim()
  return trimmed || 'Без категории'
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
    if (kind === 'income' ? !countsInIncome(row) : !countsInExpense(row)) {
      continue
    }

    const rawName = normalizedCategoryName(row.category_name)
    const category =
      (row.category_id ? categoryById.get(row.category_id) : undefined) ??
      (row.category_name ? categoryByName.get(rawName.toLowerCase()) : undefined)
    const resolvedName = category?.name ?? rawName
    // Резолвим id по названию, чтобы операции с category_id и без него
    // попадали в один бакет; «Не разобрано» склеивается отдельно.
    const key = categoryIdentityKey(category?.id ?? row.category_id, resolvedName)
    const current = buckets.get(key) ?? {
      category_id: category?.id ?? row.category_id,
      category_name: resolvedName,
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
    .filter((row) => countsInIncome(row))
    .reduce((sum, row) => sum + row.amount, 0)
  const expense = periodRows
    .filter((row) => countsInExpense(row))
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
      .filter((row) => countsInIncome(row))
      .reduce((sum, row) => sum + row.amount, 0)
    const expense = monthRows
      .filter((row) => countsInExpense(row))
      .reduce((sum, row) => sum + row.amount, 0)

    // Баланс на конец выбранного месяца по единому правилу снимков balance.
    const rowsToMonthEnd = transactions.filter((row) => {
      const rowMonth = toMonthIndex(row.occurred_at)
      return rowMonth !== null && rowMonth <= selectedMonthIndex
    })
    const balance = computeTotalBalance(rowsToMonthEnd, profile?.initial_balance ?? 0) ?? 0

    return {
      year,
      month,
      income,
      expense,
      balance,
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
    const selectedBank = bank && bank !== 'all' ? bank : null
    const scopedTransactions = selectedBank
      ? transactions.filter((row) => row.bank === selectedBank)
      : transactions
    const summary = toPeriodSummary(
      scopedTransactions,
      categories,
      normalizedFrom,
      normalizedTo,
    )

    // Баланс считается по полному списку операций, вне фильтра периода.
    const balance = selectedBank
      ? (computeLatestBankBalance(transactions, selectedBank) ?? 0)
      : (computeTotalBalance(transactions, profile?.initial_balance ?? 0) ?? 0)

    return {
      ...summary,
      balance,
    }
  },
}
