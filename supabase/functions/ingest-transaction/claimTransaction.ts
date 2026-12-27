// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { HttpError } from '../_shared/http.ts'
import { resolveAppleWalletCategory } from './aiCategorizer.ts'
import {
  DEDUP_WINDOW_MINUTES,
  isCategoryUndefined,
  isMissingRpcError,
  isRecord,
  isSavingsCategoryName,
  isUnsortedCategoryName,
  trimOrEmpty,
  type ClaimOutcome,
  type TransactionPayload,
  type TransactionType,
  type UserCategory,
} from './types.ts'

// --- Дедупликация apple_wallet + bank_push ---

function parseClaimOutcome(data: unknown): ClaimOutcome | null {
  let value = data
  if (Array.isArray(value)) {
    value = value[0]
  }
  if (!isRecord(value)) {
    return null
  }
  const transaction = isRecord(value.transaction) ? value.transaction : null
  if (!transaction) {
    return null
  }
  return {
    merged: value.merged === true,
    transaction,
  }
}

export async function claimTransactionViaRpc(
  admin: SupabaseClient,
  userId: string,
  payload: TransactionPayload,
  isReviewed: boolean,
): Promise<ClaimOutcome | null> {
  const { data, error } = await admin.rpc('ingest_claim_transaction', {
    p_user_id: userId,
    p_source: payload.source,
    p_type: payload.type,
    p_amount: payload.amount,
    p_currency: payload.currency,
    p_category_id: payload.category_id,
    p_category_name: payload.category_name,
    p_comment: payload.comment,
    p_occurred_at: payload.occurred_at,
    p_merchant_name: payload.merchant_name,
    p_raw_text: payload.raw_text,
    p_ai_suggested_category: payload.ai_suggested_category,
    p_is_reviewed: isReviewed,
    p_bank: payload.bank ?? null,
    p_balance: payload.balance ?? null,
    p_status: payload.status,
    p_card_mask: payload.card_mask,
    p_savings_goal_id: payload.savings_goal_id ?? null,
    p_exclude_from_bank_balance: payload.exclude_from_bank_balance === true,
  })

  if (error) {
    if (isMissingRpcError(error)) {
      console.warn('ingest_claim_transaction RPC недоступна, используется fallback', error.message)
      return null
    }
    throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
  }

  const outcome = parseClaimOutcome(data)
  if (!outcome) {
    console.error('ingest_claim_transaction returned unexpected payload', data)
    throw new HttpError(500, 'Некорректный ответ ingest_claim_transaction')
  }
  return outcome
}

export async function claimTransactionFallback(
  admin: SupabaseClient,
  userId: string,
  payload: TransactionPayload,
  isReviewed: boolean,
): Promise<ClaimOutcome> {
  if (payload.status === 'declined') {
    const { data, error } = await admin
      .from('transactions')
      .insert({
        user_id: userId,
        ...payload,
        is_reviewed: isReviewed,
      })
      .select('*')
      .single()
    if (error) {
      throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
    }
    return { merged: false, transaction: data as Record<string, unknown> }
  }

  const since = new Date(Date.now() - DEDUP_WINDOW_MINUTES * 60 * 1000).toISOString()
  const { data: existing, error: lookupError } = await admin
    .from('transactions')
    .select('*')
    .eq('user_id', userId)
    .eq('amount', payload.amount)
    .eq('type', payload.type)
    .neq('status', 'declined')
    .in('source', ['apple_wallet', 'bank_push'])
    .neq('source', payload.source)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (lookupError) {
    throw new HttpError(500, `Не удалось проверить дубли: ${lookupError.message}`)
  }

  if (existing) {
    const updates: Record<string, unknown> = {
      source: 'apple_wallet+bank',
    }

    if (!trimOrEmpty(existing.raw_text) && payload.raw_text) {
      updates.raw_text = payload.raw_text
    }
    if (!trimOrEmpty(existing.merchant_name) && payload.merchant_name) {
      updates.merchant_name = payload.merchant_name
    }
    if (!trimOrEmpty(existing.bank) && payload.bank) {
      updates.bank = payload.bank
    }
    if (
      (existing.balance === null || existing.balance === undefined) &&
      payload.balance !== null &&
      payload.balance !== undefined
    ) {
      updates.balance = payload.balance
    }
    if (!trimOrEmpty(existing.card_mask) && payload.card_mask) {
      updates.card_mask = payload.card_mask
    }
    if (!existing.savings_goal_id && payload.savings_goal_id) {
      updates.savings_goal_id = payload.savings_goal_id
    }
    if (payload.exclude_from_bank_balance === true) {
      updates.exclude_from_bank_balance = true
    }
    if (payload.status === 'posted' && existing.status === 'declined') {
      updates.status = 'posted'
    }

    if (
      isCategoryUndefined(existing.category_id, existing.category_name) &&
      payload.category_id &&
      payload.category_name.trim() !== '' &&
      !isUnsortedCategoryName(payload.category_name)
    ) {
      updates.category_id = payload.category_id
      updates.category_name = payload.category_name
      updates.ai_suggested_category = payload.ai_suggested_category
      updates.is_reviewed = false
    }

    if (payload.savings_goal_id) {
      updates.savings_goal_id = payload.savings_goal_id
      updates.is_reviewed = true
      updates.ai_suggested_category = false
      updates.comment = payload.comment
      if (payload.category_id || payload.category_name) {
        updates.category_id = payload.category_id ?? existing.category_id ?? null
        updates.category_name = payload.category_name || existing.category_name
      }
      if (payload.exclude_from_bank_balance === true) {
        updates.balance = null
      }
    }

    const { data: updated, error: updateError } = await admin
      .from('transactions')
      .update(updates)
      .eq('id', existing.id)
      .eq('user_id', userId)
      .select('*')
      .single()

    if (updateError) {
      throw new HttpError(500, `Не удалось объединить операцию: ${updateError.message}`)
    }

    return { merged: true, transaction: updated as Record<string, unknown> }
  }

  const { data, error: insertError } = await admin
    .from('transactions')
    .insert({
      user_id: userId,
      ...payload,
      is_reviewed: isReviewed,
    })
    .select('*')
    .single()

  if (insertError) {
    throw new HttpError(500, `Не удалось сохранить операцию: ${insertError.message}`)
  }

  return { merged: false, transaction: data as Record<string, unknown> }
}

export async function finalizeMergedTransaction(
  admin: SupabaseClient,
  userId: string,
  transaction: Record<string, unknown>,
  payload: TransactionPayload,
  categories: UserCategory[],
  allCategories: UserCategory[],
  aiAttemptedMerchant: string | null,
): Promise<Record<string, unknown>> {
  const transactionId =
    typeof transaction.id === 'string' ? transaction.id : String(transaction.id ?? '')
  if (!transactionId) {
    return transaction
  }

  // Операции копилки уже категоризированы и не должны переразбираться.
  if (
    isSavingsCategoryName(transaction.category_name) ||
    isSavingsCategoryName(payload.category_name) ||
    transaction.savings_goal_id ||
    payload.savings_goal_id
  ) {
    return transaction
  }

  if (!isCategoryUndefined(transaction.category_id, transaction.category_name)) {
    return transaction
  }

  const merchantName = trimOrEmpty(transaction.merchant_name)
  if (!merchantName) {
    return transaction
  }

  const type: TransactionType = transaction.type === 'income' ? 'income' : 'expense'
  const mergedPayload: TransactionPayload = {
    ...payload,
    type,
    amount: Number(transaction.amount ?? payload.amount),
    comment: typeof transaction.comment === 'string' ? transaction.comment : payload.comment,
    category_id: null,
    category_name: 'Не разобрано',
    ai_suggested_category: false,
    merchant_name: merchantName,
  }

  const resolution = await resolveAppleWalletCategory(
    admin,
    userId,
    mergedPayload,
    undefined,
    categories,
    allCategories,
    aiAttemptedMerchant,
  )

  if (!resolution.resolved) {
    return transaction
  }

  const { data, error } = await admin
    .from('transactions')
    .update({
      category_id: resolution.categoryId,
      category_name: resolution.categoryName,
      ai_suggested_category: resolution.aiSuggested,
      is_reviewed: false,
    })
    .eq('id', transactionId)
    .eq('user_id', userId)
    .select('*')
    .single()

  if (error) {
    console.error('Не удалось обновить категорию объединённой операции', error.message)
    return transaction
  }

  return data as Record<string, unknown>
}
