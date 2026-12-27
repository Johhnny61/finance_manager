// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type {
  AutomationGoal,
  AutomationTransaction,
  SavingsEffectPlan,
  SavingsTopupIntent,
} from '../_shared/savingsAutomation.ts'
import { isMissingRpcError, type UserCategory } from './types.ts'

export async function loadActiveSavingsGoals(
  admin: SupabaseClient,
  userId: string,
): Promise<AutomationGoal[]> {
  const { data, error } = await admin
    .from('savings_goals')
    .select('id, title, storage_bank, topup_bank, match_card_mask, match_outflow_pattern, calibration_status')
    .eq('user_id', userId)
    .eq('calibration_status', 'active')
  if (error) {
    console.error('loadActiveSavingsGoals failed', error.message)
    return []
  }
  return (data ?? []) as unknown as AutomationGoal[]
}

export async function loadNearbyTransactions(
  admin: SupabaseClient,
  userId: string,
  occurredAt: string,
): Promise<AutomationTransaction[]> {
  const parsed = new Date(occurredAt).getTime()
  const base = Number.isFinite(parsed) ? parsed : Date.now()
  const windowMs = 5 * 60 * 1000
  const from = new Date(base - windowMs).toISOString()
  const to = new Date(base + windowMs).toISOString()
  const { data, error } = await admin
    .from('transactions')
    .select('*')
    .eq('user_id', userId)
    .gte('occurred_at', from)
    .lte('occurred_at', to)
    .order('occurred_at', { ascending: false })
    .limit(200)
  if (error) {
    console.error('loadNearbyTransactions failed', error.message)
    return []
  }
  return (data ?? []) as unknown as AutomationTransaction[]
}

export async function loadActiveTopupIntents(
  admin: SupabaseClient,
  userId: string,
): Promise<SavingsTopupIntent[]> {
  const { data, error } = await admin
    .from('savings_topup_intents')
    .select('id, user_id, goal_id, topup_bank, amount, created_at, expires_at')
    .eq('user_id', userId)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) {
    console.error('loadActiveTopupIntents failed', error.message)
    return []
  }
  return (data ?? []) as unknown as SavingsTopupIntent[]
}

export async function consumeTopupIntent(
  admin: SupabaseClient,
  userId: string,
  intentId: string,
): Promise<void> {
  const { error } = await admin
    .from('savings_topup_intents')
    .delete()
    .eq('id', intentId)
    .eq('user_id', userId)
  if (error) {
    console.error('consumeTopupIntent failed', error.message)
  }
}

export async function ensureSavingsCategory(
  admin: SupabaseClient,
  userId: string,
  categories: UserCategory[],
): Promise<{ id: string; name: string } | null> {
  const existing = categories.find(
    (category) => category.name.trim().toLowerCase() === 'копилка',
  )
  if (existing) {
    return { id: existing.id, name: existing.name }
  }
  const { data, error } = await admin
    .from('categories')
    .insert({
      user_id: userId,
      name: 'Копилка',
      type: 'both',
      icon: 'piggy-bank',
      color: '#10b981',
      sort_order: 99,
    })
    .select('id, name')
    .single()
  if (error) {
    const { data: retry } = await admin
      .from('categories')
      .select('id, name')
      .eq('user_id', userId)
      .ilike('name', 'Копилка')
      .limit(1)
      .maybeSingle()
    if (retry?.id) {
      return { id: String(retry.id), name: String(retry.name ?? 'Копилка') }
    }
    console.error('ensureSavingsCategory failed', error.message)
    return null
  }
  return { id: String(data.id), name: String(data.name ?? 'Копилка') }
}

async function applySavingsAutoDeposit(
  admin: SupabaseClient,
  userId: string,
  goalId: string,
  amount: number,
  note: string,
  transactionId: string,
): Promise<void> {
  const { error } = await admin.rpc('savings_apply_auto_deposit', {
    p_user_id: userId,
    p_goal_id: goalId,
    p_amount: amount,
    p_note: note,
    p_transaction_id: transactionId,
  })
  if (!error) {
    return
  }
  if (!isMissingRpcError(error)) {
    console.error('savings_apply_auto_deposit RPC failed', error.message)
    return
  }

  // Fallback, если миграция с RPC ещё не применена: дедуп по transaction_id.
  const { data: existing } = await admin
    .from('savings_transactions')
    .select('id')
    .eq('goal_id', goalId)
    .eq('transaction_id', transactionId)
    .maybeSingle()
  if (existing) {
    return
  }
  const { data: goal } = await admin
    .from('savings_goals')
    .select('current_amount')
    .eq('id', goalId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!goal) {
    return
  }
  const { error: insertError } = await admin.from('savings_transactions').insert({
    goal_id: goalId,
    user_id: userId,
    amount,
    type: 'deposit',
    note,
    source: 'auto',
    transaction_id: transactionId,
  })
  if (insertError) {
    if ((insertError as { code?: string }).code !== '23505') {
      console.error('savings auto deposit insert failed', insertError.message)
    }
    return
  }
  const nextAmount =
    Math.round((Number(goal.current_amount ?? 0) + amount) * 100) / 100
  const { error: updateError } = await admin
    .from('savings_goals')
    .update({ current_amount: nextAmount })
    .eq('id', goalId)
    .eq('user_id', userId)
  if (updateError) {
    console.error('savings auto deposit goal update failed', updateError.message)
  }
}

export async function applySavingsOutcome(
  admin: SupabaseClient,
  userId: string,
  transaction: Record<string, unknown>,
  plan: SavingsEffectPlan,
  categoryId: string | null,
): Promise<void> {
  const transactionId =
    typeof transaction.id === 'string' ? transaction.id : String(transaction.id ?? '')
  if (!transactionId) {
    return
  }

  if (plan.createDeposit) {
    await applySavingsAutoDeposit(
      admin,
      userId,
      plan.goalId,
      plan.depositAmount,
      plan.depositNote,
      transactionId,
    )
  }

  const relatedIds = [transactionId]
  if (plan.pairedOutgoingId) {
    relatedIds.push(plan.pairedOutgoingId)
    const { error } = await admin
      .from('transactions')
      .update({
        savings_goal_id: plan.goalId,
        exclude_from_bank_balance: false,
        category_id: categoryId,
        category_name: 'Копилка',
        comment: plan.title,
        ai_suggested_category: false,
        is_reviewed: true,
      })
      .eq('id', plan.pairedOutgoingId)
      .eq('user_id', userId)
    if (error) {
      console.error('paired outgoing savings update failed', error.message)
    }
  }

  if (plan.consumeIntentId) {
    await consumeTopupIntent(admin, userId, plan.consumeIntentId)
  }

  const { error: notificationError } = await admin
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .in('transaction_id', relatedIds)
    .is('read_at', null)
  if (notificationError) {
    console.error(
      'applySavingsOutcome: не удалось закрыть уведомления',
      notificationError.message,
    )
  }
}
