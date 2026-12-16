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
  kind: MoneyKind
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
}

export type DbBankId = 'mbank' | 'bakai' | 'optima' | 'demir' | 'kicb' | 'simbank' | 'other'

export interface DbEnabledFeatures {
  bank_push: boolean
  apple_wallet: boolean
}

export interface DbProfile {
  id: string
  telegram_id: number | null
  username: string | null
  first_name: string | null
  avatar_url: string | null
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
}
