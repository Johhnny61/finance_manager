// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { sendPushNotification } from '../_shared/notifications.ts'
import {
  formatAmount,
  isSavingsCategoryName,
  type TransactionPayload,
} from './types.ts'

function normalizeDebtPersonName(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function isDebtAmountMatch(left: number, right: number): boolean {
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) < 0.01
}

/**
 * Входящий перевод может быть возвратом долга. Не закрываем долг автоматически —
 * показываем уведомление с подтверждением закрытия в 1 тап.
 */
export async function maybeNotifyDebtRepayment(
  admin: SupabaseClient,
  userId: string,
  transaction: Record<string, unknown>,
  payload: TransactionPayload,
): Promise<void> {
  try {
    if (payload.type !== 'income') {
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
    const transactionId =
      typeof transaction.id === 'string' ? transaction.id : String(transaction.id ?? '')
    if (!transactionId) {
      return
    }
    const amountRaw =
      typeof transaction.amount === 'number' ? transaction.amount : payload.amount
    const amount = Number(amountRaw)
    if (!Number.isFinite(amount) || amount <= 0) {
      return
    }

    const haystack = normalizeDebtPersonName(
      [
        payload.merchant_name ?? '',
        typeof transaction.merchant_name === 'string' ? transaction.merchant_name : '',
        payload.comment ?? '',
        typeof transaction.comment === 'string' ? transaction.comment : '',
        payload.raw_text ?? '',
        typeof transaction.raw_text === 'string' ? transaction.raw_text : '',
      ]
        .filter(Boolean)
        .join(' '),
    )

    const { data, error } = await admin
      .from('debts')
      .select('id, person_name, amount, remaining_amount, direction')
      .eq('user_id', userId)
      .eq('status', 'open')
      .eq('direction', 'owed_to_me')

    if (error) {
      console.error('debts lookup failed', error.message)
      return
    }

    let matched: Record<string, unknown> | null = null
    let bestScore = -1

    for (const rawRow of (data ?? []) as Array<Record<string, unknown>>) {
      const remainingAmount = Number(rawRow.remaining_amount ?? 0)
      const totalAmount = Number(rawRow.amount ?? 0)
      const amountMatch =
        isDebtAmountMatch(remainingAmount, amount) ||
        isDebtAmountMatch(totalAmount, amount)
      const personName = normalizeDebtPersonName(String(rawRow.person_name ?? ''))
      const nameMatch =
        personName.length >= 2 &&
        haystack.length > 0 &&
        ` ${haystack} `.includes(` ${personName} `)
      if (!amountMatch && !nameMatch) {
        continue
      }
      const score = (amountMatch ? 2 : 0) + (nameMatch ? 2 : 0)
      if (score > bestScore) {
        bestScore = score
        matched = rawRow
      }
    }

    if (!matched) {
      return
    }

    const debtId = String(matched.id ?? '')
    if (!debtId) {
      return
    }
    const personName = String(matched.person_name ?? '').trim() || 'знакомый'
    const amountText = formatAmount(amount)
    const url = `/debts?confirm=${encodeURIComponent(debtId)}&tx=${encodeURIComponent(transactionId)}`

    await sendPushNotification(admin, userId, {
      title: `Похоже, ${personName} вернул долг ${amountText} сом — закрыть?`,
      body: 'Нажмите, чтобы подтвердить возврат долга.',
      url,
      transactionId,
      kind: 'debt_repayment',
    })
  } catch (error) {
    console.error('maybeNotifyDebtRepayment failed', error)
  }
}
