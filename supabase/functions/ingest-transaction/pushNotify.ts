// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { sendPushNotification } from '../_shared/notifications.ts'
import {
  formatAmount,
  isCategoryUndefined,
  isSavingsCategoryName,
  type TransactionPayload,
} from './types.ts'

export async function maybeSendPush(
  admin: SupabaseClient,
  userId: string,
  transaction: Record<string, unknown>,
  payload: TransactionPayload,
): Promise<void> {
  const transactionId =
    typeof transaction.id === 'string' ? transaction.id : String(transaction.id ?? '')
  if (!transactionId) {
    return
  }

  if (
    payload.status === 'declined' ||
    transaction.status === 'declined' ||
    payload.savings_goal_id ||
    transaction.savings_goal_id ||
    isSavingsCategoryName(payload.category_name) ||
    isSavingsCategoryName(transaction.category_name)
  ) {
    return
  }

  const amountText = formatAmount(payload.amount)
  const comment = typeof transaction.comment === 'string' ? transaction.comment : payload.comment
  const merchantName =
    typeof transaction.merchant_name === 'string' && transaction.merchant_name.trim()
      ? transaction.merchant_name.trim()
      : (payload.merchant_name ?? '')

  let notification: {
    title: string
    body: string
    url: string
    transactionId: string
    kind: string
  } | null = null

  if (
    payload.source === 'apple_wallet' &&
    transaction.ai_suggested_category === true &&
    comment.trim() === '' &&
    merchantName
  ) {
    const categoryName =
      typeof transaction.category_name === 'string' && transaction.category_name.trim()
        ? transaction.category_name.trim()
        : payload.category_name
    notification = {
      title: `${merchantName} · ${amountText} сом`,
      body: `Категория: ${categoryName}. Нажмите, чтобы вписать, что это было`,
      url: `/?tx=${encodeURIComponent(transactionId)}`,
      transactionId,
      kind: 'apple_wallet_note',
    }
  } else if (
    payload.source === 'bank_push' &&
    isCategoryUndefined(transaction.category_id, transaction.category_name)
  ) {
    notification = {
      title: 'Выберите категорию',
      body: `Выберите категорию по оплате ${amountText} сом`,
      url: `/?tx=${encodeURIComponent(transactionId)}`,
      transactionId,
      kind: 'bank_push_category',
    }
  }

  if (!notification) {
    return
  }

  try {
    await sendPushNotification(admin, userId, notification)
  } catch (error) {
    console.error('sendPushNotification failed', error)
  }
}
