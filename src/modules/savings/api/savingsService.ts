/**
 * Карта файла:
 * - savingsService — CRUD целей копилки, калибровка автоучёта, история
 *   и атомарные пополнения/снятия (RPC savings_apply_transaction или demoStore)
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import {
  DEMO_USER_ID,
  getDemoCategories,
  getDemoSavingsGoals,
  getDemoSavingsTransactions,
  setDemoCategories,
  setDemoSavingsGoals,
  setDemoSavingsTransactions,
} from '@/shared/api/demoStore'
import { BANK_SHORT_LABELS } from '@/shared/model/banks'
import type {
  DbBankId,
  DbCreateSavingsGoal,
  DbSavingsGoal,
  DbSavingsTransaction,
  DbTransaction,
  DbUpdateSavingsGoal,
  SavingsCalibrationStatus,
  SavingsReminderFrequency,
  SavingsTransactionSource,
  SavingsTransactionType,
} from '@/shared/model/database'
import {
  SAVINGS_CATEGORY_COLOR,
  SAVINGS_CATEGORY_ICON,
  SAVINGS_CATEGORY_NAME,
} from '@/shared/lib/transactionRules'

const BANK_IDS: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'demir',
  'other',
]

const CALIBRATION_PAIR_WINDOW_MS = 5 * 60 * 1000
const CALIBRATION_LOOKBACK_MS = 60 * 1000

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

function isBankId(value: unknown): value is DbBankId {
  return typeof value === 'string' && (BANK_IDS as readonly string[]).includes(value)
}

function finiteNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(',', '.'))
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function mapCalibrationStatus(value: unknown): SavingsCalibrationStatus {
  return value === 'active' || value === 'skipped' ? value : 'pending'
}

function mapReminderFrequency(value: unknown): SavingsReminderFrequency {
  return value === 'weekly' || value === 'monthly' ? value : 'daily'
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
    match_card_mask:
      typeof row.match_card_mask === 'string' && row.match_card_mask.trim()
        ? row.match_card_mask.trim()
        : null,
    match_outflow_pattern:
      typeof row.match_outflow_pattern === 'string' && row.match_outflow_pattern.trim()
        ? row.match_outflow_pattern.trim()
        : null,
    calibration_status: mapCalibrationStatus(row.calibration_status),
    calibration_started_at:
      typeof row.calibration_started_at === 'string' && row.calibration_started_at
        ? row.calibration_started_at
        : null,
    calibration_amount: finiteNumberOrNull(row.calibration_amount),
    reminder_enabled: row.reminder_enabled === true,
    reminder_frequency: mapReminderFrequency(row.reminder_frequency),
    reminder_weekday: finiteNumberOrNull(row.reminder_weekday),
    reminder_day_of_month: finiteNumberOrNull(row.reminder_day_of_month),
    reminder_time:
      typeof row.reminder_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.reminder_time)
        ? row.reminder_time
        : '20:00',
    reminder_amount: finiteNumberOrNull(row.reminder_amount),
    next_reminder_at:
      typeof row.next_reminder_at === 'string' && row.next_reminder_at
        ? row.next_reminder_at
        : null,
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
    source: row.source === 'auto' ? 'auto' : 'manual',
    transaction_id:
      typeof row.transaction_id === 'string' && row.transaction_id
        ? row.transaction_id
        : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
  }
}

async function resolveUserId(): Promise<string> {
  const userId = await getFinanceAdapter().getCurrentUserId()
  return userId ?? DEMO_USER_ID
}

function normalizeGoalInput(input: {
  title: string
  target_amount: number
  deadline?: string | null
  icon?: string
  color?: string
  storage_bank: DbBankId
  topup_bank: DbBankId
  account_number: string
  recipient_name: string
}) {
  return {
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
}

function assertGoalFields(input: ReturnType<typeof normalizeGoalInput>): void {
  if (!input.title) {
    throw new Error('Введите название цели')
  }
  if (!Number.isFinite(input.target_amount) || input.target_amount <= 0) {
    throw new Error('Целевая сумма должна быть больше 0')
  }
  if (!isBankId(input.storage_bank) || !isBankId(input.topup_bank)) {
    throw new Error('Выберите банк из списка')
  }
  if (input.storage_bank === input.topup_bank) {
    throw new Error(
      'Переводы между своими счетами внутри одного банка не работают — выберите другой банк',
    )
  }
  if (input.account_number.length !== 16) {
    throw new Error('Номер счёта должен состоять из 16 цифр')
  }
  if (!input.recipient_name) {
    throw new Error('Укажите имя получателя')
  }
}

function sanitizeGoalUpdate(
  current: DbSavingsGoal,
  payload: DbUpdateSavingsGoal,
): {
  patch: Record<string, unknown>
  merged: DbSavingsGoal
} {
  const patch: Record<string, unknown> = {}
  const merged: DbSavingsGoal = { ...current }

  if (payload.title !== undefined) {
    const title = payload.title.trim()
    if (!title) {
      throw new Error('Введите название цели')
    }
    patch.title = title
    merged.title = title
  }
  if (payload.target_amount !== undefined) {
    const target = Number(payload.target_amount)
    if (!Number.isFinite(target) || target <= 0) {
      throw new Error('Целевая сумма должна быть больше 0')
    }
    patch.target_amount = target
    merged.target_amount = target
  }
  if (payload.deadline !== undefined) {
    const deadline = payload.deadline || null
    patch.deadline = deadline
    merged.deadline = deadline
  }
  if (payload.icon !== undefined) {
    const icon = payload.icon.trim() || 'piggy-bank'
    patch.icon = icon
    merged.icon = icon
  }
  if (payload.color !== undefined) {
    const color = payload.color.trim() || '#10b981'
    patch.color = color
    merged.color = color
  }
  if (payload.storage_bank !== undefined) {
    if (!isBankId(payload.storage_bank)) {
      throw new Error('Выберите банк копилки из списка')
    }
    patch.storage_bank = payload.storage_bank
    merged.storage_bank = payload.storage_bank
  }
  if (payload.topup_bank !== undefined) {
    if (!isBankId(payload.topup_bank)) {
      throw new Error('Выберите банк пополнения из списка')
    }
    patch.topup_bank = payload.topup_bank
    merged.topup_bank = payload.topup_bank
  }
  if (payload.account_number !== undefined) {
    const accountNumber = payload.account_number.replace(/\D/g, '')
    if (accountNumber.length !== 16) {
      throw new Error('Номер счёта должен состоять из 16 цифр')
    }
    patch.account_number = accountNumber
    merged.account_number = accountNumber
  }
  if (payload.recipient_name !== undefined) {
    const recipient = payload.recipient_name.trim()
    if (!recipient) {
      throw new Error('Укажите имя получателя')
    }
    patch.recipient_name = recipient
    merged.recipient_name = recipient
  }
  if (payload.match_card_mask !== undefined) {
    const mask =
      typeof payload.match_card_mask === 'string' && payload.match_card_mask.trim()
        ? payload.match_card_mask.trim()
        : null
    patch.match_card_mask = mask
    merged.match_card_mask = mask
  }
  if (payload.match_outflow_pattern !== undefined) {
    const pattern =
      typeof payload.match_outflow_pattern === 'string' && payload.match_outflow_pattern.trim()
        ? payload.match_outflow_pattern.trim()
        : null
    patch.match_outflow_pattern = pattern
    merged.match_outflow_pattern = pattern
  }
  if (payload.calibration_status !== undefined) {
    patch.calibration_status = mapCalibrationStatus(payload.calibration_status)
    merged.calibration_status = mapCalibrationStatus(payload.calibration_status)
  }
  if (payload.calibration_started_at !== undefined) {
    const startedAt = payload.calibration_started_at || null
    patch.calibration_started_at = startedAt
    merged.calibration_started_at = startedAt
  }
  if (payload.calibration_amount !== undefined) {
    const amount = finiteNumberOrNull(payload.calibration_amount)
    patch.calibration_amount = amount
    merged.calibration_amount = amount
  }
  if (payload.reminder_enabled !== undefined) {
    patch.reminder_enabled = payload.reminder_enabled === true
    merged.reminder_enabled = payload.reminder_enabled === true
  }
  if (payload.reminder_frequency !== undefined) {
    patch.reminder_frequency = mapReminderFrequency(payload.reminder_frequency)
    merged.reminder_frequency = mapReminderFrequency(payload.reminder_frequency)
  }
  if (payload.reminder_weekday !== undefined) {
    const weekday = finiteNumberOrNull(payload.reminder_weekday)
    if (
      weekday !== null &&
      (!Number.isInteger(weekday) || weekday < 1 || weekday > 7)
    ) {
      throw new Error('День недели должен быть от 1 до 7')
    }
    patch.reminder_weekday = weekday
    merged.reminder_weekday = weekday
  }
  if (payload.reminder_day_of_month !== undefined) {
    const day = finiteNumberOrNull(payload.reminder_day_of_month)
    if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) {
      throw new Error('День месяца должен быть от 1 до 31')
    }
    patch.reminder_day_of_month = day
    merged.reminder_day_of_month = day
  }
  if (payload.reminder_time !== undefined) {
    const time = payload.reminder_time.trim()
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new Error('Укажите время в формате ЧЧ:ММ')
    }
    patch.reminder_time = time
    merged.reminder_time = time
  }
  if (payload.reminder_amount !== undefined) {
    const amount = finiteNumberOrNull(payload.reminder_amount)
    if (amount !== null && amount < 0) {
      throw new Error('Сумма напоминания не может быть отрицательной')
    }
    patch.reminder_amount = amount
    merged.reminder_amount = amount
  }
  if (payload.next_reminder_at !== undefined) {
    const next = payload.next_reminder_at || null
    patch.next_reminder_at = next
    merged.next_reminder_at = next
  }

  return { patch, merged }
}

function transactionTimeMs(transaction: DbTransaction): number {
  const raw = transaction.occurred_at ?? transaction.created_at
  const parsed = raw ? new Date(raw).getTime() : Number.NaN
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

function findPairedOutgoing(
  goal: DbSavingsGoal,
  incoming: DbTransaction,
  transactions: readonly DbTransaction[],
): DbTransaction | null {
  const incomingTime = transactionTimeMs(incoming)
  let best: DbTransaction | null = null
  let bestDiff = Number.POSITIVE_INFINITY

  for (const candidate of transactions) {
    if (candidate.id === incoming.id) {
      continue
    }
    if (candidate.status === 'declined' || candidate.kind !== 'expense') {
      continue
    }
    if (candidate.bank !== goal.topup_bank || candidate.savings_goal_id) {
      continue
    }
    if (Math.abs(candidate.amount - incoming.amount) >= 0.01) {
      continue
    }
    const candidateTime = transactionTimeMs(candidate)
    if (!Number.isFinite(candidateTime) || !Number.isFinite(incomingTime)) {
      continue
    }
    const diff = Math.abs(candidateTime - incomingTime)
    if (diff > CALIBRATION_PAIR_WINDOW_MS || diff >= bestDiff) {
      continue
    }
    best = candidate
    bestDiff = diff
  }

  return best
}

function deriveOutflowPattern(
  outgoing: DbTransaction | null,
  goal: DbSavingsGoal,
): string | null {
  if (!outgoing) {
    return null
  }
  const merchant = outgoing.merchant_name?.trim() ?? ''
  if (merchant && merchant.toLowerCase() !== 'не разобрано') {
    return merchant.slice(0, 80)
  }
  const raw = outgoing.raw_text ?? ''
  const recipient = goal.recipient_name.trim()
  if (raw && recipient && raw.toLowerCase().includes(recipient.toLowerCase())) {
    return recipient.slice(0, 80)
  }
  const comment = outgoing.comment?.trim() ?? ''
  if (comment && comment.toLowerCase() !== 'не разобрано') {
    return comment.slice(0, 80)
  }
  return null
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
        const createdMs = new Date(row.created_at ?? row.occurred_at).getTime()
        return Number.isFinite(createdMs) && createdMs >= threshold
      })
      .toSorted(
        (a, b) =>
          new Date(b.created_at ?? b.occurred_at).getTime() -
          new Date(a.created_at ?? a.occurred_at).getTime(),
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

    const category = await ensureSavingsCategory()
    const adapter = getFinanceAdapter()

    const updatedGoal = await savingsService.updateGoal(goal.id, {
      match_card_mask: incoming.card_mask?.trim() || null,
      match_outflow_pattern: deriveOutflowPattern(outgoing, goal),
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
