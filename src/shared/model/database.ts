export type MoneyKind = 'income' | 'expense'
export type CategoryKind = MoneyKind | 'both'

export interface DbCategory {
  id: string
  name: string
  icon: string
  color: string
  kind: CategoryKind
  user_id: string | null
  created_at: string
}

export interface DbCreateCategory {
  name: string
  icon: string
  color: string
  kind: MoneyKind
  user_id?: string
}

export interface DbUpdateCategory {
  name?: string
  icon?: string
  color?: string
  kind?: CategoryKind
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
  created_at: string
  updated_at: string
}

export interface DbUpdateProfile {
  initial_balance?: number
  initial_balance_set?: boolean
  hidden_category_ids?: string[]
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
}
