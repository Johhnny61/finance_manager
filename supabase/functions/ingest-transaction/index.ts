// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  detectBank,
  parseBankNotification,
  type BankId,
} from '../_shared/bankNotification.ts'
import { sendPushNotification } from '../_shared/notifications.ts'
import {
  planSavingsAutomation,
  type AutomationGoal,
  type AutomationTransaction,
  type SavingsEffectPlan,
  type SavingsTopupIntent,
} from '../_shared/savingsAutomation.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ingest-token',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
}

const MAX_BODY_BYTES = 64 * 1024
const AUTO_CATEGORY_LABEL = '✨ Авто (по правилам)'
const UNSORTED_CATEGORY_NAME = 'не разобрано'
const UNSORTED_CATEGORY_NAMES = new Set([UNSORTED_CATEGORY_NAME, 'без категории'])

function isUnsortedCategoryName(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    UNSORTED_CATEGORY_NAMES.has(value.trim().toLowerCase())
  )
}
const GEMINI_MODEL = 'gemini-3.1-flash-lite'
const GEMINI_TIMEOUT_MS = 9000
const DEDUP_WINDOW_MINUTES = 3
const MAX_MERCHANT_LENGTH = 200
const MAX_RAW_TEXT_LENGTH = 2000
const AUTO_SOURCES = new Set(['apple_wallet', 'bank_push'])

type TransactionType = 'income' | 'expense'

interface TransactionPayload {
  type: TransactionType
  amount: number
  currency: string
  category_id: string | null
  category_name: string
  comment: string
  source: string
  merchant_name: string | null
  raw_text: string | null
  bank?: BankId | null
  balance?: number | null
  ai_suggested_category: boolean
  occurred_at: string
  status: 'posted' | 'declined'
  card_mask: string | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean
}

interface ParsedBankMeta {
  bank: BankId | null
  balance: number | null
}

interface BuiltTransaction {
  payload: TransactionPayload
  explicitCategoryName: string | undefined
  keywordCategory: string | null
  bankMeta?: ParsedBankMeta
}

interface CategoryRule {
  category: string
  keywords: string[]
}

interface UserCategory {
  id: string
  name: string
  type: TransactionType | 'both'
  isUserOwned: boolean
}

interface CategoryResolution {
  categoryId: string | null
  categoryName: string
  aiSuggested: boolean
  resolved: boolean
  aiAttempted: boolean
}

interface ClaimOutcome {
  merged: boolean
  transaction: Record<string, unknown>
}

const RAW_AMOUNT_RE =
  /(\d+(?:[ \u00A0\u202F]\d{3}){0,4}(?:[.,]\d{1,2})?|\d{1,3}(?:[.,]\d{3}){1,4}(?:[.,]\d{1,2})?)\s*(?:kgs|сом(?:ов|а)?)(?![а-яёa-z])/i

const BALANCE_CONTEXT_RE = /(?:баланс|остаток|доступно)(?![а-яёa-z])[^.!?\n]{0,24}:?\s*$/i

const INCOME_MARKERS = ['пополнени', 'зачислени', 'поступлени', 'перевод от']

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

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let adminClient: SupabaseClient | null = null

function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim()
  if (!value) {
    throw new HttpError(500, `Не настроена переменная окружения ${name}`)
  }
  return value
}

function getAdminClient(): SupabaseClient {
  if (adminClient) {
    return adminClient
  }

  adminClient = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })

  return adminClient
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Тело запроса слишком большое')
  }

  const text = await req.text()
  if (text.length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Тело запроса слишком большое')
  }
  if (text.trim().length === 0) {
    throw new HttpError(400, 'Пустое тело запроса')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Некорректный JSON')
  }

  if (!isRecord(parsed)) {
    throw new HttpError(400, 'Тело запроса должно быть JSON-объектом')
  }

  return parsed
}

function collectTokens(req: Request, body: Record<string, unknown> = {}): string[] {
  const tokens = new Set<string>()

  const headerToken = req.headers.get('x-ingest-token')?.trim()
  if (headerToken) {
    tokens.add(headerToken)
  }

  const authorization = req.headers.get('authorization')?.trim()
  const bearerMatch = authorization?.match(/^Bearer\s+(\S+)$/i)
  if (bearerMatch?.[1]) {
    tokens.add(bearerMatch[1])
  }

  if (typeof body.ingest_token === 'string' && body.ingest_token.trim()) {
    tokens.add(body.ingest_token.trim())
  }

  const url = new URL(req.url)
  const queryToken = url.searchParams.get('ingest_token')?.trim() ?? url.searchParams.get('token')?.trim()
  if (queryToken) {
    tokens.add(queryToken)
  }

  return [...tokens].filter((token) => token.length > 0 && token.length <= 512)
}

async function resolveUserId(
  admin: SupabaseClient,
  req: Request,
  body: Record<string, unknown> = {},
): Promise<string> {
  const tokens = collectTokens(req, body)
  if (tokens.length === 0) {
    throw new HttpError(401, 'Передайте ingest_token в заголовке или теле запроса')
  }

  for (const token of tokens) {
    const { data, error } = await admin.from('profiles').select('id').eq('ingest_token', token).maybeSingle()

    if (error) {
      throw new HttpError(500, `Не удалось проверить ingest_token: ${error.message}`)
    }
    if (data?.id) {
      return String(data.id)
    }
  }

  for (const token of tokens) {
    if (token.split('.').length !== 3) {
      continue
    }

    const { data, error } = await admin.auth.getUser(token)
    if (!error && data.user) {
      return data.user.id
    }
  }

  throw new HttpError(401, 'Неверный ingest_token')
}

async function loadUserCategories(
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

function buildSelectableNames(categories: UserCategory[]): string[] {
  const selectable = categories.filter((c) => !isUnsortedCategoryName(c.name))
  return [AUTO_CATEGORY_LABEL, ...selectable.map((c) => c.name)]
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `Поле ${field} должно быть строкой`)
  }

  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function limitText(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value
}

function normalizeMerchantName(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim().replace(/\s+/g, ' ')
  return trimmed ? limitText(trimmed, MAX_MERCHANT_LENGTH) : null
}

function merchantFromBody(body: Record<string, unknown>): string | null {
  return normalizeMerchantName(body.merchant) ?? normalizeMerchantName(body.merchant_name)
}

function parseExplicitCategoryName(body: Record<string, unknown>): string | undefined {
  const requestedCategory = optionalString(body.category_name, 'category_name')
  return requestedCategory &&
    requestedCategory !== AUTO_CATEGORY_LABEL &&
    !isUnsortedCategoryName(requestedCategory)
    ? requestedCategory
    : undefined
}

function trimOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isCategoryUndefined(categoryId: unknown, categoryName: unknown): boolean {
  const id = typeof categoryId === 'string' ? categoryId.trim() : ''
  if (!id) {
    return true
  }
  const name = typeof categoryName === 'string' ? categoryName.trim().toLowerCase() : ''
  return name === '' || isUnsortedCategoryName(name)
}

function formatAmount(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value)
  }
  return String(Math.round(value * 100) / 100)
}

function findCategoryByName(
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

function parseAmountString(input: string): number {
  const cleaned = input.replace(/[\s\u00A0\u202F]/g, '')
  if (!cleaned) {
    return Number.NaN
  }

  const lastSeparator = Math.max(cleaned.lastIndexOf(','), cleaned.lastIndexOf('.'))
  if (lastSeparator < 0) {
    return Number(cleaned)
  }

  const fraction = cleaned.slice(lastSeparator + 1)
  if (/^\d{1,2}$/.test(fraction)) {
    const integerPart = cleaned.slice(0, lastSeparator).replace(/[.,]/g, '')
    return Number(`${integerPart}.${fraction}`)
  }

  return Number(cleaned.replace(/[.,]/g, ''))
}

function assertAmount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new HttpError(422, 'Не удалось определить положительную сумму')
  }

  const rounded = Math.round(value * 100) / 100
  if (rounded > 999_999_999_999.99) {
    throw new HttpError(422, 'Сумма слишком большая')
  }
  return rounded
}

function normalizeAmount(value: unknown): number {
  if (typeof value === 'number') {
    return assertAmount(value)
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) {
      throw new HttpError(400, 'Не указана сумма')
    }
    if (trimmed.startsWith('-')) {
      throw new HttpError(400, 'Сумма должна быть больше нуля')
    }

    const withoutCurrency = trimmed.replace(/(?:kgs|сом(?:ов|а)?)(?![а-яёa-z]).*$/i, '').trim()
    return assertAmount(parseAmountString(withoutCurrency))
  }

  throw new HttpError(400, 'Поле amount обязательно')
}

function normalizeCurrency(value: unknown): string {
  if (value === undefined || value === null) {
    return 'KGS'
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Поле currency должно быть строкой')
  }

  const trimmed = value.trim()
  if (!trimmed) {
    return 'KGS'
  }
  if (/^(сом|сомов|сома)$/i.test(trimmed)) {
    return 'KGS'
  }
  if (trimmed.length > 8) {
    throw new HttpError(400, 'Слишком длинное значение currency')
  }
  return trimmed.toUpperCase()
}

function normalizeType(value: string | undefined): TransactionType | null {
  if (!value) {
    return null
  }

  const normalized = value.toLowerCase()
  if (normalized === 'income' || normalized === 'доход') {
    return 'income'
  }
  if (normalized === 'expense' || normalized === 'расход') {
    return 'expense'
  }
  return null
}

function hasOccurredAt(value: unknown): boolean {
  if (value === undefined || value === null) {
    return false
  }
  return typeof value === 'string' ? value.trim().length > 0 : true
}

function resolveOccurredAt(value: unknown, fallback: string | null): string {
  if (!hasOccurredAt(value) && fallback) {
    return fallback
  }
  return parseOccurredAt(value)
}

function parseOccurredAt(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return new Date().toISOString()
  }

  let date: Date
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new HttpError(400, 'Некорректная дата occurred_at')
    }
    const milliseconds = Math.abs(value) < 1e12 ? value * 1000 : value
    date = new Date(milliseconds)
  } else if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) {
      return new Date().toISOString()
    }

    if (/^\d{10,13}$/.test(trimmed)) {
      const numeric = Number(trimmed)
      const milliseconds = trimmed.length <= 10 ? numeric * 1000 : numeric
      date = new Date(milliseconds)
    } else {
      date = new Date(trimmed)
    }
  } else {
    throw new HttpError(400, 'Поле occurred_at должно быть строкой или числом')
  }

  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, 'Некорректная дата occurred_at')
  }
  return date.toISOString()
}

function detectCategoryByKeywords(text: string, type: TransactionType): string | null {
  const rules = type === 'income' ? INCOME_CATEGORY_RULES : EXPENSE_CATEGORY_RULES
  const match = rules.find((rule) => rule.keywords.some((keyword) => text.includes(keyword)))
  return match?.category ?? null
}

// --- «Умная память»: правила пользователя из public.category_rules ---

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

function normalizePattern(raw: string): string {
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

function patternMatches(rulePattern: string, normalizedComment: string): boolean {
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

async function findRuleCategory(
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

async function learnCategoryRule(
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

function findAmountMatch(text: string): RegExpExecArray | null {
  const globalRe = new RegExp(RAW_AMOUNT_RE.source, 'gi')
  let balanceMatch: RegExpExecArray | null = null

  for (const match of text.matchAll(globalRe)) {
    const index = match.index ?? 0
    const prefix = text.slice(Math.max(0, index - 24), index)
    if (!BALANCE_CONTEXT_RE.test(prefix)) {
      return match
    }
    balanceMatch ??= match
  }

  return balanceMatch
}

function parseNotification(rawText: string): {
  type: TransactionType
  amount: number
  keywordCategory: string | null
} {
  const text = rawText.trim()
  if (!text) {
    throw new HttpError(400, 'raw_text не может быть пустым')
  }

  const amountMatch = findAmountMatch(text)
  if (!amountMatch) {
    throw new HttpError(422, 'Не удалось найти сумму перед «сом» или KGS')
  }

  const amount = assertAmount(parseAmountString(amountMatch[1]))
  const lowerText = text.toLowerCase()
  const type: TransactionType = INCOME_MARKERS.some((marker) => lowerText.includes(marker)) ? 'income' : 'expense'

  return {
    type,
    amount,
    keywordCategory: detectCategoryByKeywords(lowerText, type),
  }
}

function buildTransaction(body: Record<string, unknown>): BuiltTransaction {
  const rawTextFull = optionalString(body.raw_text, 'raw_text') ?? null
  const storedRawText = rawTextFull ? limitText(rawTextFull, MAX_RAW_TEXT_LENGTH) : null
  const occurredAt = parseOccurredAt(body.occurred_at)
  const requestedSource = optionalString(body.source, 'source')
  const source = limitText(
    requestedSource ?? (rawTextFull ? 'notification' : 'manual'),
    100,
  )
  const explicitCategoryName = parseExplicitCategoryName(body)
  const merchantName = merchantFromBody(body)

  // --- Apple Wallet: сумма/тип/мерчант приходят готовыми JSON-полями ---
  if (source === 'apple_wallet') {
    const type =
      normalizeType(optionalString(body.type, 'type') ?? optionalString(body.kind, 'kind')) ?? 'expense'
    const amount = normalizeAmount(body.amount)
    const comment = limitText(optionalString(body.comment, 'comment') ?? '', 2000)
    const keywordText = `${merchantName ?? ''} ${comment}`.toLowerCase()

    return {
      explicitCategoryName,
      keywordCategory: detectCategoryByKeywords(keywordText, type),
      payload: {
        type,
        amount,
        currency: normalizeCurrency(body.currency),
        category_id: null,
        category_name: explicitCategoryName ? limitText(explicitCategoryName, 100) : 'Не разобрано',
        comment,
        source: 'apple_wallet',
        merchant_name: merchantName,
        raw_text: storedRawText,
        ai_suggested_category: false,
        occurred_at: occurredAt,
        status: 'posted',
        card_mask: null,
        savings_goal_id: null,
        exclude_from_bank_balance: false,
      },
    }
  }

  // --- Пуш банка: app/title/body (новый формат) или raw_text (обратная совместимость) ---
  if (source === 'bank_push') {
    const app = optionalString(body.app, 'app') ?? optionalString(body.bank, 'bank')
    const title = optionalString(body.title, 'title')
    const bodyText = optionalString(body.body, 'body')
    const combinedText = [title, bodyText].filter(Boolean).join('\n')
    const pushText = rawTextFull ?? (combinedText || null)
    if (!pushText) {
      throw new HttpError(400, 'Передайте raw_text или title/body для bank_push')
    }

    const bank = detectBank(app) ?? detectBank(pushText)
    const bankParsed = parseBankNotification(pushText, bank)
    let type: TransactionType
    let amount: number
    let fallbackKeywordCategory: string | null = null
    if (bankParsed) {
      type = bankParsed.type
      amount = assertAmount(bankParsed.amount)
    } else {
      const legacyParsed = parseNotification(pushText)
      type = legacyParsed.type
      amount = legacyParsed.amount
      fallbackKeywordCategory = legacyParsed.keywordCategory
    }
    const resolvedMerchant = merchantName ?? bankParsed?.merchantName ?? null
    const comment = limitText(optionalString(body.comment, 'comment') ?? '', 2000)
    const keywordCategory =
      detectCategoryByKeywords(
        `${resolvedMerchant ?? ''} ${pushText}`.toLowerCase(),
        type,
      ) ?? fallbackKeywordCategory
    const parsedBank = bankParsed?.bank ?? bank
    const parsedBalance = bankParsed?.balance ?? null
    const parsedStatus = bankParsed?.status ?? 'posted'
    const parsedCardMask = bankParsed?.cardMask ?? null

    return {
      explicitCategoryName,
      keywordCategory,
      bankMeta: {
        bank: parsedBank,
        balance: parsedBalance,
      },
      payload: {
        type,
        amount,
        currency: normalizeCurrency(body.currency),
        category_id: null,
        category_name: explicitCategoryName ? limitText(explicitCategoryName, 100) : 'Не разобрано',
        comment,
        source: 'bank_push',
        merchant_name: resolvedMerchant,
        raw_text: limitText(pushText, MAX_RAW_TEXT_LENGTH),
        bank: parsedBank,
        balance: parsedBalance,
        ai_suggested_category: false,
        occurred_at: resolveOccurredAt(body.occurred_at, bankParsed?.occurredAt ?? null),
        status: parsedStatus,
        card_mask: parsedCardMask,
        savings_goal_id: null,
        exclude_from_bank_balance: false,
      },
    }
  }

  // --- Обратная совместимость: notification / manual / прочие source ---
  if (rawTextFull) {
    const bank = detectBank(rawTextFull)
    const bankParsed = parseBankNotification(rawTextFull, bank)
    const legacyParsed = bankParsed ? null : parseNotification(rawTextFull)
    const type = bankParsed?.type ?? legacyParsed?.type ?? 'expense'
    const amount = bankParsed
      ? assertAmount(bankParsed.amount)
      : (legacyParsed?.amount ?? normalizeAmount(body.amount))
    const merchant_name = merchantName ?? bankParsed?.merchantName ?? null
    return {
      explicitCategoryName,
      keywordCategory:
        detectCategoryByKeywords(
          `${merchant_name ?? ''} ${rawTextFull}`.toLowerCase(),
          type,
        ) ??
        legacyParsed?.keywordCategory ??
        null,
      payload: {
        type,
        amount,
        currency: 'KGS',
        category_id: null,
        category_name: explicitCategoryName ? limitText(explicitCategoryName, 100) : 'Не разобрано',
        comment: limitText(optionalString(body.comment, 'comment') ?? '', 2000),
        source,
        merchant_name,
        raw_text: storedRawText,
        bank: bankParsed?.bank ?? bank,
        balance: bankParsed?.balance ?? null,
        ai_suggested_category: false,
        occurred_at: resolveOccurredAt(body.occurred_at, bankParsed?.occurredAt ?? null),
        status: bankParsed?.status ?? 'posted',
        card_mask: bankParsed?.cardMask ?? null,
        savings_goal_id: null,
        exclude_from_bank_balance: false,
      },
    }
  }

  const type = normalizeType(optionalString(body.type, 'type') ?? optionalString(body.kind, 'kind'))
  if (!type) {
    throw new HttpError(400, 'Поле type должно быть income или expense')
  }

  const comment = limitText(optionalString(body.comment, 'comment') ?? '', 2000)
  return {
    explicitCategoryName,
    keywordCategory: detectCategoryByKeywords(comment.toLowerCase(), type),
    payload: {
      type,
      amount: normalizeAmount(body.amount),
      currency: normalizeCurrency(body.currency),
      category_id: null,
      category_name: explicitCategoryName ? limitText(explicitCategoryName, 100) : 'Не разобрано',
      comment,
      source,
      merchant_name: merchantName,
      raw_text: storedRawText,
      ai_suggested_category: false,
      occurred_at: occurredAt,
      status: 'posted',
      card_mask: null,
      savings_goal_id: null,
      exclude_from_bank_balance: false,
    },
  }
}

// --- AI-категоризация Apple Wallet по названию фирмы (Gemini) ---

function extractGeminiText(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.candidates) || payload.candidates.length === 0) {
    return null
  }

  const first = payload.candidates[0]
  if (!isRecord(first) || !isRecord(first.content) || !Array.isArray(first.content.parts)) {
    return null
  }

  const text = first.content.parts
    .filter((part) => !(isRecord(part) && part.thought === true))
    .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim()

  if (!text) {
    return null
  }

  return text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}

async function suggestCategoryWithGemini(
  merchant: string,
  amount: number,
  type: TransactionType,
  categories: UserCategory[],
): Promise<UserCategory | null> {
  const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
  if (!apiKey) {
    return null
  }

  const candidates = categories.filter(
    (category) =>
      (category.type === type || category.type === 'both') &&
      !isUnsortedCategoryName(category.name),
  )
  if (candidates.length === 0) {
    return null
  }

  const prompt = [
    'Ты помогаешь категоризировать личные траты по названию магазина или фирмы из Apple Pay.',
    'Верни ТОЛЬКО JSON-объект без markdown и пояснений: {"category_id":"...","category_name":"..."}',
    'Выбери наиболее вероятную категорию из списка категорий пользователя по названию фирмы.',
    'Примеры: GLOBUS → Продукты, YANDEX GO → Такси, BUBLIK → Кафе, APTEKA → Здоровье.',
    'Если название непонятно, верни пустые строки: {"category_id":"","category_name":""}.',
    '',
    `Название фирмы (merchant): ${merchant}`,
    `Сумма: ${amount} KGS`,
    `Тип операции: ${type === 'income' ? 'доход' : 'расход'}`,
    `Категории пользователя (JSON): ${JSON.stringify(candidates.map((c) => ({ id: c.id, name: c.name })))}`,
  ].join('\n')

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 256,
            responseMimeType: 'application/json',
            thinkingConfig: {
              thinkingBudget: 0,
            },
            responseSchema: {
              type: 'OBJECT',
              properties: {
                category_id: { type: 'STRING' },
                category_name: { type: 'STRING' },
              },
              required: ['category_id', 'category_name'],
              propertyOrdering: ['category_id', 'category_name'],
            },
          },
        }),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      },
    )

    if (!response.ok) {
      const details = await response.text().catch(() => '')
      console.error('Gemini category error', response.status, details.slice(0, 300))
      return null
    }

    const payload: unknown = await response.json()
    const text = extractGeminiText(payload)
    if (!text) {
      return null
    }

    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) {
      return null
    }

    const requestedId = typeof parsed.category_id === 'string' ? parsed.category_id.trim() : ''
    const requestedName = typeof parsed.category_name === 'string' ? parsed.category_name.trim() : ''

    if (requestedId) {
      const byId = candidates.find((category) => category.id === requestedId)
      if (byId) {
        return byId
      }
    }

    if (requestedName && !isUnsortedCategoryName(requestedName)) {
      const byName = candidates.find(
        (category) => category.name.toLowerCase() === requestedName.toLowerCase(),
      )
      if (byName) {
        return byName
      }
    }

    return null
  } catch (error) {
    console.error(
      'Gemini category request failed',
      error instanceof Error ? error.message : error,
    )
    return null
  }
}

async function resolveAppleWalletCategory(
  admin: SupabaseClient,
  userId: string,
  payload: TransactionPayload,
  explicitCategoryName: string | undefined,
  categories: UserCategory[],
  allCategories: UserCategory[],
  skipAiForMerchant: string | null = null,
): Promise<CategoryResolution> {
  const byName = (name: string) => findCategoryByName(categories, allCategories, name)

  // 1. Явно переданная категория из тела запроса.
  if (explicitCategoryName) {
    const matched = byName(explicitCategoryName)
    if (matched) {
      return {
        categoryId: matched.id,
        categoryName: matched.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  const merchant = (payload.merchant_name ?? '').trim()
  const comment = payload.comment.trim()

  // 2. Правила «Умной памяти» по мерчанту, затем по комментарию.
  if (merchant) {
    const merchantRule = await findRuleCategory(admin, userId, payload.type, merchant)
    if (merchantRule && !isUnsortedCategoryName(merchantRule.name)) {
      return {
        categoryId: merchantRule.id,
        categoryName: merchantRule.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  if (comment && comment.toLowerCase() !== merchant.toLowerCase()) {
    const commentRule = await findRuleCategory(admin, userId, payload.type, comment)
    if (commentRule && !isUnsortedCategoryName(commentRule.name)) {
      return {
        categoryId: commentRule.id,
        categoryName: commentRule.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  // 3. Ключевые слова по мерчанту/комментарию.
  const keywordText = `${merchant} ${comment}`.toLowerCase()
  const keywordCategory = detectCategoryByKeywords(keywordText, payload.type)
  if (keywordCategory) {
    const matched = byName(keywordCategory)
    if (matched && !isUnsortedCategoryName(matched.name)) {
      return {
        categoryId: matched.id,
        categoryName: matched.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  // 4. Gemini по названию фирмы.
  const canTryAi =
    Boolean(merchant) &&
    (!skipAiForMerchant ||
      skipAiForMerchant.trim().toLowerCase() !== merchant.toLowerCase())

  if (canTryAi) {
    const aiCategory = await suggestCategoryWithGemini(
      merchant,
      payload.amount,
      payload.type,
      categories,
    )
    if (aiCategory) {
      return {
        categoryId: aiCategory.id,
        categoryName: aiCategory.name,
        aiSuggested: true,
        resolved: true,
        aiAttempted: true,
      }
    }
  }

  const fallback = byName('Не разобрано') ?? byName('Прочее')
  return {
    categoryId: fallback?.id ?? null,
    categoryName: fallback?.name ?? 'Не разобрано',
    aiSuggested: false,
    resolved: false,
    aiAttempted: canTryAi,
  }
}

// --- Дедупликация apple_wallet + bank_push ---

function isMissingRpcError(error: { code?: string | null; message?: string | null }): boolean {
  const code = error.code ?? ''
  const message = (error.message ?? '').toLowerCase()
  if (code === 'PGRST202' || code === '42883') {
    return true
  }
  return (
    message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'))
  )
}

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

async function claimTransactionViaRpc(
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

async function claimTransactionFallback(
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

async function finalizeMergedTransaction(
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
async function maybeNotifyDebtRepayment(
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

function isSavingsCategoryName(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'копилка'
}

async function maybeSendPush(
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


async function loadActiveSavingsGoals(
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

async function loadNearbyTransactions(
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

async function loadActiveTopupIntents(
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

async function consumeTopupIntent(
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

async function ensureSavingsCategory(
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

async function applySavingsOutcome(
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  // --- GET: получение списка актуальных категорий ---
  if (req.method === 'GET') {
    try {
      const admin = getAdminClient()
      const userId = await resolveUserId(admin, req)
      const url = new URL(req.url)
      const filterType = normalizeType(url.searchParams.get('type') ?? undefined)
      const categories = await loadUserCategories(admin, userId, filterType)
      const selectable = categories.filter((c) => !isUnsortedCategoryName(c.name))

      return json({
        names: buildSelectableNames(categories),
        categories: selectable,
      })
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: error.message }, error.status)
      }
      console.error('ingest-transaction GET error', error)
      return json({ error: 'Внутренняя ошибка сервера' }, 500)
    }
  }

  // --- PATCH: обновление категории и комментария уже сохранённой операции ---
  if (req.method === 'PATCH') {
    try {
      const body = await readJson(req)
      const admin = getAdminClient()
      const userId = await resolveUserId(admin, req, body)

      const transactionId =
        optionalString(body.transaction_id, 'transaction_id') ?? optionalString(body.id, 'id')
      if (!transactionId) {
        throw new HttpError(400, 'Поле transaction_id обязательно для PATCH')
      }

      const { data: existingTx, error: fetchError } = await admin
        .from('transactions')
        .select('id, type, comment, category_id, category_name')
        .eq('id', transactionId)
        .eq('user_id', userId)
        .maybeSingle()

      if (fetchError) {
        throw new HttpError(500, `Ошибка поиска транзакции: ${fetchError.message}`)
      }
      if (!existingTx) {
        throw new HttpError(404, 'Транзакция не найдена')
      }

      const txType = (existingTx.type === 'income' ? 'income' : 'expense') as TransactionType
      const newComment =
        body.comment !== undefined
          ? limitText(optionalString(body.comment, 'comment') ?? '', 2000)
          : String(existingTx.comment ?? '')

      const requestedCategory = optionalString(body.category_name, 'category_name')
      const updates: Record<string, unknown> = {
        comment: newComment,
      }

      if (
        requestedCategory &&
        requestedCategory !== AUTO_CATEGORY_LABEL &&
        !isUnsortedCategoryName(requestedCategory)
      ) {
        const userCategories = await loadUserCategories(admin, userId, txType)
        const allUserCategories = await loadUserCategories(admin, userId, null)
        const matched = findCategoryByName(userCategories, allUserCategories, requestedCategory)

        if (matched) {
          updates.category_id = matched.id
          updates.category_name = matched.name
          updates.is_reviewed = true
          // Пользователь подтвердил категорию — она больше не «предложенная ИИ».
          updates.ai_suggested_category = false
          if (newComment && matched.name.toLowerCase() !== 'прочее') {
            await learnCategoryRule(admin, userId, txType, newComment, matched.id)
          }
        }
      } else if (newComment) {
        // Если нажали «✨ Авто», но дописали комментарий «Что это?» — пробуем подобрать по новому комментарию
        const learned = await findRuleCategory(admin, userId, txType, newComment)
        if (learned && !isUnsortedCategoryName(learned.name)) {
          updates.category_id = learned.id
          updates.category_name = learned.name
          updates.is_reviewed = true
          updates.ai_suggested_category = false
        }
      }

      const { data: updatedTx, error: updateError } = await admin
        .from('transactions')
        .update(updates)
        .eq('id', transactionId)
        .eq('user_id', userId)
        .select('*')
        .single()

      if (updateError) {
        throw new HttpError(500, `Не удалось обновить операцию: ${updateError.message}`)
      }

      // Операция отредактирована/категоризирована — уведомление по ней больше не актуально.
      const { error: notificationError } = await admin
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('transaction_id', transactionId)
        .is('read_at', null)

      if (notificationError) {
        console.error(
          'ingest-transaction PATCH: не удалось отметить уведомление прочитанным',
          notificationError.message,
        )
      }

      return json({ transaction: updatedTx }, 200)
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: error.message }, error.status)
      }
      console.error('ingest-transaction PATCH error', error)
      return json({ error: 'Внутренняя ошибка сервера' }, 500)
    }
  }

  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается' }, 405)
  }

  // --- POST: первичное мгновенное сохранение операции ---
  try {
    const body = await readJson(req)
    const admin = getAdminClient()
    const userId = await resolveUserId(admin, req, body)
    const { payload, explicitCategoryName, keywordCategory, bankMeta } = buildTransaction(body)
    const isAutoSource = AUTO_SOURCES.has(payload.source)

    if (payload.status === 'declined') {
      payload.category_id = null
      payload.category_name = 'Не разобрано'
      payload.comment = ''
      payload.merchant_name = null
      payload.ai_suggested_category = false
      let declinedTransaction: Record<string, unknown>
      if (isAutoSource) {
        const outcome =
          (await claimTransactionViaRpc(admin, userId, payload, true)) ??
          (await claimTransactionFallback(admin, userId, payload, true))
        declinedTransaction = outcome.transaction
      } else {
        const { data, error } = await admin
          .from('transactions')
          .insert({
            user_id: userId,
            ...payload,
            is_reviewed: true,
          })
          .select('*')
          .single()
        if (error) {
          throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
        }
        declinedTransaction = data as Record<string, unknown>
      }
      return json(
        {
          transaction: declinedTransaction,
          transaction_id: declinedTransaction.id,
        },
        201,
      )
    }

    const userCategories = await loadUserCategories(admin, userId, payload.type)
    const allUserCategories = await loadUserCategories(admin, userId, null)

    let isReviewed = false
    let aiAttemptedMerchant: string | null = null

    if (payload.source === 'apple_wallet') {
      const resolution = await resolveAppleWalletCategory(
        admin,
        userId,
        payload,
        explicitCategoryName,
        userCategories,
        allUserCategories,
      )
      payload.category_id = resolution.categoryId
      payload.category_name = resolution.categoryName
      payload.ai_suggested_category = resolution.aiSuggested
      if (resolution.aiAttempted) {
        aiAttemptedMerchant = payload.merchant_name
      }
      // Пользователь ещё не подтвердил, что это была за покупка.
      isReviewed = false
    } else {
      let isResolved = false

      if (explicitCategoryName) {
        const matched = findCategoryByName(userCategories, allUserCategories, explicitCategoryName)
        if (matched) {
          payload.category_id = matched.id
          payload.category_name = matched.name
          isResolved = true
          if (payload.comment && matched.name.toLowerCase() !== 'прочее') {
            await learnCategoryRule(admin, userId, payload.type, payload.comment, matched.id)
          }
        }
      }

      if (!isResolved) {
        const learnedCategory = await findRuleCategory(admin, userId, payload.type, payload.comment)
        if (learnedCategory && !isUnsortedCategoryName(learnedCategory.name)) {
          payload.category_id = learnedCategory.id
          payload.category_name = learnedCategory.name
          isResolved = true
        }
      }

      if (!isResolved && keywordCategory) {
        const matchedKeywordCat = findCategoryByName(
          userCategories,
          allUserCategories,
          keywordCategory,
        )
        if (matchedKeywordCat) {
          payload.category_id = matchedKeywordCat.id
          payload.category_name = matchedKeywordCat.name
          isResolved = true
        }
      }

      // bank_push: если банк явно передал merchant, пробуем правила/ключевые слова по нему.
      if (!isResolved && payload.source === 'bank_push' && payload.merchant_name) {
        const merchantRule = await findRuleCategory(
          admin,
          userId,
          payload.type,
          payload.merchant_name,
        )
        if (merchantRule && !isUnsortedCategoryName(merchantRule.name)) {
          payload.category_id = merchantRule.id
          payload.category_name = merchantRule.name
          isResolved = true
        } else {
          const merchantKeyword = detectCategoryByKeywords(
            payload.merchant_name.toLowerCase(),
            payload.type,
          )
          if (merchantKeyword) {
            const matchedKeywordCat = findCategoryByName(
              userCategories,
              allUserCategories,
              merchantKeyword,
            )
            if (matchedKeywordCat) {
              payload.category_id = matchedKeywordCat.id
              payload.category_name = matchedKeywordCat.name
              isResolved = true
            }
          }
        }
      }

      if (!isResolved) {
        const unsortedCat =
          findCategoryByName(userCategories, allUserCategories, 'Не разобрано') ??
          findCategoryByName(userCategories, allUserCategories, 'Без категории') ??
          findCategoryByName(userCategories, allUserCategories, 'Прочее')
        if (unsortedCat) {
          payload.category_id = unsortedCat.id
          payload.category_name = unsortedCat.name
        } else {
          payload.category_id = null
          payload.category_name = 'Не разобрано'
        }
      }

      payload.ai_suggested_category = false
      isReviewed = isResolved
    }

    let savingsPlan: SavingsEffectPlan | null = null
    let savingsCategoryId: string | null = null
    if (payload.bank || payload.card_mask) {
      const savingsGoals = await loadActiveSavingsGoals(admin, userId)
      if (savingsGoals.length > 0) {
        const nearbyTransactions = await loadNearbyTransactions(
          admin,
          userId,
          payload.occurred_at,
        )
        const topupIntents = await loadActiveTopupIntents(admin, userId)
        const plan = planSavingsAutomation({
          transaction: {
            type: payload.type,
            amount: payload.amount,
            bank: payload.bank ?? null,
            card_mask: payload.card_mask,
            status: payload.status,
            category_name: payload.category_name,
            comment: payload.comment,
            merchant_name: payload.merchant_name,
            raw_text: payload.raw_text,
            occurred_at: payload.occurred_at,
          },
          goals: savingsGoals,
          nearbyTransactions,
          intents: topupIntents,
        })
        if (plan) {
          const category = await ensureSavingsCategory(admin, userId, allUserCategories)
          savingsCategoryId = category?.id ?? null
          payload.category_id = savingsCategoryId
          payload.category_name = 'Копилка'
          payload.comment = plan.title
          payload.ai_suggested_category = false
          payload.savings_goal_id = plan.goalId
          payload.exclude_from_bank_balance = plan.patch.exclude_from_bank_balance
          if (plan.clearBalance) {
            payload.balance = null
          }
          isReviewed = true
          savingsPlan = plan
        }
      }
    }

    let merged = false
    let transaction: Record<string, unknown>

    if (isAutoSource) {
      const outcome =
        (await claimTransactionViaRpc(admin, userId, payload, isReviewed)) ??
        (await claimTransactionFallback(admin, userId, payload, isReviewed))
      merged = outcome.merged
      transaction = outcome.transaction
    } else {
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

      transaction = data as Record<string, unknown>
    }

    if (merged) {
      const finalized = await finalizeMergedTransaction(
        admin,
        userId,
        transaction,
        payload,
        userCategories,
        allUserCategories,
        aiAttemptedMerchant,
      )
      if (savingsPlan) {
        await applySavingsOutcome(admin, userId, finalized, savingsPlan, savingsCategoryId)
      }
      // При склейке push не отправляем.
      return json(
        {
          merged: true,
          transaction_id: finalized.id ?? transaction.id,
          transaction: finalized,
        },
        200,
      )
    }

    if (savingsPlan) {
      await applySavingsOutcome(admin, userId, transaction, savingsPlan, savingsCategoryId)
    } else {
      await maybeSendPush(admin, userId, transaction, payload)
      await maybeNotifyDebtRepayment(admin, userId, transaction, payload)
    }

    const response: Record<string, unknown> = {
      transaction,
      transaction_id: transaction.id,
      category_names: buildSelectableNames(userCategories),
    }

    if (payload.raw_text) {
      response.parsed = {
        type: payload.type,
        amount: payload.amount,
        currency: payload.currency,
        category_id: payload.category_id,
        category_name: payload.category_name,
        ...(bankMeta
          ? {
              bank: bankMeta.bank,
              balance: bankMeta.balance,
              merchant_name: payload.merchant_name,
            }
          : {}),
      }
    }

    return json(response, 201)
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status)
    }

    console.error('ingest-transaction error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
