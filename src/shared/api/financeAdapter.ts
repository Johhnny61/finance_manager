import type {
  DbBankId,
  DbCategory,
  DbCreateCategory,
  DbCreateTransaction,
  DbEnabledFeatures,
  DbProfile,
  DbTransaction,
  DbUpdateCategory,
  DbUpdateProfile,
  DbUpdateTransaction,
} from '@/shared/model/database'
import {
  DEMO_USER_ID,
  getDemoCategories,
  getDemoProfile,
  getDemoTransactions,
  setDemoCategories,
  setDemoProfile,
  setDemoTransactions,
} from './demoStore'
import { isSupabaseConfigured } from './env'
import { notifyFinanceChanges, subscribeFinanceChanges } from './financeEvents'
import { getSupabaseClient } from './supabaseClient'

export interface FinanceAdapter {
  getCurrentUserId(): Promise<string | null>
  listCategories(userId?: string): Promise<DbCategory[]>
  createCategory(payload: DbCreateCategory): Promise<DbCategory>
  updateCategory(id: string, payload: DbUpdateCategory, userId?: string): Promise<DbCategory>
  deleteCategory(id: string, userId?: string): Promise<void>
  listTransactions(): Promise<DbTransaction[]>
  createTransaction(payload: DbCreateTransaction): Promise<DbTransaction>
  updateTransaction(id: string, payload: DbUpdateTransaction): Promise<DbTransaction>
  deleteTransaction(id: string): Promise<void>
  getProfile(): Promise<DbProfile | null>
  updateProfile(payload: DbUpdateProfile): Promise<DbProfile>
  regenerateIngestToken(): Promise<DbProfile>
  signOut(): Promise<void>
}

const DB_BANK_IDS: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'optima',
  'demir',
  'simbank',
  'other',
]

function isDbBankId(value: unknown): value is DbBankId {
  return typeof value === 'string' && (DB_BANK_IDS as readonly string[]).includes(value)
}

function mapNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function mapTransactionRow(row: Record<string, unknown>): DbTransaction {
  const amountRaw = row.amount
  const amount = typeof amountRaw === 'number' ? amountRaw : Number(amountRaw)
  const rawKind = row.type

  return {
    id: String(row.id),
    amount,
    kind: rawKind === 'income' ? 'income' : 'expense',
    category_id: row.category_id === null || row.category_id === undefined ? null : String(row.category_id),
    category_name:
      typeof row.category_name === 'string' && row.category_name.trim().length > 0
        ? row.category_name
        : null,
    comment: typeof row.comment === 'string' ? row.comment : '',
    occurred_at: String(row.occurred_at),
    is_reviewed: Boolean(row.is_reviewed),
    created_at: String(row.created_at),
    source:
      typeof row.source === 'string' && row.source.trim().length > 0 ? row.source : 'manual',
    merchant_name:
      typeof row.merchant_name === 'string' && row.merchant_name.trim().length > 0
        ? row.merchant_name
        : null,
    raw_text: typeof row.raw_text === 'string' ? row.raw_text : null,
    bank: isDbBankId(row.bank) ? row.bank : null,
    balance: mapNullableNumber(row.balance),
    ai_suggested_category: row.ai_suggested_category === true,
    status: row.status === 'declined' ? 'declined' : 'posted',
    card_mask:
      typeof row.card_mask === 'string' && row.card_mask.trim().length > 0
        ? row.card_mask.trim()
        : null,
    savings_goal_id:
      row.savings_goal_id === null || row.savings_goal_id === undefined
        ? null
        : String(row.savings_goal_id),
    exclude_from_bank_balance: row.exclude_from_bank_balance === true,
  }
}

function mapCategoryRow(row: Record<string, unknown>): DbCategory {
  const rawKind = row.type
  const userId = row.user_id
  const sortOrder = Number(row.sort_order)

  return {
    id: String(row.id),
    name: String(row.name),
    icon: String(row.icon ?? 'tag'),
    color: String(row.color ?? '#71717a'),
    kind: rawKind === 'income' ? 'income' : rawKind === 'both' ? 'both' : 'expense',
    sort_order: Number.isFinite(sortOrder) ? sortOrder : 0,
    user_id: userId === null || userId === undefined ? null : String(userId),
    created_at: String(row.created_at),
  }
}

function mapEnabledFeatures(value: unknown): DbEnabledFeatures {
  const record =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null

  return {
    bank_push: typeof record?.bank_push === 'boolean' ? record.bank_push : true,
    apple_wallet: typeof record?.apple_wallet === 'boolean' ? record.apple_wallet : false,
  }
}

function mapTrackedBanks(value: unknown): DbBankId[] {
  if (!Array.isArray(value)) {
    return ['mbank']
  }

  const valid = Array.from(new Set(value.filter(isDbBankId)))
  return valid.length > 0 ? valid : ['mbank']
}

function mapProfileRow(row: Record<string, unknown>): DbProfile {
  const telegramId = row.telegram_id
  const telegramChatId = row.telegram_chat_id
  const balanceRaw = row.initial_balance
  const parsedBalance =
    typeof balanceRaw === 'number' ? balanceRaw : Number(balanceRaw ?? 0)
  const phone =
    typeof row.phone === 'string' && row.phone.trim().length > 0 ? row.phone.trim() : null
  const primaryBank = isDbBankId(row.primary_bank) ? row.primary_bank : 'mbank'

  return {
    id: String(row.id),
    telegram_id: telegramId === null || telegramId === undefined ? null : Number(telegramId),
    telegram_chat_id:
      telegramChatId === null || telegramChatId === undefined ? null : Number(telegramChatId),
    username: typeof row.username === 'string' ? row.username : null,
    first_name: typeof row.first_name === 'string' ? row.first_name : null,
    avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    qr_logo_data_url:
      typeof row.qr_logo_data_url === 'string' && row.qr_logo_data_url.startsWith('data:image/')
        ? row.qr_logo_data_url
        : null,
    ingest_token: typeof row.ingest_token === 'string' ? row.ingest_token : '',
    initial_balance: Number.isFinite(parsedBalance) ? parsedBalance : 0,
    initial_balance_set: row.initial_balance_set === true,
    hidden_category_ids: Array.isArray(row.hidden_category_ids)
      ? row.hidden_category_ids.filter((id): id is string => typeof id === 'string')
      : [],
    phone,
    primary_bank: primaryBank,
    tracked_banks: mapTrackedBanks(row.tracked_banks),
    enabled_features: mapEnabledFeatures(row.enabled_features),
    onboarding_completed: row.onboarding_completed === true,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at ?? row.created_at),
  }
}

function generateIngestToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const demoAdapter: FinanceAdapter = {
  async getCurrentUserId() {
    return DEMO_USER_ID
  },
  async listCategories(userId) {
    const rows = getDemoCategories()
    const scoped = userId
      ? rows.filter((row) => row.user_id === null || row.user_id === userId)
      : rows
    return scoped.toSorted(
      (a, b) =>
        a.sort_order - b.sort_order ||
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    )
  },
  async createCategory(payload) {
    const existing = getDemoCategories()
    const nextSortOrder =
      payload.sort_order ??
      (existing.length > 0 ? Math.max(...existing.map((row) => row.sort_order)) + 1 : 0)
    const row: DbCategory = {
      id: crypto.randomUUID(),
      name: payload.name,
      icon: payload.icon,
      color: payload.color,
      kind: payload.kind,
      sort_order: nextSortOrder,
      user_id: payload.user_id ?? DEMO_USER_ID,
      created_at: new Date().toISOString(),
    }
    setDemoCategories([...existing, row])
    return row
  },
  async updateCategory(id, payload, userId) {
    const rows = getDemoCategories()
    const current = rows.find((row) => row.id === id)
    if (!current) {
      throw new Error('Категория не найдена')
    }
    const ownerId = userId ?? DEMO_USER_ID
    if (current.user_id === null || current.user_id !== ownerId) {
      throw new Error('Эту категорию нельзя изменить')
    }
    const next: DbCategory = { ...current, ...payload }
    setDemoCategories(rows.map((row) => (row.id === id ? next : row)))
    return next
  },
  async deleteCategory(id, userId) {
    const rows = getDemoCategories()
    const current = rows.find((row) => row.id === id)
    if (!current) {
      throw new Error('Категория не найдена')
    }
    const ownerId = userId ?? DEMO_USER_ID
    if (current.user_id === null || current.user_id !== ownerId) {
      throw new Error('Эту категорию нельзя удалить')
    }
    setDemoCategories(rows.filter((row) => row.id !== id))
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
      category_name: payload.category_name ?? null,
      comment: payload.comment ?? '',
      occurred_at: payload.occurred_at,
      is_reviewed: payload.is_reviewed ?? true,
      created_at: now,
      source: 'manual',
      merchant_name: null,
      raw_text: null,
      bank: null,
      balance: null,
      ai_suggested_category: false,
      status: 'posted',
      card_mask: null,
      savings_goal_id: null,
      exclude_from_bank_balance: false,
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
  async getProfile() {
    return getDemoProfile()
  },
  async updateProfile(payload) {
    const next: DbProfile = {
      ...getDemoProfile(),
      ...payload,
      updated_at: new Date().toISOString(),
    }
    setDemoProfile(next)
    return next
  },
  async regenerateIngestToken() {
    throw new Error('Доступно только при подключённом Supabase')
  },
  async signOut() {},
}

async function getAuthenticatedUserId(): Promise<string | null> {
  const { data, error } = await getSupabaseClient().auth.getUser()
  if (error) {
    throw error
  }
  return data.user?.id ?? null
}

const supabaseAdapter: FinanceAdapter = {
  async getCurrentUserId() {
    return getAuthenticatedUserId()
  },
  async listCategories(userId) {
    const supabase = getSupabaseClient()

    if (!userId) {
      const { data: authData, error: authError } = await supabase.auth.getUser()
      if (authError) {
        throw authError
      }
      userId = authData.user?.id
    }

    const query = supabase.from('categories').select('*')
    const scoped = userId
      ? query.or(`user_id.is.null,user_id.eq.${userId}`)
      : query.is('user_id', null)
    const { data, error } = await scoped
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })

    if (error) {
      throw error
    }

    return (data ?? []).map((row) => mapCategoryRow(row as Record<string, unknown>))
  },
  async createCategory(payload) {
    const supabase = getSupabaseClient()
    let userId = payload.user_id

    if (!userId) {
      const { data: authData, error: authError } = await supabase.auth.getUser()
      if (authError) {
        throw authError
      }
      userId = authData.user?.id
    }

    if (!userId) {
      throw new Error('Требуется авторизация')
    }

    const { data, error } = await supabase
      .from('categories')
      .insert({
        name: payload.name,
        icon: payload.icon,
        color: payload.color,
        type: payload.kind,
        sort_order: payload.sort_order ?? 0,
        user_id: userId,
      })
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось создать категорию')
    }

    notifyFinanceChanges()
    return mapCategoryRow(data as Record<string, unknown>)
  },
  async updateCategory(id, payload, userId) {
    const resolvedUserId = userId ?? (await getAuthenticatedUserId())
    if (!resolvedUserId) {
      throw new Error('Требуется авторизация')
    }

    const updateData: Record<string, unknown> = {}
    if (payload.name !== undefined) updateData.name = payload.name
    if (payload.icon !== undefined) updateData.icon = payload.icon
    if (payload.color !== undefined) updateData.color = payload.color
    if (payload.kind !== undefined) updateData.type = payload.kind
    if (payload.sort_order !== undefined) updateData.sort_order = payload.sort_order

    const { data, error } = await getSupabaseClient()
      .from('categories')
      .update(updateData)
      .eq('id', id)
      .eq('user_id', resolvedUserId)
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось обновить категорию')
    }

    notifyFinanceChanges()
    return mapCategoryRow(data as Record<string, unknown>)
  },
  async deleteCategory(id, userId) {
    const resolvedUserId = userId ?? (await getAuthenticatedUserId())
    if (!resolvedUserId) {
      throw new Error('Требуется авторизация')
    }

    const { data, error } = await getSupabaseClient()
      .from('categories')
      .delete()
      .eq('id', id)
      .eq('user_id', resolvedUserId)
      .select('id')

    if (error) {
      throw error
    }
    if (!data || data.length === 0) {
      throw new Error('Категория не найдена')
    }
    notifyFinanceChanges()
  },
  async listTransactions() {
    const pageSize = 1000
    const supabase = getSupabaseClient()
    const rows: Record<string, unknown>[] = []
    let from = 0

    while (true) {
      const { data, error } = await supabase
        .from('transactions')
        .select('*')
        .order('occurred_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + pageSize - 1)

      if (error) {
        throw error
      }

      const batch = (data ?? []) as Record<string, unknown>[]
      rows.push(...batch)
      if (batch.length < pageSize) {
        break
      }
      from += pageSize
    }

    return rows.map((row) => mapTransactionRow(row))
  },
  async createTransaction(payload) {
    const { data, error } = await getSupabaseClient()
      .from('transactions')
      .insert({
        amount: payload.amount,
        type: payload.kind,
        category_id: payload.category_id ?? null,
        ...(payload.category_name ? { category_name: payload.category_name } : {}),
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
  async getProfile() {
    const supabase = getSupabaseClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError) {
      throw authError
    }
    if (!authData.user) {
      return null
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (error) {
      throw error
    }

    return data ? mapProfileRow(data as Record<string, unknown>) : null
  },
  async updateProfile(payload) {
    const supabase = getSupabaseClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError || !authData.user) {
      throw authError ?? new Error('Требуется авторизация')
    }

    const { data, error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', authData.user.id)
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось сохранить профиль')
    }

    notifyFinanceChanges()
    return mapProfileRow(data as Record<string, unknown>)
  },
  async regenerateIngestToken() {
    const supabase = getSupabaseClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError || !authData.user) {
      throw authError ?? new Error('Требуется авторизация')
    }

    const { data, error } = await supabase
      .from('profiles')
      .update({ ingest_token: generateIngestToken() })
      .eq('id', authData.user.id)
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось перевыпустить токен')
    }

    return mapProfileRow(data as Record<string, unknown>)
  },
  async signOut() {
    const { error } = await getSupabaseClient().auth.signOut()
    if (error) {
      throw error
    }
    clearFinanceCache()
  },
}

const FINANCE_CACHE_TTL_MS = 10_000

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

let cacheGeneration = 0
let cachedProfile: CacheEntry<DbProfile | null> | null = null
let inFlightProfile: Promise<DbProfile | null> | null = null
let cachedTransactions: CacheEntry<DbTransaction[]> | null = null
let inFlightTransactions: Promise<DbTransaction[]> | null = null
const cachedCategories = new Map<string, CacheEntry<DbCategory[]>>()
const inFlightCategories = new Map<string, Promise<DbCategory[]>>()

function clearFinanceCache(): void {
  cacheGeneration += 1
  cachedProfile = null
  inFlightProfile = null
  cachedTransactions = null
  inFlightTransactions = null
  cachedCategories.clear()
  inFlightCategories.clear()
}

subscribeFinanceChanges(() => {
  clearFinanceCache()
})

const cachedSupabaseAdapter: FinanceAdapter = {
  ...supabaseAdapter,
  async listCategories(userId) {
    const key = userId ?? '__default__'
    const now = Date.now()
    const cached = cachedCategories.get(key)
    if (cached && cached.expiresAt > now) {
      return cached.value
    }
    const existing = inFlightCategories.get(key)
    if (existing) {
      return existing
    }
    const gen = cacheGeneration
    const promise = supabaseAdapter
      .listCategories(userId)
      .then((rows) => {
        if (gen === cacheGeneration) {
          cachedCategories.set(key, { value: rows, expiresAt: Date.now() + FINANCE_CACHE_TTL_MS })
        }
        return rows
      })
      .finally(() => {
        if (inFlightCategories.get(key) === promise) {
          inFlightCategories.delete(key)
        }
      })
    inFlightCategories.set(key, promise)
    return promise
  },
  async listTransactions() {
    const now = Date.now()
    if (cachedTransactions && cachedTransactions.expiresAt > now) {
      return cachedTransactions.value
    }
    if (inFlightTransactions) {
      return inFlightTransactions
    }
    const gen = cacheGeneration
    const promise = supabaseAdapter
      .listTransactions()
      .then((rows) => {
        if (gen === cacheGeneration) {
          cachedTransactions = { value: rows, expiresAt: Date.now() + FINANCE_CACHE_TTL_MS }
        }
        return rows
      })
      .finally(() => {
        if (inFlightTransactions === promise) {
          inFlightTransactions = null
        }
      })
    inFlightTransactions = promise
    return promise
  },
  async getProfile() {
    const now = Date.now()
    if (cachedProfile && cachedProfile.expiresAt > now) {
      return cachedProfile.value
    }
    if (inFlightProfile) {
      return inFlightProfile
    }
    const gen = cacheGeneration
    const promise = supabaseAdapter
      .getProfile()
      .then((profile) => {
        if (gen === cacheGeneration) {
          cachedProfile = { value: profile, expiresAt: Date.now() + FINANCE_CACHE_TTL_MS }
        }
        return profile
      })
      .finally(() => {
        if (inFlightProfile === promise) {
          inFlightProfile = null
        }
      })
    inFlightProfile = promise
    return promise
  },
}

export function getFinanceAdapter(): FinanceAdapter {
  return isSupabaseConfigured() ? cachedSupabaseAdapter : demoAdapter
}