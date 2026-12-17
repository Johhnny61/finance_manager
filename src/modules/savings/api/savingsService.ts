/**
 * Карта файла:
 * - savingsService — CRUD целей копилки и атомарные пополнения/снятия
 * - работает через Supabase (RPC savings_apply_transaction) или demoStore
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import {
  DEMO_USER_ID,
  getDemoSavingsGoals,
  getDemoSavingsTransactions,
  setDemoSavingsGoals,
  setDemoSavingsTransactions,
} from '@/shared/api/demoStore'
import type {
  DbBankId,
  DbCreateSavingsGoal,
  DbSavingsGoal,
  DbSavingsTransaction,
  SavingsTransactionType,
} from '@/shared/model/database'

const BANK_IDS: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'demir',
  'kicb',
  'other',
]

function isBankId(value: unknown): value is DbBankId {
  return typeof value === 'string' && (BANK_IDS as readonly string[]).includes(value)
}

function mapGoalRow(row: Record<string, unknown>): DbSavingsGoal {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    title: String(row.title ?? ''),
    target_amount: Number(row.target_amount ?? 0),
    current_amount: Number(row.current_amount ?? 0),
    deadline: typeof row.deadline === 'string' && row.deadline ? row.deadline : null,
    icon: String(row.icon ?? 'piggy-bank'),
    color: String(row.color ?? '#10b981'),
    storage_bank: isBankId(row.storage_bank) ? row.storage_bank : 'bakai',
    topup_bank: isBankId(row.topup_bank) ? row.topup_bank : 'mbank',
    account_number: String(row.account_number ?? ''),
    recipient_name: String(row.recipient_name ?? ''),
    created_at: String(row.created_at ?? new Date().toISOString()),
  }
}

function mapSavingsTxRow(row: Record<string, unknown>): DbSavingsTransaction {
  return {
    id: String(row.id),
    goal_id: String(row.goal_id),
    user_id: String(row.user_id),
    amount: Number(row.amount ?? 0),
    type: row.type === 'withdraw' ? 'withdraw' : 'deposit',
    note: String(row.note ?? ''),
    created_at: String(row.created_at ?? new Date().toISOString()),
  }
}

async function resolveUserId(): Promise<string> {
  const userId = await getFinanceAdapter().getCurrentUserId()
  return userId ?? DEMO_USER_ID
}

function assertGoalInput(input: DbCreateSavingsGoal): void {
  if (!input.title.trim()) {
    throw new Error('Введите название цели')
  }
  if (!Number.isFinite(input.target_amount) || input.target_amount <= 0) {
    throw new Error('Целевая сумма должна быть больше 0')
  }
  if (!isBankId(input.storage_bank) || !isBankId(input.topup_bank)) {
    throw new Error('Выберите банк из списка')
  }
  if (input.storage_bank === input.topup_bank) {
    throw new Error('Переводы между своими счетами внутри одного банка не работают — выберите другой банк')
  }
  if (input.account_number.replace(/\D/g, '').length !== 16) {
    throw new Error('Номер счёта должен состоять из 16 цифр')
  }
  if (!input.recipient_name.trim()) {
    throw new Error('Укажите имя получателя')
  }
}

export const savingsService = {
  async listGoals(): Promise<DbSavingsGoal[]> {
    if (!isSupabaseConfigured()) {
      const userId = await resolveUserId()
      return getDemoSavingsGoals()
        .filter((goal) => goal.user_id === userId)
        .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
    }

    const userId = await resolveUserId()
    const { data, error } = await getSupabaseClient()
      .from('savings_goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    if (error) {
      throw error
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapGoalRow)
  },

  async createGoal(input: DbCreateSavingsGoal): Promise<DbSavingsGoal> {
    assertGoalInput(input)
    const userId = await resolveUserId()
    const profile = await getFinanceAdapter().getProfile()
    if (!profile) {
      throw new Error('Не удалось определить основной банк профиля')
    }
    if (input.storage_bank === profile.primary_bank) {
      throw new Error(
        'В основном банке копилку создать нельзя: переводы между своими счетами внутри одного банка не работают',
      )
    }

    const normalized = {
      title: input.title.trim(),
      target_amount: input.target_amount,
      deadline: input.deadline || null,
      icon: input.icon ?? 'piggy-bank',
      color: input.color ?? '#10b981',
      storage_bank: input.storage_bank,
      topup_bank: input.topup_bank,
      account_number: input.account_number.replace(/\D/g, ''),
      recipient_name: input.recipient_name.trim(),
    }

    if (!isSupabaseConfigured()) {
      const row: DbSavingsGoal = {
        id: crypto.randomUUID(),
        user_id: userId,
        current_amount: 0,
        created_at: new Date().toISOString(),
        ...normalized,
      }
      setDemoSavingsGoals([...getDemoSavingsGoals(), row])
      notifyFinanceChanges()
      return row
    }

    const { data, error } = await getSupabaseClient()
      .from('savings_goals')
      .insert({ ...normalized, user_id: userId })
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('Не удалось создать цель')
    }
    notifyFinanceChanges()
    return mapGoalRow(data as Record<string, unknown>)
  },

  async deleteGoal(id: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      setDemoSavingsGoals(getDemoSavingsGoals().filter((goal) => goal.id !== id))
      setDemoSavingsTransactions(
        getDemoSavingsTransactions().filter((tx) => tx.goal_id !== id),
      )
      notifyFinanceChanges()
      return
    }
    const userId = await resolveUserId()
    const { error } = await getSupabaseClient()
      .from('savings_goals')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
    if (error) {
      throw error
    }
    notifyFinanceChanges()
  },

  async applyTransaction(
    goalId: string,
    type: SavingsTransactionType,
    amount: number,
    note = '',
  ): Promise<{ goal: DbSavingsGoal; transaction: DbSavingsTransaction }> {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Сумма должна быть больше 0')
    }

    if (!isSupabaseConfigured()) {
      const userId = await resolveUserId()
      const goals = getDemoSavingsGoals()
      const goal = goals.find((item) => item.id === goalId && item.user_id === userId)
      if (!goal) {
        throw new Error('Цель не найдена')
      }
      const delta = type === 'deposit' ? amount : -amount
      if (goal.current_amount + delta < 0) {
        throw new Error('Недостаточно средств в копилке')
      }
      const nextGoal: DbSavingsGoal = {
        ...goal,
        current_amount: Math.round((goal.current_amount + delta) * 100) / 100,
      }
      const tx: DbSavingsTransaction = {
        id: crypto.randomUUID(),
        goal_id: goalId,
        user_id: userId,
        amount,
        type,
        note,
        created_at: new Date().toISOString(),
      }
      setDemoSavingsGoals(goals.map((item) => (item.id === goalId ? nextGoal : item)))
      setDemoSavingsTransactions([tx, ...getDemoSavingsTransactions()])
      notifyFinanceChanges()
      return { goal: nextGoal, transaction: tx }
    }

    const { data, error } = await getSupabaseClient().rpc('savings_apply_transaction', {
      p_goal_id: goalId,
      p_amount: amount,
      p_type: type,
      p_note: note,
    })
    if (error) {
      throw error
    }
    const payload = (data ?? {}) as { goal?: Record<string, unknown>; transaction?: Record<string, unknown> }
    if (!payload.goal || !payload.transaction) {
      throw new Error('Некорректный ответ savings_apply_transaction')
    }
    notifyFinanceChanges()
    return {
      goal: mapGoalRow(payload.goal),
      transaction: mapSavingsTxRow(payload.transaction),
    }
  },

  async listTransactions(goalId?: string): Promise<DbSavingsTransaction[]> {
    if (!isSupabaseConfigured()) {
      const userId = await resolveUserId()
      return getDemoSavingsTransactions()
        .filter((tx) => tx.user_id === userId && (!goalId || tx.goal_id === goalId))
        .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
    }
    const userId = await resolveUserId()
    let query = getSupabaseClient()
      .from('savings_transactions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    if (goalId) {
      query = query.eq('goal_id', goalId)
    }
    const { data, error } = await query
    if (error) {
      throw error
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapSavingsTxRow)
  },
}
