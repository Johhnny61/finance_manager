/**
 * Карта файла:
 * - debtService — CRUD долгов, частичное/полное погашение
 * - createFromTransaction — привязка долга к операции (без дублей по transaction_id)
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import {
  DEMO_USER_ID,
  getDemoDebts,
  setDemoDebts,
} from '@/shared/api/demoStore'
import type { DbCreateDebt, DbDebt, DebtDirection, DebtStatus } from '@/shared/model/database'

function mapDebtRow(row: Record<string, unknown>): DbDebt {
  const direction: DebtDirection = row.direction === 'i_owe' ? 'i_owe' : 'owed_to_me'
  const status: DebtStatus = row.status === 'settled' ? 'settled' : 'open'
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    person_name: String(row.person_name ?? '').trim(),
    amount: Number(row.amount ?? 0),
    remaining_amount: Number(row.remaining_amount ?? 0),
    direction,
    transaction_id:
      row.transaction_id === null || row.transaction_id === undefined
        ? null
        : String(row.transaction_id),
    note: typeof row.note === 'string' ? row.note : '',
    status,
    created_at: String(row.created_at ?? new Date().toISOString()),
    settled_at:
      row.settled_at === null || row.settled_at === undefined ? null : String(row.settled_at),
  }
}

async function resolveUserId(): Promise<string> {
  const userId = await getFinanceAdapter().getCurrentUserId()
  return userId ?? DEMO_USER_ID
}

function assertDebtInput(input: Pick<DbCreateDebt, 'person_name' | 'amount' | 'direction'>): void {
  if (!input.person_name.trim()) {
    throw new Error('Укажите имя человека')
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Сумма должна быть больше 0')
  }
  if (input.direction !== 'owed_to_me' && input.direction !== 'i_owe') {
    throw new Error('Выберите направление долга')
  }
}

export const debtService = {
  async list(): Promise<DbDebt[]> {
    const userId = await resolveUserId()
    if (!isSupabaseConfigured()) {
      return getDemoDebts()
        .filter((debt) => debt.user_id === userId)
        .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
    }
    const { data, error } = await getSupabaseClient()
      .from('debts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    if (error) {
      throw error
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapDebtRow)
  },

  async findByTransaction(transactionId: string): Promise<DbDebt | null> {
    const debts = await this.list()
    return debts.find((debt) => debt.transaction_id === transactionId) ?? null
  },

  async create(input: DbCreateDebt): Promise<DbDebt> {
    assertDebtInput(input)
    const userId = await resolveUserId()
    const personName = input.person_name.replace(/\s+/g, ' ').trim()
    const note = (input.note ?? '').trim()

    if (!isSupabaseConfigured()) {
      const row: DbDebt = {
        id: crypto.randomUUID(),
        user_id: userId,
        person_name: personName,
        amount: input.amount,
        remaining_amount: input.amount,
        direction: input.direction,
        transaction_id: input.transaction_id ?? null,
        note,
        status: 'open',
        created_at: new Date().toISOString(),
        settled_at: null,
      }
      setDemoDebts([row, ...getDemoDebts()])
      notifyFinanceChanges()
      return row
    }

    const { data, error } = await getSupabaseClient()
      .from('debts')
      .insert({
        user_id: userId,
        person_name: personName,
        amount: input.amount,
        remaining_amount: input.amount,
        direction: input.direction,
        transaction_id: input.transaction_id ?? null,
        note,
      })
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('Не удалось сохранить долг')
    }
    notifyFinanceChanges()
    return mapDebtRow(data as Record<string, unknown>)
  },

  /** Создаёт долг по операции или обновляет имя/направление у уже привязанного. */
  async createFromTransaction(
    transactionId: string,
    input: Pick<DbCreateDebt, 'person_name' | 'amount' | 'direction' | 'note'>,
  ): Promise<DbDebt> {
    const existing = await this.findByTransaction(transactionId)
    if (existing) {
      const personName = input.person_name.replace(/\s+/g, ' ').trim()
      if (!isSupabaseConfigured()) {
        const next: DbDebt = {
          ...existing,
          person_name: personName || existing.person_name,
          direction: input.direction,
          note: input.note ?? existing.note,
        }
        setDemoDebts(getDemoDebts().map((debt) => (debt.id === existing.id ? next : debt)))
        notifyFinanceChanges()
        return next
      }
      const { data, error } = await getSupabaseClient()
        .from('debts')
        .update({
          person_name: personName || existing.person_name,
          direction: input.direction,
          note: input.note ?? existing.note,
        })
        .eq('id', existing.id)
        .eq('user_id', existing.user_id)
        .select('*')
        .single()
      if (error || !data) {
        throw error ?? new Error('Не удалось обновить долг')
      }
      notifyFinanceChanges()
      return mapDebtRow(data as Record<string, unknown>)
    }
    return this.create({ ...input, transaction_id: transactionId })
  },

  /** Погашение на сумму; при нулевом остатке долг закрывается. */
  async repay(id: string, amount: number): Promise<DbDebt> {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Сумма погашения должна быть больше 0')
    }
    const userId = await resolveUserId()

    if (!isSupabaseConfigured()) {
      const debts = getDemoDebts()
      const current = debts.find((debt) => debt.id === id && debt.user_id === userId)
      if (!current) {
        throw new Error('Долг не найден')
      }
      const nextRemaining = Math.max(0, Math.round((current.remaining_amount - amount) * 100) / 100)
      const settled = nextRemaining <= 0
      const next: DbDebt = {
        ...current,
        remaining_amount: nextRemaining,
        status: settled ? 'settled' : 'open',
        settled_at: settled ? new Date().toISOString() : null,
      }
      setDemoDebts(debts.map((debt) => (debt.id === id ? next : debt)))
      notifyFinanceChanges()
      return next
    }

    const { data: current, error: fetchError } = await getSupabaseClient()
      .from('debts')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle()
    if (fetchError) {
      throw fetchError
    }
    if (!current) {
      throw new Error('Долг не найден')
    }
    const currentDebt = mapDebtRow(current as Record<string, unknown>)
    const nextRemaining =
      Math.max(0, Math.round((currentDebt.remaining_amount - amount) * 100) / 100)
    const settled = nextRemaining <= 0
    const { data, error } = await getSupabaseClient()
      .from('debts')
      .update({
        remaining_amount: nextRemaining,
        status: settled ? 'settled' : 'open',
        settled_at: settled ? new Date().toISOString() : null,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('Не удалось обновить долг')
    }
    notifyFinanceChanges()
    return mapDebtRow(data as Record<string, unknown>)
  },

  async settle(id: string): Promise<DbDebt> {
    const debts = await this.list()
    const current = debts.find((debt) => debt.id === id)
    if (!current) {
      throw new Error('Долг не найден')
    }
    if (current.status === 'settled') {
      return current
    }
    return this.repay(id, current.remaining_amount)
  },

  async remove(id: string): Promise<void> {
    const userId = await resolveUserId()
    if (!isSupabaseConfigured()) {
      setDemoDebts(getDemoDebts().filter((debt) => !(debt.id === id && debt.user_id === userId)))
      notifyFinanceChanges()
      return
    }
    const { error } = await getSupabaseClient()
      .from('debts')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
    if (error) {
      throw error
    }
    notifyFinanceChanges()
  },
}
