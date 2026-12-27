/**
 * Карта файла:
 * - savingsService — CRUD целей копилки, калибровка автоучёта, история
 *   и атомарные пополнения/снятия (RPC savings_apply_transaction или demoStore)
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter, mapTransactionRow } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import {
  DEMO_USER_ID,
  getDemoCategories,
  getDemoSavingsGoals,
  getDemoSavingsTopupIntents,
  getDemoSavingsTransactions,
  setDemoCategories,
  setDemoSavingsGoals,
  setDemoSavingsTopupIntents,
  setDemoSavingsTransactions,
} from '@/shared/api/demoStore'
import { BANK_SHORT_LABELS } from '@/shared/model/banks'
import type {
  DbBankId,
  DbCreateSavingsGoal,
  DbSavingsGoal,
  DbSavingsTopupIntent,
  DbSavingsTransaction,
  DbTransaction,
  DbUpdateSavingsGoal,
  SavingsTransactionSource,
  SavingsTransactionType,
} from '@/shared/model/database'
import {
  SAVINGS_CATEGORY_COLOR,
  SAVINGS_CATEGORY_ICON,
  SAVINGS_CATEGORY_NAME,
} from '@/shared/lib/transactionRules'
import {
  assertGoalFields,
  deriveOutflowPattern,
  findPairedOutgoing,
  mapGoalRow,
  mapSavingsTxRow,
  mapTopupIntentRow,
  normalizeGoalInput,
  sanitizeGoalUpdate,
} from './savingsMappers'

const CALIBRATION_LOOKBACK_MS = 2 * 60 * 1000
const TOPUP_INTENT_TTL_MS = 10 * 60 * 1000

export interface CalibrationCandidate {
  incoming: DbTransaction
  pairedOutgoing: DbTransaction | null
}

export interface ConfirmCalibrationResult {
  goal: DbSavingsGoal
  incoming: DbTransaction
  outgoing: DbTransaction | null
  savingsTransaction: DbSavingsTransaction
}

async function resolveUserId(): Promise<string> {
  const userId = await getFinanceAdapter().getCurrentUserId()
  return userId ?? DEMO_USER_ID
}

async function ensureSavingsCategory(): Promise<{ id: string; name: string }> {
  if (!isSupabaseConfigured()) {
    const categories = getDemoCategories()
    const existing = categories.find(
      (category) => category.name.trim().toLowerCase() === SAVINGS_CATEGORY_NAME.toLowerCase(),
    )
    if (existing) {
      return { id: existing.id, name: existing.name }
    }
    const id = crypto.randomUUID()
    setDemoCategories([
      ...categories,
      {
        id,
        name: SAVINGS_CATEGORY_NAME,
        icon: SAVINGS_CATEGORY_ICON,
        color: SAVINGS_CATEGORY_COLOR,
        kind: 'both',
        sort_order: categories.length > 0 ? Math.max(...categories.map((c) => c.sort_order)) + 1 : 1,
        user_id: DEMO_USER_ID,
        created_at: new Date().toISOString(),
      },
    ])
    return { id, name: SAVINGS_CATEGORY_NAME }
  }

  const userId = await resolveUserId()
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('ensure_savings_category', {
    p_user_id: userId,
  })
  if (!error && typeof data === 'string' && data) {
    return { id: data, name: SAVINGS_CATEGORY_NAME }
  }

  const categories = await getFinanceAdapter().listCategories()
  const existing = categories.find(
    (category) => category.name.trim().toLowerCase() === SAVINGS_CATEGORY_NAME.toLowerCase(),
  )
  if (existing) {
    return { id: existing.id, name: existing.name }
  }
  const { data: inserted, error: insertError } = await supabase
    .from('categories')
    .insert({
      user_id: userId,
      name: SAVINGS_CATEGORY_NAME,
      type: 'both',
      icon: SAVINGS_CATEGORY_ICON,
      color: SAVINGS_CATEGORY_COLOR,
      sort_order: 99,
    })
    .select('id, name')
    .single()
  if (insertError || !inserted) {
    throw insertError ?? new Error('Не удалось создать категорию «Копилка»')
  }
  return { id: String(inserted.id), name: String(inserted.name ?? SAVINGS_CATEGORY_NAME) }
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

  async getGoal(id: string): Promise<DbSavingsGoal | null> {
    if (!isSupabaseConfigured()) {
      const userId = await resolveUserId()
      return (
        getDemoSavingsGoals().find((goal) => goal.id === id && goal.user_id === userId) ??
        null
      )
    }
    const userId = await resolveUserId()
    const { data, error } = await getSupabaseClient()
      .from('savings_goals')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle()
    if (error) {
      throw error
    }
    return data ? mapGoalRow(data as Record<string, unknown>) : null
  },

  async createGoal(input: DbCreateSavingsGoal): Promise<DbSavingsGoal> {
    const normalized = normalizeGoalInput(input)
    assertGoalFields(normalized)
    const userId = await resolveUserId()
    const profile = await getFinanceAdapter().getProfile()
    if (!profile) {
      throw new Error('Не удалось определить основной банк профиля')
    }
    if (normalized.storage_bank === profile.primary_bank) {
      throw new Error(
        'В основном банке копилку создать нельзя: переводы между своими счетами внутри одного банка не работают',
      )
    }

    if (!isSupabaseConfigured()) {
      const row: DbSavingsGoal = {
        id: crypto.randomUUID(),
        user_id: userId,
        current_amount: 0,
        match_card_mask: null,
        match_outflow_pattern: null,
        calibration_status: 'pending',
        calibration_started_at: null,
        calibration_amount: null,
        reminder_enabled: false,
        reminder_frequency: 'daily',
        reminder_weekday: null,
        reminder_day_of_month: null,
        reminder_time: '20:00',
        reminder_amount: null,
        next_reminder_at: null,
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

  async updateGoal(id: string, payload: DbUpdateSavingsGoal): Promise<DbSavingsGoal> {
    const current = await savingsService.getGoal(id)
    if (!current) {
      throw new Error('Цель не найдена')
    }
    const { patch, merged } = sanitizeGoalUpdate(current, payload)
    if (merged.storage_bank === merged.topup_bank) {
      throw new Error(
        'Переводы между своими счетами внутри одного банка не работают — выберите другой банк',
      )
    }
    if (merged.storage_bank !== current.storage_bank) {
      const profile = await getFinanceAdapter().getProfile()
      if (profile && profile.primary_bank === merged.storage_bank) {
        throw new Error(
          'В основном банке копилку создать нельзя: переводы между своими счетами внутри одного банка не работают',
        )
      }
    }
    if (Object.keys(patch).length === 0) {
      return current
    }

    if (!isSupabaseConfigured()) {
      const userId = await resolveUserId()
      const next: DbSavingsGoal = { ...merged }
      setDemoSavingsGoals(
        getDemoSavingsGoals().map((goal) =>
          goal.id === id && goal.user_id === userId ? next : goal,
        ),
      )
      notifyFinanceChanges()
      return next
    }

    const userId = await resolveUserId()
    const { data, error } = await getSupabaseClient()
      .from('savings_goals')
      .update(patch)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('Не удалось сохранить цель')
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

  async startCalibration(goalId: string, amount = 10): Promise<DbSavingsGoal> {
    const current = await savingsService.getGoal(goalId)
    if (!current) {
      throw new Error('Цель не найдена')
    }
    const safeAmount =
      Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 10
    return savingsService.updateGoal(goalId, {
      calibration_status: 'pending',
      calibration_started_at: new Date().toISOString(),
      calibration_amount: safeAmount,
    })
  },

  async skipCalibration(goalId: string): Promise<DbSavingsGoal> {
    return savingsService.updateGoal(goalId, {
      calibration_status: 'skipped',
    })
  },

  async listRecentTransactions(limit = 10): Promise<DbTransaction[]> {
    const rows = await getFinanceAdapter().listTransactions()
    return rows
      .filter((row) => row.status !== 'declined')
      .toSorted(
        (a, b) =>
          new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
      )
      .slice(0, Math.max(1, limit))
  },

  async findCalibrationCandidates(goalId: string): Promise<CalibrationCandidate[]> {
    const goal = await savingsService.getGoal(goalId)
    if (!goal) {
      throw new Error('Цель не найдена')
    }
    const startedMs = goal.calibration_started_at
      ? new Date(goal.calibration_started_at).getTime()
      : Date.now()
    const threshold =
      (Number.isFinite(startedMs) ? startedMs : Date.now()) - CALIBRATION_LOOKBACK_MS
    const rows = await getFinanceAdapter().listTransactions()
    const posted = rows.filter((row) => row.status !== 'declined')
    const incoming = posted
      .filter((row) => {
        if (row.kind !== 'income' || row.bank !== goal.storage_bank) {
          return false
        }
        if (row.savings_goal_id) {
          return false
        }
        const createdMs = row.created_at ? new Date(row.created_at).getTime() : Number.NaN
        return Number.isFinite(createdMs) && createdMs >= threshold
      })
      .toSorted(
        (a, b) =>
          new Date(b.created_at).getTime() -
          new Date(a.created_at).getTime(),
      )

    return incoming.map((row) => ({
      incoming: row,
      pairedOutgoing: findPairedOutgoing(goal, row, posted),
    }))
  },

  async confirmCalibration(
    goalId: string,
    incomingId: string,
    outgoingId?: string | null,
  ): Promise<ConfirmCalibrationResult> {
    const goal = await savingsService.getGoal(goalId)
    if (!goal) {
      throw new Error('Цель не найдена')
    }
    const rows = await getFinanceAdapter().listTransactions()
    const incoming = rows.find((row) => row.id === incomingId)
    if (!incoming) {
      throw new Error('Операция не найдена')
    }
    if (incoming.status === 'declined') {
      throw new Error('Отклонённая операция не подходит для калибровки')
    }
    if (incoming.kind !== 'income') {
      throw new Error('Для калибровки выберите входящую операцию')
    }
    if (incoming.bank !== goal.storage_bank) {
      throw new Error(
        `Операция должна быть входящей в банке копилки (${BANK_SHORT_LABELS[goal.storage_bank]})`,
      )
    }
    if (incoming.savings_goal_id && incoming.savings_goal_id !== goal.id) {
      throw new Error('Операция уже привязана к другой копилке')
    }

    let outgoing: DbTransaction | null = null
    if (outgoingId) {
      const found = rows.find((row) => row.id === outgoingId) ?? null
      if (!found) {
        throw new Error('Связанная операция не найдена')
      }
      if (found.status === 'declined' || found.kind !== 'expense') {
        throw new Error('Связанная операция должна быть списанием')
      }
      if (found.savings_goal_id && found.savings_goal_id !== goal.id) {
        throw new Error('Связанная операция уже привязана к другой копилке')
      }
      outgoing = found
    } else {
      outgoing = findPairedOutgoing(goal, incoming, rows)
    }

    const outflowPattern = deriveOutflowPattern(outgoing, goal)

    if (isSupabaseConfigured()) {
      const { data, error } = await getSupabaseClient().rpc('savings_confirm_calibration', {
        p_goal_id: goal.id,
        p_incoming_id: incoming.id,
        p_outgoing_id: outgoing?.id ?? null,
        p_match_card_mask: incoming.card_mask?.trim() || null,
        p_match_outflow_pattern: outflowPattern,
      })
      if (error) {
        throw error
      }
      const payload = (data ?? {}) as {
        goal?: Record<string, unknown>
        incoming?: Record<string, unknown>
        outgoing?: Record<string, unknown> | null
        savings_transaction?: Record<string, unknown>
      }
      if (!payload.goal || !payload.incoming || !payload.savings_transaction) {
        throw new Error('Некорректный ответ savings_confirm_calibration')
      }
      notifyFinanceChanges()
      return {
        goal: mapGoalRow(payload.goal),
        incoming: mapTransactionRow(payload.incoming),
        outgoing: payload.outgoing ? mapTransactionRow(payload.outgoing) : null,
        savingsTransaction: mapSavingsTxRow(payload.savings_transaction),
      }
    }

    const category = await ensureSavingsCategory()
    const adapter = getFinanceAdapter()

    const updatedGoal = await savingsService.updateGoal(goal.id, {
      match_card_mask: incoming.card_mask?.trim() || null,
      match_outflow_pattern: outflowPattern,
      calibration_status: 'active',
    })

    // Входящая на виртуальный счёт копилки не влияет на баланс банка:
    // исключаем её из снимков, чтобы баланс взялся из последней обычной операции.
    const updatedIncoming = await adapter.updateTransaction(incoming.id, {
      category_id: category.id,
      category_name: category.name,
      comment: goal.title,
      is_reviewed: true,
      ai_suggested_category: false,
      savings_goal_id: goal.id,
      exclude_from_bank_balance: true,
      balance: null,
    })

    let updatedOutgoing: DbTransaction | null = null
    if (outgoing) {
      updatedOutgoing = await adapter.updateTransaction(outgoing.id, {
        category_id: category.id,
        category_name: category.name,
        comment: goal.title,
        is_reviewed: true,
        ai_suggested_category: false,
        savings_goal_id: goal.id,
        exclude_from_bank_balance: false,
      })
    }

    const applied = await savingsService.applyTransaction(
      goal.id,
      'deposit',
      incoming.amount,
      goal.title,
      { source: 'manual', transactionId: incoming.id },
    )
    notifyFinanceChanges()

    return {
      goal: applied.goal ?? updatedGoal,
      incoming: updatedIncoming,
      outgoing: updatedOutgoing,
      savingsTransaction: applied.transaction,
    }
  },

  async createTopupIntent(
    goalId: string,
    topupBank: DbBankId,
    amount: number | null = null,
  ): Promise<DbSavingsTopupIntent> {
    const safeAmount =
      typeof amount === 'number' && Number.isFinite(amount) && amount > 0
        ? Math.round(amount * 100) / 100
        : null
    const userId = await resolveUserId()

    if (!isSupabaseConfigured()) {
      const now = new Date()
      const row: DbSavingsTopupIntent = {
        id: crypto.randomUUID(),
        user_id: userId,
        goal_id: goalId,
        topup_bank: topupBank,
        amount: safeAmount,
        created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + TOPUP_INTENT_TTL_MS).toISOString(),
      }
      const active = getDemoSavingsTopupIntents().filter((intent) => {
        const expires = new Date(intent.expires_at).getTime()
        return Number.isFinite(expires) && expires > now.getTime()
      })
      setDemoSavingsTopupIntents([row, ...active])
      return row
    }

    const { data, error } = await getSupabaseClient()
      .from('savings_topup_intents')
      .insert({
        user_id: userId,
        goal_id: goalId,
        topup_bank: topupBank,
        amount: safeAmount,
      })
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('Не удалось сохранить намерение пополнения')
    }
    return mapTopupIntentRow(data as Record<string, unknown>)
  },

  async consumeTopupIntent(intentId: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      setDemoSavingsTopupIntents(
        getDemoSavingsTopupIntents().filter((intent) => intent.id !== intentId),
      )
      return
    }
    const userId = await resolveUserId()
    const { error } = await getSupabaseClient()
      .from('savings_topup_intents')
      .delete()
      .eq('id', intentId)
      .eq('user_id', userId)
    if (error) {
      throw error
    }
  },

  async applyTransaction(
    goalId: string,
    type: SavingsTransactionType,
    amount: number,
    note = '',
    options?: { source?: SavingsTransactionSource; transactionId?: string | null },
  ): Promise<{ goal: DbSavingsGoal; transaction: DbSavingsTransaction }> {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Сумма должна быть больше 0')
    }
    const source: SavingsTransactionSource = options?.source === 'auto' ? 'auto' : 'manual'
    const transactionId = options?.transactionId ?? null

    if (!isSupabaseConfigured()) {
      const userId = await resolveUserId()
      const goals = getDemoSavingsGoals()
      const goal = goals.find((item) => item.id === goalId && item.user_id === userId)
      if (!goal) {
        throw new Error('Цель не найдена')
      }
      if (transactionId) {
        const existing = getDemoSavingsTransactions().find(
          (tx) => tx.goal_id === goalId && tx.transaction_id === transactionId,
        )
        if (existing) {
          return { goal, transaction: existing }
        }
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
        source,
        transaction_id: transactionId,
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
      p_source: source,
      p_transaction_id: transactionId,
    })
    if (error) {
      throw error
    }
    const payload = (data ?? {}) as {
      goal?: Record<string, unknown>
      transaction?: Record<string, unknown>
    }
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
    const supabase = getSupabaseClient()
    const pageSize = 1000
    const rows: Array<Record<string, unknown>> = []
    let from = 0

    while (true) {
      let query = supabase
        .from('savings_transactions')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + pageSize - 1)
      if (goalId) {
        query = query.eq('goal_id', goalId)
      }
      const { data, error } = await query
      if (error) {
        throw error
      }
      const batch = (data ?? []) as Array<Record<string, unknown>>
      rows.push(...batch)
      if (batch.length < pageSize) {
        break
      }
      from += pageSize
    }
    return rows.map(mapSavingsTxRow)
  },
}
