// Контракт приложения: везде используем `kind`.
// В Supabase колонки public.categories и public.transactions называются `type`,
// маппинг `kind <-> type` выполняет только financeAdapter.
export type MoneyKind = 'income' | 'expense'
export type CategoryKind = MoneyKind | 'both'

export interface DbCategory {
  id: string
  name: string
  icon: string
  color: string
  kind: CategoryKind
  sort_order: number
  user_id: string | null
  created_at: string
}

export interface DbCreateCategory {
  name: string
  icon: string
  color: string
  kind: CategoryKind
  sort_order?: number
  user_id?: string
}

export interface DbUpdateCategory {
  name?: string
  icon?: string
  color?: string
  kind?: CategoryKind
  sort_order?: number
}

export type TransactionStatus = 'posted' | 'declined'

export interface DbTransaction {
  id: string
  amount: number
  kind: MoneyKind
  category_id: string | null
  category_name: string | null
  comment: string
  occurred_at: string
  is_reviewed: boolean
  created_at: string
  source?: string
  merchant_name?: string | null
  raw_text?: string | null
  bank?: DbBankId | null
  balance?: number | null
  ai_suggested_category?: boolean
  status?: TransactionStatus
  card_mask?: string | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean
}

export type DbBankId = 'mbank' | 'bakai' | 'optima' | 'demir' | 'simbank' | 'other'

export interface DbEnabledFeatures {
  bank_push: boolean
  apple_wallet: boolean
}

export interface DbProfile {
  id: string
  telegram_id: number | null
  telegram_chat_id: number | null
  username: string | null
  first_name: string | null
  avatar_url: string | null
  qr_logo_data_url: string | null
  ingest_token: string
  initial_balance: number
  initial_balance_set: boolean
  hidden_category_ids: string[]
  phone: string | null
  primary_bank: DbBankId
  tracked_banks: DbBankId[]
  enabled_features: DbEnabledFeatures
  onboarding_completed: boolean
  created_at: string
  updated_at: string
}

export interface DbUpdateProfile {
  qr_logo_data_url?: string | null
  initial_balance?: number
  initial_balance_set?: boolean
  hidden_category_ids?: string[]
  phone?: string | null
  primary_bank?: DbBankId
  tracked_banks?: DbBankId[]
  enabled_features?: DbEnabledFeatures
  onboarding_completed?: boolean
}

export interface DbCreateTransaction {
  amount: number
  kind: MoneyKind
  category_id?: string | null
  category_name?: string | null
  comment?: string
  occurred_at: string
  is_reviewed?: boolean
}

export interface DbUpdateTransaction {
  amount?: number
  kind?: MoneyKind
  category_id?: string | null
  category_name?: string | null
  comment?: string
  occurred_at?: string
  is_reviewed?: boolean
  ai_suggested_category?: boolean
  status?: TransactionStatus
  card_mask?: string | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean
  bank?: DbBankId | null
  balance?: number | null
  merchant_name?: string | null
}

export type SavingsCalibrationStatus = 'pending' | 'active' | 'skipped'
export type SavingsReminderFrequency = 'daily' | 'weekly' | 'monthly'

export interface DbSavingsGoal {
  id: string
  user_id: string
  title: string
  target_amount: number
  current_amount: number
  deadline: string | null
  icon: string
  color: string
  storage_bank: DbBankId
  topup_bank: DbBankId
  account_number: string
  recipient_name: string
  match_card_mask: string | null
  match_outflow_pattern: string | null
  calibration_status: SavingsCalibrationStatus
  calibration_started_at: string | null
  calibration_amount: number | null
  reminder_enabled: boolean
  reminder_frequency: SavingsReminderFrequency
  reminder_weekday: number | null
  reminder_day_of_month: number | null
  reminder_time: string
  reminder_amount: number | null
  next_reminder_at: string | null
  created_at: string
}

export interface DbUpdateSavingsGoal {
  title?: string
  target_amount?: number
  deadline?: string | null
  icon?: string
  color?: string
  storage_bank?: DbBankId
  topup_bank?: DbBankId
  account_number?: string
  recipient_name?: string
  match_card_mask?: string | null
  match_outflow_pattern?: string | null
  calibration_status?: SavingsCalibrationStatus
  calibration_started_at?: string | null
  calibration_amount?: number | null
  reminder_enabled?: boolean
  reminder_frequency?: SavingsReminderFrequency
  reminder_weekday?: number | null
  reminder_day_of_month?: number | null
  reminder_time?: string
  reminder_amount?: number | null
  next_reminder_at?: string | null
}

export interface DbCreateSavingsGoal {
  title: string
  target_amount: number
  deadline?: string | null
  icon?: string
  color?: string
  storage_bank: DbBankId
  topup_bank: DbBankId
  account_number: string
  recipient_name: string
}

export type SavingsTransactionType = 'deposit' | 'withdraw'

export type SavingsTransactionSource = 'manual' | 'auto'

export interface DbSavingsTransaction {
  id: string
  goal_id: string
  user_id: string
  amount: number
  type: SavingsTransactionType
  note: string
  source?: SavingsTransactionSource
  transaction_id?: string | null
  created_at: string
}

export interface DbSavingsTopupIntent {
  id: string
  user_id: string
  goal_id: string
  topup_bank: DbBankId
  amount: number | null
  created_at: string
  expires_at: string
}

export interface DbCategoryBudget {
  id: string
  user_id: string
  category_id: string
  monthly_limit: number
  created_at: string
}

export type DebtDirection = 'owed_to_me' | 'i_owe'
export type DebtStatus = 'open' | 'settled'

export interface DbDebt {
  id: string
  user_id: string
  person_name: string
  amount: number
  remaining_amount: number
  direction: DebtDirection
  transaction_id: string | null
  note: string
  status: DebtStatus
  created_at: string
  settled_at: string | null
}

export interface DbCreateDebt {
  person_name: string
  amount: number
  direction: DebtDirection
  transaction_id?: string | null
  note?: string
}

export interface WeeklyDigestPayload {
  period_start: string
  period_end: string
  expense_current: number
  expense_previous: number
  expense_delta_percent: number | null
  top_category: { name: string; amount: number } | null
  largest_purchase: {
    amount: number
    merchant_name: string | null
    category_name: string | null
    comment: string
    occurred_at: string
  } | null
  uncategorized_count: number
  generated_at?: string
}

export interface DbWeeklyDigest {
  id: string
  user_id: string
  period_start: string
  period_end: string
  payload: WeeklyDigestPayload
  created_at: string
}
