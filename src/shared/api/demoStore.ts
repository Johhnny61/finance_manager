import type {
  DbBankId,
  DbCategory,
  DbCategoryBudget,
  DbDebt,
  DbEnabledFeatures,
  DbProfile,
  DbSavingsGoal,
  DbSavingsTopupIntent,
  DbSavingsTransaction,
  DbTransaction,
  DbWeeklyDigest,
} from '@/shared/model/database'
import { DEMO_CATEGORIES, DEMO_TRANSACTIONS } from './demoSeed'
import { notifyFinanceChanges } from './financeEvents'

const CATEGORIES_KEY = 'finance.demo.categories'
const TRANSACTIONS_KEY = 'finance.demo.transactions'
const PROFILE_KEY = 'finance.demo.profile'
const SAVINGS_GOALS_KEY = 'finance.demo.savingsGoals'
const SAVINGS_TRANSACTIONS_KEY = 'finance.demo.savingsTransactions'
const SAVINGS_TOPUP_INTENTS_KEY = 'finance.demo.savingsTopupIntents'
const CATEGORY_BUDGETS_KEY = 'finance.demo.categoryBudgets'
const DEBTS_KEY = 'finance.demo.debts'
const WEEKLY_DIGESTS_KEY = 'finance.demo.weeklyDigests'

export const DEMO_USER_ID = 'demo-user'

const DEMO_BANK_IDS: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'optima',
  'demir',
  'simbank',
  'other',
]

function isDemoBankId(value: unknown): value is DbBankId {
  return typeof value === 'string' && (DEMO_BANK_IDS as readonly string[]).includes(value)
}

function normalizeDemoFeatures(value: unknown): DbEnabledFeatures {
  const record =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null

  return {
    bank_push: typeof record?.bank_push === 'boolean' ? record.bank_push : true,
    apple_wallet: typeof record?.apple_wallet === 'boolean' ? record.apple_wallet : false,
  }
}

function normalizeDemoTrackedBanks(value: unknown): DbBankId[] {
  if (!Array.isArray(value)) {
    return ['mbank']
  }

  const valid = Array.from(new Set(value.filter(isDemoBankId)))
  return valid.length > 0 ? valid : ['mbank']
}

const DEFAULT_DEMO_PROFILE: DbProfile = {
  id: 'demo-profile',
  telegram_id: null,
  telegram_chat_id: null,
  username: null,
  first_name: 'Demo',
  avatar_url: null,
  qr_logo_data_url: null,
  ingest_token: '',
  initial_balance: 0,
  initial_balance_set: false,
  hidden_category_ids: [],
  phone: null,
  primary_bank: 'mbank',
  tracked_banks: ['mbank', 'bakai', 'optima', 'simbank'],
  enabled_features: { bank_push: true, apple_wallet: false },
  onboarding_completed: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

function readJson<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key)
  if (!raw) {
    return fallback
  }

  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value))
  notifyFinanceChanges()
}

function ensureSeeded(): void {
  if (!localStorage.getItem(CATEGORIES_KEY)) {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(DEMO_CATEGORIES))
  }
  if (!localStorage.getItem(TRANSACTIONS_KEY)) {
    localStorage.setItem(TRANSACTIONS_KEY, JSON.stringify(DEMO_TRANSACTIONS))
  }
}

export function getDemoCategories(): DbCategory[] {
  ensureSeeded()
  return readJson<DbCategory[]>(CATEGORIES_KEY, DEMO_CATEGORIES).map((category, index) => ({
    ...category,
    sort_order:
      typeof category.sort_order === 'number' && Number.isFinite(category.sort_order)
        ? category.sort_order
        : index,
    user_id: category.user_id ?? null,
  }))
}

export function getDemoTransactions(): DbTransaction[] {
  ensureSeeded()
  return readJson<DbTransaction[]>(TRANSACTIONS_KEY, DEMO_TRANSACTIONS).map((row) => ({
    ...row,
    status: row.status === 'declined' ? 'declined' : 'posted',
    card_mask: row.card_mask ?? null,
    savings_goal_id: row.savings_goal_id ?? null,
    exclude_from_bank_balance: row.exclude_from_bank_balance === true,
  }))
}

export function setDemoCategories(rows: DbCategory[]): void {
  writeJson(CATEGORIES_KEY, rows)
}

export function setDemoTransactions(rows: DbTransaction[]): void {
  writeJson(TRANSACTIONS_KEY, rows)
}

export function getDemoProfile(): DbProfile {
  const raw = localStorage.getItem(PROFILE_KEY)
  if (!raw) {
    return { ...DEFAULT_DEMO_PROFILE }
  }

  try {
    const parsed = JSON.parse(raw) as Partial<DbProfile>
    return {
      ...DEFAULT_DEMO_PROFILE,
      ...parsed,
      qr_logo_data_url:
        typeof parsed.qr_logo_data_url === 'string' &&
        parsed.qr_logo_data_url.startsWith('data:image/')
          ? parsed.qr_logo_data_url
          : null,
      initial_balance:
        typeof parsed.initial_balance === 'number' && Number.isFinite(parsed.initial_balance)
          ? parsed.initial_balance
          : 0,
      initial_balance_set: parsed.initial_balance_set === true,
      hidden_category_ids: Array.isArray(parsed.hidden_category_ids)
        ? parsed.hidden_category_ids.filter((id): id is string => typeof id === 'string')
        : [],
      phone:
        typeof parsed.phone === 'string' && parsed.phone.trim().length > 0
          ? parsed.phone.trim()
          : null,
      telegram_chat_id:
        typeof parsed.telegram_chat_id === 'number' && Number.isFinite(parsed.telegram_chat_id)
          ? parsed.telegram_chat_id
          : null,
      primary_bank: isDemoBankId(parsed.primary_bank) ? parsed.primary_bank : 'mbank',
      tracked_banks: normalizeDemoTrackedBanks(parsed.tracked_banks),
      enabled_features: normalizeDemoFeatures(parsed.enabled_features),
      onboarding_completed:
        typeof parsed.onboarding_completed === 'boolean'
          ? parsed.onboarding_completed
          : DEFAULT_DEMO_PROFILE.onboarding_completed,
    }
  } catch {
    return { ...DEFAULT_DEMO_PROFILE }
  }
}

export function setDemoProfile(profile: DbProfile): void {
  writeJson(PROFILE_KEY, profile)
}

function normalizeDemoSavingsGoal(row: DbSavingsGoal): DbSavingsGoal {
  const calibrationStatus =
    row.calibration_status === 'active' || row.calibration_status === 'skipped'
      ? row.calibration_status
      : 'pending'
  const reminderFrequency =
    row.reminder_frequency === 'weekly' || row.reminder_frequency === 'monthly'
      ? row.reminder_frequency
      : 'daily'
  return {
    ...row,
    match_card_mask: row.match_card_mask ?? null,
    match_outflow_pattern: row.match_outflow_pattern ?? null,
    calibration_status: calibrationStatus,
    calibration_started_at: row.calibration_started_at ?? null,
    calibration_amount:
      typeof row.calibration_amount === 'number' && Number.isFinite(row.calibration_amount)
        ? row.calibration_amount
        : null,
    reminder_enabled: row.reminder_enabled === true,
    reminder_frequency: reminderFrequency,
    reminder_weekday:
      typeof row.reminder_weekday === 'number' && Number.isFinite(row.reminder_weekday)
        ? row.reminder_weekday
        : null,
    reminder_day_of_month:
      typeof row.reminder_day_of_month === 'number' && Number.isFinite(row.reminder_day_of_month)
        ? row.reminder_day_of_month
        : null,
    reminder_time:
      typeof row.reminder_time === 'string' && /^\d{2}:\d{2}$/.test(row.reminder_time)
        ? row.reminder_time
        : '20:00',
    reminder_amount:
      typeof row.reminder_amount === 'number' && Number.isFinite(row.reminder_amount)
        ? row.reminder_amount
        : null,
    next_reminder_at: row.next_reminder_at ?? null,
  }
}

export function getDemoSavingsGoals(): DbSavingsGoal[] {
  return readJson<DbSavingsGoal[]>(SAVINGS_GOALS_KEY, []).map(normalizeDemoSavingsGoal)
}

export function setDemoSavingsGoals(rows: DbSavingsGoal[]): void {
  writeJson(SAVINGS_GOALS_KEY, rows)
}

export function getDemoSavingsTransactions(): DbSavingsTransaction[] {
  return readJson<DbSavingsTransaction[]>(SAVINGS_TRANSACTIONS_KEY, []).map((row) => ({
    ...row,
    source: row.source === 'auto' ? 'auto' : 'manual',
    transaction_id: row.transaction_id ?? null,
  }))
}

export function setDemoSavingsTransactions(rows: DbSavingsTransaction[]): void {
  writeJson(SAVINGS_TRANSACTIONS_KEY, rows)
}

export function getDemoSavingsTopupIntents(): DbSavingsTopupIntent[] {
  return readJson<DbSavingsTopupIntent[]>(SAVINGS_TOPUP_INTENTS_KEY, []).map((row) => ({
    ...row,
    user_id: String(row.user_id ?? DEMO_USER_ID),
    goal_id: String(row.goal_id ?? ''),
    topup_bank: isDemoBankId(row.topup_bank) ? row.topup_bank : 'other',
    amount:
      typeof row.amount === 'number' && Number.isFinite(row.amount)
        ? row.amount
        : null,
    created_at: row.created_at ?? new Date().toISOString(),
    expires_at: row.expires_at ?? new Date().toISOString(),
  }))
}

export function setDemoSavingsTopupIntents(rows: DbSavingsTopupIntent[]): void {
  writeJson(SAVINGS_TOPUP_INTENTS_KEY, rows)
}

export function getDemoCategoryBudgets(): DbCategoryBudget[] {
  return readJson<DbCategoryBudget[]>(CATEGORY_BUDGETS_KEY, [])
}

export function setDemoCategoryBudgets(rows: DbCategoryBudget[]): void {
  writeJson(CATEGORY_BUDGETS_KEY, rows)
}

export function getDemoDebts(): DbDebt[] {
  return readJson<DbDebt[]>(DEBTS_KEY, [])
}

export function setDemoDebts(rows: DbDebt[]): void {
  writeJson(DEBTS_KEY, rows)
}

export function getDemoWeeklyDigests(): DbWeeklyDigest[] {
  return readJson<DbWeeklyDigest[]>(WEEKLY_DIGESTS_KEY, [])
}

export function setDemoWeeklyDigests(rows: DbWeeklyDigest[]): void {
  writeJson(WEEKLY_DIGESTS_KEY, rows)
}
