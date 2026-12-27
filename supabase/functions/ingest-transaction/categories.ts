// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { HttpError } from '../_shared/http.ts'
import {
  AUTO_CATEGORY_LABEL,
  UNSORTED_CATEGORY_NAMES,
  isUnsortedCategoryName,
  type CategoryRule,
  type TransactionType,
  type UserCategory,
} from './types.ts'

const INCOME_CATEGORY_RULES: CategoryRule[] = [
  { category: 'Зарплата', keywords: ['зарплата', 'заработная плата', 'аванс'] },
  { category: 'Фриланс', keywords: ['фриланс', 'гонорар', 'оплата за проект'] },
  { category: 'Кэшбэк', keywords: ['кэшбэк', 'кешбэк', 'cashback'] },
]

const EXPENSE_CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'Продукты',
    keywords: ['еда', 'продукты', 'globus', 'глобус', 'нартух', 'магазин', 'супермаркет', 'food'],
  },
  {
    category: 'Кафе',
    keywords: ['кафе', 'ресторан', 'кофейн', 'кофе', 'coffee', 'фастфуд', 'чайхана', 'столовая'],
  },
  {
    category: 'Такси',
    keywords: ['такси', 'taxi', 'yandex', 'яндекс', 'bolt', 'indrive', 'in drive'],
  },
  {
    category: 'Транспорт',
    keywords: ['транспорт', 'автобус', 'маршрутка', 'метро', 'бензин', 'заправка', 'проезд'],
  },
  {
    category: 'Здоровье',
    keywords: ['аптека', 'аптек', 'клиника', 'больница', 'медицин', 'стоматолог'],
  },
  { category: 'Жильё', keywords: ['аренда', 'квартира', 'коммунал', 'жильё', 'жилье'] },
  {
    category: 'Связь',
    keywords: ['связь', 'интернет', 'мобильн', 'билайн', 'beeline', 'мегаком', 'megacom'],
  },
  { category: 'Развлечения', keywords: ['кино', 'развлечен', 'концерт', 'игр'] },
]

const TECH_PREFIX_RE = new RegExp(
  '^(?:' +
    '(?:перевод|перечисление|платеж|платёж|оплата|покупка|списание|зачисление|поступление|пополнение|снятие|операция|транзакция|чек)' +
    '(?:\\s+(?:по|через|с|со|на|за|в|во|от|из|для)(?![\\p{L}]))?' +
    '(?:\\s+(?:qr|куар)(?:\\s+код[а-я]*)?)?' +
    '(?:\\s+(?:карты|карте|счета|счёта))?' +
    '\\s*)+',
)
const QR_PREFIX_RE =
  /^(?:(?:qr|куар)(?:\s+код[а-я]*)?|(?:по|через)\s+(?:qr|куар)(?:\s+код[а-я]*)?)\s+/
const LEADING_PREPOSITION_RE = /^(?:в|во|на|за|из|от|до|по|с|со|для|у|к|ко|о|об)\s+/
const TRAILING_TECH_RE =
  /(?:\s+(?:перевод|перечисление|платеж|платёж|оплата|покупка|списание|операция|транзакция|чек))+$/
const DATE_WORD_RE =
  /(?<![\p{L}])(?:январ[а-я]*|феврал[а-я]*|март[а-я]*|апрел[а-я]*|ма[йя]|июн[а-я]*|июл[а-я]*|август[а-я]*|сентябр[а-я]*|октябр[а-я]*|ноябр[а-я]*|декабр[а-я]*|сегодня|вчера|позавчера|завтра)(?![\p{L}])/gu
const CURRENCY_RE =
  /(?<![\p{L}])(?:сом(?:ов|а)?|kgs|руб(?:лей|ля)?|доллар(?:ов|а)?|usd|eur)(?![\p{L}])/gu

export async function loadUserCategories(
  admin: SupabaseClient,
  userId: string,
  filterType: TransactionType | null = null,
): Promise<UserCategory[]> {
  const { data: profile } = await admin
    .from('profiles')
    .select('hidden_category_ids')
    .eq('id', userId)
    .maybeSingle()

  const hiddenIds = new Set<string>(
    Array.isArray(profile?.hidden_category_ids)
      ? profile.hidden_category_ids.filter((id: unknown): id is string => typeof id === 'string')
      : [],
  )

  let query = admin
    .from('categories')
    .select('id, name, type, user_id')
    .or(`user_id.is.null,user_id.eq.${userId}`)
    .order('created_at', { ascending: true })

  if (filterType) {
    query = query.in('type', [filterType, 'both'])
  }

  const { data, error } = await query
  if (error) {
    throw new HttpError(500, `Не удалось загрузить категории: ${error.message}`)
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>
  const filtered = rows
    .filter((row) => {
      const id = String(row.id ?? '')
      const isSystem = row.user_id === null
      return !(isSystem && hiddenIds.has(id))
    })
    .map((row) => ({
      id: String(row.id),
      name: String(row.name).trim(),
      type: (row.type === 'income'
        ? 'income'
        : row.type === 'both'
          ? 'both'
          : 'expense') as TransactionType | 'both',
      isUserOwned: row.user_id !== null,
    }))

  const dedupedMap = new Map<string, UserCategory>()
  for (const item of filtered) {
    const name = item.name.toLowerCase()
    // «Не разобрано» не должно дублироваться из-за разных type/владельца.
    const key = UNSORTED_CATEGORY_NAMES.has(name) ? 'unsorted' : `${item.type}:${name}`
    const existing = dedupedMap.get(key)
    if (
      !existing ||
      (!existing.isUserOwned && item.isUserOwned) ||
      (existing.isUserOwned === item.isUserOwned &&
        existing.type !== 'both' &&
        item.type === 'both')
    ) {
      dedupedMap.set(key, item)
    }
  }

  return [...dedupedMap.values()]
}

export function buildSelectableNames(categories: UserCategory[]): string[] {
  const selectable = categories.filter((c) => !isUnsortedCategoryName(c.name))
  return [AUTO_CATEGORY_LABEL, ...selectable.map((c) => c.name)]
}

export function findCategoryByName(
  categories: UserCategory[],
  allCategories: UserCategory[],
  name: string,
): UserCategory | null {
  const target = name.trim().toLowerCase()
  if (!target) {
    return null
  }
  return (
    categories.find((c) => c.name.toLowerCase() === target) ??
    allCategories.find((c) => c.name.toLowerCase() === target) ??
    null
  )
}

export function detectCategoryByKeywords(text: string, type: TransactionType): string | null {
  const rules = type === 'income' ? INCOME_CATEGORY_RULES : EXPENSE_CATEGORY_RULES
  const match = rules.find((rule) => rule.keywords.some((keyword) => text.includes(keyword)))
  return match?.category ?? null
}

// --- «Умная память»: правила пользователя из public.category_rules ---

export function normalizePattern(raw: string): string {
  if (!raw) {
    return ''
  }

  let text = raw.toLowerCase().replace(/ё/g, 'е')
  text = text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  text = text.replace(DATE_WORD_RE, ' ').trim()
  text = text.replace(CURRENCY_RE, ' ').trim()
  text = text
    .replace(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?(?:к|k|тыс[а-я]*)?(?![\p{L}\p{N}])/gu, ' ')
    .trim()
  text = text.replace(TECH_PREFIX_RE, ' ').trim().replace(TECH_PREFIX_RE, ' ').trim()
  text = text.replace(QR_PREFIX_RE, ' ').trim()
  text = text.replace(LEADING_PREPOSITION_RE, ' ').trim()
  text = text.replace(TRAILING_TECH_RE, ' ').trim()

  return text.replace(/\s+/g, ' ').trim().slice(0, 120).trim()
}

export function patternMatches(rulePattern: string, normalizedComment: string): boolean {
  if (!rulePattern || !normalizedComment) {
    return false
  }
  if (rulePattern === normalizedComment) {
    return true
  }
  if (rulePattern.length < 3 || normalizedComment.length < 3) {
    return false
  }
  if (` ${normalizedComment} `.includes(` ${rulePattern} `)) {
    return true
  }
  if (` ${rulePattern} `.includes(` ${normalizedComment} `)) {
    return true
  }

  const tokens = rulePattern.split(' ').filter((token) => token.length >= 2)
  return tokens.length >= 2 && tokens.every((token) => normalizedComment.includes(token))
}

export async function findRuleCategory(
  admin: SupabaseClient,
  userId: string,
  type: TransactionType,
  text: string,
): Promise<{ id: string; name: string } | null> {
  const pattern = normalizePattern(text)
  if (!pattern) {
    return null
  }

  const { data, error } = await admin
    .from('category_rules')
    .select('pattern, category_id, hits')
    .eq('user_id', userId)
    .eq('type', type)
    .order('hits', { ascending: false })
    .limit(500)

  if (error) {
    console.error('category_rules lookup failed', error.message)
    return null
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>
  const match = rows
    .filter((row) => {
      const rulePattern = typeof row.pattern === 'string' ? row.pattern : ''
      return patternMatches(rulePattern, pattern)
    })
    .sort((a, b) => {
      const aPattern = typeof a.pattern === 'string' ? a.pattern.length : 0
      const bPattern = typeof b.pattern === 'string' ? b.pattern.length : 0
      return bPattern - aPattern || Number(b.hits ?? 0) - Number(a.hits ?? 0)
    })[0]

  if (!match || typeof match.category_id !== 'string') {
    return null
  }

  const { data: category, error: categoryError } = await admin
    .from('categories')
    .select('id, name')
    .eq('id', match.category_id)
    .maybeSingle()

  if (categoryError || !category) {
    return null
  }

  return { id: String(category.id), name: String(category.name) }
}

export async function learnCategoryRule(
  admin: SupabaseClient,
  userId: string,
  type: TransactionType,
  comment: string,
  categoryId: string,
): Promise<void> {
  const pattern = normalizePattern(comment)
  if (!pattern) {
    return
  }

  const { error } = await admin.rpc('upsert_category_rule', {
    p_user_id: userId,
    p_pattern: pattern,
    p_type: type,
    p_category_id: categoryId,
  })

  if (error) {
    console.error('upsert_category_rule failed', error.message)
  }
}
