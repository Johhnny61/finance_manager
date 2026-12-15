/**
 * Карта файла:
 * - parseTransactions — вызов Edge Function parse-transactions (Gemini)
 * - санитизация ответа и локальный fallback в demo-режиме
 */

import type { Category } from '@/modules/categories'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import type { ParsedTransaction } from '../model/parsedTransaction'
import type { TransactionKind } from '../model/types'
import { localParseTransactions } from '../lib/localParse'

function localIsoWithOffset(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const offset = Math.abs(offsetMinutes)
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(offset / 60))}:${pad(offset % 60)}`
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickFallbackCategory(
  type: TransactionKind,
  categories: Category[],
): Category | undefined {
  const available = categories.filter(
    (category) => category.kind === type || category.kind === 'both',
  )
  const generic = available.find((category) => {
    const name = category.name.trim().toLowerCase()
    return name === 'прочее' || name === 'другое' || name === 'не разобрано'
  })
  return generic ?? available[0] ?? categories[0]
}

function sanitizeResponse(
  payload: unknown,
  categories: Category[],
): ParsedTransaction[] {
  const rows = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.transactions)
      ? payload.transactions
      : []

  const operations: ParsedTransaction[] = []

  for (const row of rows) {
    if (!isRecord(row)) {
      continue
    }

    const type: TransactionKind = row.type === 'income' ? 'income' : 'expense'
    const amountRaw = typeof row.amount === 'number' ? row.amount : Number(row.amount)
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      continue
    }

    const allowed = categories.filter(
      (category) => category.kind === type || category.kind === 'both',
    )
    const requestedId = typeof row.category_id === 'string' ? row.category_id : ''
    const category =
      allowed.find((item) => item.id === requestedId) ??
      pickFallbackCategory(type, categories)
    if (!category) {
      continue
    }

    const occurredAtRaw = typeof row.occurred_at === 'string' ? row.occurred_at : ''
    const occurredAt = new Date(occurredAtRaw)
    const comment = typeof row.comment === 'string' ? row.comment.trim().slice(0, 200) : ''

    operations.push({
      type,
      amount: Math.round(amountRaw * 100) / 100,
      category_id: category.id,
      comment: comment || category.name,
      occurred_at: Number.isNaN(occurredAt.getTime())
        ? new Date().toISOString()
        : occurredAt.toISOString(),
    })
  }

  return operations
}

export async function parseTransactions(
  text: string,
  categories: Category[],
): Promise<ParsedTransaction[]> {
  const trimmed = text.trim()
  if (!trimmed) {
    return []
  }

  if (!isSupabaseConfigured()) {
    return localParseTransactions(trimmed, categories)
  }

  const { data, error } = await getSupabaseClient().functions.invoke('parse-transactions', {
    body: {
      text: trimmed,
      currentDate: localIsoWithOffset(),
      categories: categories.map((category) => ({
        id: category.id,
        name: category.name,
        type: category.kind,
      })),
    },
  })

  if (error) {
    throw error
  }

  return sanitizeResponse(data, categories)
}

/** Резервный локальный разбор, если Edge Function недоступна. */
export function parseTransactionsLocally(
  text: string,
  categories: Category[],
): ParsedTransaction[] {
  return localParseTransactions(text.trim(), categories)
}
