/**
 * Карта файла:
 * - useCategoryBudgets — лимиты категорий, расходы за текущий месяц (UTC+6)
 *   и расчёт burn rate по каждой категории
 */

import { useCallback, useEffect, useState } from 'react'
import { calculateBurnRate, isBishkekSameMonth, type BurnRateResult } from '@/lib/burnRate'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { countsInExpense } from '@/shared/lib/transactionRules'
import type { DbCategoryBudget } from '@/shared/model/database'
import { budgetService } from './budgetService'

export interface CategoryBudgetState {
  budget: DbCategoryBudget
  spent: number
  burnRate: BurnRateResult
}

async function fetchCategoryBudgetsMap(): Promise<Map<string, CategoryBudgetState>> {
  const adapter = getFinanceAdapter()
  const [budgets, transactions, categories] = await Promise.all([
    budgetService.list(),
    adapter.listTransactions(),
    adapter.listCategories(),
  ])

  if (budgets.length === 0) {
    return new Map()
  }

  const now = new Date()
  const categoryByName = new Map(
    categories.map((category) => [category.name.trim().toLowerCase(), category]),
  )
  const spentByCategoryId = new Map<string, number>()

  for (const row of transactions) {
    if (!countsInExpense(row) || !isBishkekSameMonth(row.occurred_at, now)) {
      continue
    }
    const rawName = (row.category_name ?? '').trim().toLowerCase()
    const categoryId = row.category_id ?? categoryByName.get(rawName)?.id ?? null
    if (!categoryId) {
      continue
    }
    spentByCategoryId.set(
      categoryId,
      (spentByCategoryId.get(categoryId) ?? 0) + row.amount,
    )
  }

  const next = new Map<string, CategoryBudgetState>()
  for (const budget of budgets) {
    const spent = spentByCategoryId.get(budget.category_id) ?? 0
    next.set(budget.category_id, {
      budget,
      spent,
      burnRate: calculateBurnRate({
        monthlyLimit: budget.monthly_limit,
        spentThisMonth: spent,
        now,
      }),
    })
  }
  return next
}

export function useCategoryBudgets(): {
  byCategoryId: Map<string, CategoryBudgetState>
  loading: boolean
  refresh: () => Promise<void>
} {
  const [byCategoryId, setByCategoryId] = useState<Map<string, CategoryBudgetState>>(
    () => new Map(),
  )
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const next = await fetchCategoryBudgetsMap()
      setByCategoryId(next)
    } catch {
      setByCategoryId(new Map())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const load = () => {
      void fetchCategoryBudgetsMap()
        .then((next) => {
          if (active) {
            setByCategoryId(next)
          }
        })
        .catch(() => {
          if (active) {
            setByCategoryId(new Map())
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false)
          }
        })
    }
    load()
    const unsubscribe = subscribeFinanceChanges(load)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return { byCategoryId, loading, refresh }
}
