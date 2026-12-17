import type { DbBankId, MoneyKind } from '@/shared/model/database'

export type TransactionKind = MoneyKind

export interface Transaction {
  id: string
  amount: number
  kind: TransactionKind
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
  status?: 'posted' | 'declined'
  card_mask?: string | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean
}

export interface CreateTransactionDTO {
  amount: number
  kind: TransactionKind
  category_id?: string | null
  category_name?: string | null
  comment?: string
  occurred_at: string
  is_reviewed?: boolean
}

export interface UpdateTransactionDTO {
  amount?: number
  kind?: TransactionKind
  category_id?: string | null
  category_name?: string | null
  comment?: string
  occurred_at?: string
  is_reviewed?: boolean
  ai_suggested_category?: boolean
}

export type TransactionFilter = 'all' | 'income' | 'expense'
