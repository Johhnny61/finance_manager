import type { DbCategory, DbProfile, DbTransaction } from '@/shared/model/database'
import { DEMO_CATEGORIES, DEMO_TRANSACTIONS } from './demoSeed'
import { notifyFinanceChanges } from './financeEvents'

const CATEGORIES_KEY = 'finance.demo.categories'
const TRANSACTIONS_KEY = 'finance.demo.transactions'
const PROFILE_KEY = 'finance.demo.profile'

export const DEMO_USER_ID = 'demo-user'

const DEFAULT_DEMO_PROFILE: DbProfile = {
  id: 'demo-profile',
  telegram_id: null,
  username: null,
  first_name: 'Demo',
  avatar_url: null,
  ingest_token: '',
  initial_balance: 0,
  initial_balance_set: false,
  hidden_category_ids: [],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

function readJson<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key)
  if (!raw) {
    return fallback
  }

  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value))
  notifyFinanceChanges()
}

function ensureSeeded(): void {
  if (!localStorage.getItem(CATEGORIES_KEY)) {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(DEMO_CATEGORIES))
  }
  if (!localStorage.getItem(TRANSACTIONS_KEY)) {
    localStorage.setItem(TRANSACTIONS_KEY, JSON.stringify(DEMO_TRANSACTIONS))
  }
}

export function getDemoCategories(): DbCategory[] {
  ensureSeeded()
  return readJson<DbCategory[]>(CATEGORIES_KEY, DEMO_CATEGORIES).map((category, index) => ({
    ...category,
    sort_order:
      typeof category.sort_order === 'number' && Number.isFinite(category.sort_order)
        ? category.sort_order
        : index,
    user_id: category.user_id ?? null,
  }))
}

export function getDemoTransactions(): DbTransaction[] {
  ensureSeeded()
  return readJson<DbTransaction[]>(TRANSACTIONS_KEY, DEMO_TRANSACTIONS)
}

export function setDemoCategories(rows: DbCategory[]): void {
  writeJson(CATEGORIES_KEY, rows)
}

export function setDemoTransactions(rows: DbTransaction[]): void {
  writeJson(TRANSACTIONS_KEY, rows)
}

export function getDemoProfile(): DbProfile {
  const raw = localStorage.getItem(PROFILE_KEY)
  if (!raw) {
    return { ...DEFAULT_DEMO_PROFILE }
  }

  try {
    const parsed = JSON.parse(raw) as Partial<DbProfile>
    return {
      ...DEFAULT_DEMO_PROFILE,
      ...parsed,
      initial_balance:
        typeof parsed.initial_balance === 'number' && Number.isFinite(parsed.initial_balance)
          ? parsed.initial_balance
          : 0,
      initial_balance_set: parsed.initial_balance_set === true,
      hidden_category_ids: Array.isArray(parsed.hidden_category_ids)
        ? parsed.hidden_category_ids.filter((id): id is string => typeof id === 'string')
        : [],
    }
  } catch {
    return { ...DEFAULT_DEMO_PROFILE }
  }
}

export function setDemoProfile(profile: DbProfile): void {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
}
