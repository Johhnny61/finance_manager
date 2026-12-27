/**
 * Чистые мапперы, валидация полей цели копилки и поиск парной исходящей операции.
 */

import type {
  DbBankId,
  DbSavingsGoal,
  DbSavingsTopupIntent,
  DbSavingsTransaction,
  DbTransaction,
  DbUpdateSavingsGoal,
  SavingsCalibrationStatus,
  SavingsReminderFrequency,
} from '@/shared/model/database'
import { sanitizeOutflowPattern } from '@/shared/lib/outflowPattern'

const BANK_IDS: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'demir',
  'other',
]

const CALIBRATION_PAIR_WINDOW_MS = 5 * 60 * 1000
const TOPUP_INTENT_TTL_MS = 10 * 60 * 1000

export function isBankId(value: unknown): value is DbBankId {
  return typeof value === 'string' && (BANK_IDS as readonly string[]).includes(value)
}

export function finiteNumberOrNull(value: unknown): number | null {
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

export function mapGoalRow(row: Record<string, unknown>): DbSavingsGoal {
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
    match_outflow_pattern: sanitizeOutflowPattern(
      typeof row.match_outflow_pattern === 'string' ? row.match_outflow_pattern : null,
    ),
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

export function mapSavingsTxRow(row: Record<string, unknown>): DbSavingsTransaction {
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

export function mapTopupIntentRow(row: Record<string, unknown>): DbSavingsTopupIntent {
  const amount = finiteNumberOrNull(row.amount)
  return {
    id: String(row.id),
    user_id: String(row.user_id ?? ''),
    goal_id: String(row.goal_id ?? ''),
    topup_bank: isBankId(row.topup_bank) ? row.topup_bank : 'other',
    amount: amount !== null && amount > 0 ? amount : null,
    created_at:
      typeof row.created_at === 'string' && row.created_at
        ? row.created_at
        : new Date().toISOString(),
    expires_at:
      typeof row.expires_at === 'string' && row.expires_at
        ? row.expires_at
        : new Date(Date.now() + TOPUP_INTENT_TTL_MS).toISOString(),
  }
}

export function normalizeGoalInput(input: {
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

export function assertGoalFields(input: ReturnType<typeof normalizeGoalInput>): void {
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

export function sanitizeGoalUpdate(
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
    const pattern = sanitizeOutflowPattern(payload.match_outflow_pattern)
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

export function findPairedOutgoing(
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

const GENERIC_OUTFLOW_NAME_WORDS = new Set([
  'qr',
  'pay',
  'purchase',
  'payment',
  'transfer',
  'topup',
  'top-up',
  'mb',
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'demir',
  'kg',
  'kgs',
  'card',
  'cards',
  'elqr',
  'dt',
  'перевод',
  'перевода',
  'переводы',
  'по',
  'в',
  'во',
  'на',
  'с',
  'со',
  'для',
  'из',
  'от',
  'к',
  'ко',
  'и',
  'оплата',
  'оплаты',
  'оплату',
  'платеж',
  'платёж',
  'пополнение',
  'пополнения',
  'пополнить',
  'копилка',
  'копилки',
  'копилку',
  'копилке',
  'счет',
  'счета',
  'счёта',
  'счёт',
  'карта',
  'карты',
  'карту',
  'не',
  'разобрано',
  'без',
  'категории',
])

function normalizeNameText(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
}

/** Уникальное имя получателя/мерчанта: без общих банковских слов и масок. */
function uniqueOutflowName(value: string | null | undefined): string | null {
  const sanitized = sanitizeOutflowPattern(value)
  if (!sanitized) {
    return null
  }
  const tokens = normalizeNameText(sanitized)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  const uniqueTokens = tokens.filter(
    (token) =>
      !/^\d+$/.test(token) &&
      !GENERIC_OUTFLOW_NAME_WORDS.has(token) &&
      /\p{L}{2}/u.test(token),
  )
  if (uniqueTokens.length === 0) {
    return null
  }
  return sanitized.slice(0, 80)
}

export function deriveOutflowPattern(
  outgoing: DbTransaction | null,
  goal: DbSavingsGoal,
): string | null {
  if (!outgoing) {
    return null
  }
  const merchant = uniqueOutflowName(outgoing.merchant_name)
  if (merchant) {
    return merchant
  }
  const recipient = goal.recipient_name.trim()
  const normalizedRecipient = normalizeNameText(recipient)
  if (!normalizedRecipient) {
    return null
  }
  const raw = outgoing.raw_text ?? ''
  if (raw && normalizeNameText(raw).includes(normalizedRecipient)) {
    const pattern = uniqueOutflowName(recipient)
    if (pattern) {
      return pattern
    }
  }
  const comment = outgoing.comment ?? ''
  if (comment && normalizeNameText(comment).includes(normalizedRecipient)) {
    const pattern = uniqueOutflowName(recipient)
    if (pattern) {
      return pattern
    }
  }
  return null
}
