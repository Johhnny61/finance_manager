// deno-lint-ignore-file no-import-prefix

import type { BankId } from '../_shared/bankNotification.ts'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ingest-token',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
}

export const MAX_BODY_BYTES = 64 * 1024
export const AUTO_CATEGORY_LABEL = '✨ Авто (по правилам)'
export const UNSORTED_CATEGORY_NAME = 'не разобрано'
export const UNSORTED_CATEGORY_NAMES = new Set([UNSORTED_CATEGORY_NAME, 'без категории'])
export const GEMINI_MODEL = 'gemini-3.1-flash-lite'
export const GEMINI_TIMEOUT_MS = 9000
export const DEDUP_WINDOW_MINUTES = 3
export const MAX_MERCHANT_LENGTH = 200
export const MAX_RAW_TEXT_LENGTH = 2000
export const AUTO_SOURCES = new Set(['apple_wallet', 'bank_push'])

export type TransactionType = 'income' | 'expense'

export interface TransactionPayload {
  type: TransactionType
  amount: number
  currency: string
  category_id: string | null
  category_name: string
  comment: string
  source: string
  merchant_name: string | null
  raw_text: string | null
  bank?: BankId | null
  balance?: number | null
  ai_suggested_category: boolean
  occurred_at: string
  status: 'posted' | 'declined'
  card_mask: string | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean
}

export interface ParsedBankMeta {
  bank: BankId | null
  balance: number | null
}

export interface BuiltTransaction {
  payload: TransactionPayload
  explicitCategoryName: string | undefined
  keywordCategory: string | null
  bankMeta?: ParsedBankMeta
}

export interface CategoryRule {
  category: string
  keywords: string[]
}

export interface UserCategory {
  id: string
  name: string
  type: TransactionType | 'both'
  isUserOwned: boolean
}

export interface CategoryResolution {
  categoryId: string | null
  categoryName: string
  aiSuggested: boolean
  resolved: boolean
  aiAttempted: boolean
}

export interface ClaimOutcome {
  merged: boolean
  transaction: Record<string, unknown>
}

export function isUnsortedCategoryName(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    UNSORTED_CATEGORY_NAMES.has(value.trim().toLowerCase())
  )
}

export function isSavingsCategoryName(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'копилка'
}

export function isCategoryUndefined(categoryId: unknown, categoryName: unknown): boolean {
  const id = typeof categoryId === 'string' ? categoryId.trim() : ''
  if (!id) {
    return true
  }
  const name = typeof categoryName === 'string' ? categoryName.trim().toLowerCase() : ''
  return name === '' || isUnsortedCategoryName(name)
}

export function trimOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function formatAmount(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value)
  }
  return String(Math.round(value * 100) / 100)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isMissingRpcError(error: { code?: string | null; message?: string | null }): boolean {
  const code = error.code ?? ''
  const message = (error.message ?? '').toLowerCase()
  if (code === 'PGRST202' || code === '42883') {
    return true
  }
  return (
    message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'))
  )
}

export function jsonWithCors(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}
