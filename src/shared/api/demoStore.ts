import type { DbCategory, DbTransaction } from '@/shared/model/database'
import { DEMO_CATEGORIES, DEMO_TRANSACTIONS } from './demoSeed'
import { notifyFinanceChanges } from './financeEvents'

const CATEGORIES_KEY = 'finance.demo.categories'
const TRANSACTIONS_KEY = 'finance.demo.transactions'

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
  return readJson<DbCategory[]>(CATEGORIES_KEY, DEMO_CATEGORIES).map((category) => ({
    ...category,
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
