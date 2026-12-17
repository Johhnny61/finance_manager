/**
 * Карта файла:
 * - budgetService — месячные лимиты категорий (category_budgets)
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import {
  DEMO_USER_ID,
  getDemoCategoryBudgets,
  setDemoCategoryBudgets,
} from '@/shared/api/demoStore'
import type { DbCategoryBudget } from '@/shared/model/database'

function mapBudgetRow(row: Record<string, unknown>): DbCategoryBudget {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    category_id: String(row.category_id),
    monthly_limit: Number(row.monthly_limit ?? 0),
    created_at: String(row.created_at ?? new Date().toISOString()),
  }
}

async function resolveUserId(): Promise<string> {
  const userId = await getFinanceAdapter().getCurrentUserId()
  return userId ?? DEMO_USER_ID
}

export const budgetService = {
  async list(): Promise<DbCategoryBudget[]> {
    const userId = await resolveUserId()
    if (!isSupabaseConfigured()) {
      return getDemoCategoryBudgets().filter((budget) => budget.user_id === userId)
    }
    const { data, error } = await getSupabaseClient()
      .from('category_budgets')
      .select('*')
      .eq('user_id', userId)
    if (error) {
      throw error
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapBudgetRow)
  },

  async getByCategory(categoryId: string): Promise<DbCategoryBudget | null> {
    const budgets = await this.list()
    return budgets.find((budget) => budget.category_id === categoryId) ?? null
  },

  async upsert(categoryId: string, monthlyLimit: number): Promise<DbCategoryBudget> {
    if (!Number.isFinite(monthlyLimit) || monthlyLimit <= 0) {
      throw new Error('Месячный бюджет должен быть больше 0')
    }
    const userId = await resolveUserId()

    if (!isSupabaseConfigured()) {
      const rows = getDemoCategoryBudgets()
      const existing = rows.find(
        (row) => row.user_id === userId && row.category_id === categoryId,
      )
      if (existing) {
        const next: DbCategoryBudget = { ...existing, monthly_limit: monthlyLimit }
        setDemoCategoryBudgets(rows.map((row) => (row.id === existing.id ? next : row)))
        notifyFinanceChanges()
        return next
      }
      const created: DbCategoryBudget = {
        id: crypto.randomUUID(),
        user_id: userId,
        category_id: categoryId,
        monthly_limit: monthlyLimit,
        created_at: new Date().toISOString(),
      }
      setDemoCategoryBudgets([...rows, created])
      notifyFinanceChanges()
      return created
    }

    const { data, error } = await getSupabaseClient()
      .from('category_budgets')
      .upsert(
        { user_id: userId, category_id: categoryId, monthly_limit: monthlyLimit },
        { onConflict: 'user_id,category_id' },
      )
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('Не удалось сохранить бюджет')
    }
    notifyFinanceChanges()
    return mapBudgetRow(data as Record<string, unknown>)
  },

  async remove(categoryId: string): Promise<void> {
    const userId = await resolveUserId()
    if (!isSupabaseConfigured()) {
      setDemoCategoryBudgets(
        getDemoCategoryBudgets().filter(
          (row) => !(row.user_id === userId && row.category_id === categoryId),
        ),
      )
      notifyFinanceChanges()
      return
    }
    const { error } = await getSupabaseClient()
      .from('category_budgets')
      .delete()
      .eq('user_id', userId)
      .eq('category_id', categoryId)
    if (error) {
      throw error
    }
    notifyFinanceChanges()
  },
}
