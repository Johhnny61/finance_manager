import type {
  DbCategory,
  DbCreateTransaction,
  DbTransaction,
  DbUpdateTransaction,
} from '@/shared/model/database'
import { getDemoCategories, getDemoTransactions, setDemoTransactions } from './demoStore'
import { isSupabaseConfigured } from './env'
import { notifyFinanceChanges } from './financeEvents'
import { getSupabaseClient } from './supabaseClient'

export interface FinanceAdapter {
  listCategories(): Promise<DbCategory[]>
  listTransactions(): Promise<DbTransaction[]>
  createTransaction(payload: DbCreateTransaction): Promise<DbTransaction>
  updateTransaction(id: string, payload: DbUpdateTransaction): Promise<DbTransaction>
  deleteTransaction(id: string): Promise<void>
}

function mapTransactionRow(row: Record<string, unknown>): DbTransaction {
  const amountRaw = row.amount
  const amount = typeof amountRaw === 'number' ? amountRaw : Number(amountRaw)
  const rawKind = row.type ?? row.kind

  return {
    id: String(row.id),
    amount,
    kind: rawKind === 'income' ? 'income' : 'expense',
    category_id: row.category_id === null || row.category_id === undefined ? null : String(row.category_id),
    comment: typeof row.comment === 'string' ? row.comment : '',
    occurred_at: String(row.occurred_at),
    is_reviewed: Boolean(row.is_reviewed),
    created_at: String(row.created_at),
  }
}

function mapCategoryRow(row: Record<string, unknown>): DbCategory {
  const rawKind = row.type ?? row.kind

  return {
    id: String(row.id),
    name: String(row.name),
    icon: String(row.icon),
    color: String(row.color),
    kind: rawKind === 'income' ? 'income' : 'expense',
    created_at: String(row.created_at),
  }
}

const demoAdapter: FinanceAdapter = {
  async listCategories() {
    return getDemoCategories()
  },
  async listTransactions() {
    return getDemoTransactions().toSorted(
      (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
    )
  },
  async createTransaction(payload) {
    const now = new Date().toISOString()
    const row: DbTransaction = {
      id: crypto.randomUUID(),
      amount: payload.amount,
      kind: payload.kind,
      category_id: payload.category_id ?? null,
      comment: payload.comment ?? '',
      occurred_at: payload.occurred_at,
      is_reviewed: payload.is_reviewed ?? true,
      created_at: now,
    }
    setDemoTransactions([row, ...getDemoTransactions()])
    return row
  },
  async updateTransaction(id, payload) {
    const rows = getDemoTransactions()
    const current = rows.find((row) => row.id === id)
    if (!current) {
      throw new Error('Операция не найдена')
    }
    const next: DbTransaction = { ...current, ...payload }
    setDemoTransactions(rows.map((row) => (row.id === id ? next : row)))
    return next
  },
  async deleteTransaction(id) {
    setDemoTransactions(getDemoTransactions().filter((row) => row.id !== id))
  },
}

const supabaseAdapter: FinanceAdapter = {
  async listCategories() {
    const { data, error } = await getSupabaseClient()
      .from('categories')
      .select('*')
      .order('created_at', { ascending: true })

    if (error) {
      throw error
    }

    return (data ?? []).map((row) => mapCategoryRow(row as Record<string, unknown>))
  },
  async listTransactions() {
    const { data, error } = await getSupabaseClient()
      .from('transactions')
      .select('*')
      .order('occurred_at', { ascending: false })

    if (error) {
      throw error
    }

    return (data ?? []).map((row) => mapTransactionRow(row as Record<string, unknown>))
  },
  async createTransaction(payload) {
    const { data, error } = await getSupabaseClient()
      .from('transactions')
      .insert({
        amount: payload.amount,
        type: payload.kind,
        category_id: payload.category_id ?? null,
        comment: payload.comment ?? '',
        occurred_at: payload.occurred_at,
        is_reviewed: payload.is_reviewed ?? true,
      })
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось создать операцию')
    }

    notifyFinanceChanges()
    return mapTransactionRow(data as Record<string, unknown>)
  },
  async updateTransaction(id, payload) {
    const { kind, ...rest } = payload
    const updateData = kind !== undefined ? { ...rest, type: kind } : rest

    const { data, error } = await getSupabaseClient()
      .from('transactions')
      .update(updateData)
      .eq('id', id)
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось обновить операцию')
    }

    notifyFinanceChanges()
    return mapTransactionRow(data as Record<string, unknown>)
  },
  async deleteTransaction(id) {
    const { error } = await getSupabaseClient().from('transactions').delete().eq('id', id)
    if (error) {
      throw error
    }
    notifyFinanceChanges()
  },
}

export function getFinanceAdapter(): FinanceAdapter {
  return isSupabaseConfigured() ? supabaseAdapter : demoAdapter
}