// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ingest-token',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
}

const MAX_BODY_BYTES = 64 * 1024
const AUTO_CATEGORY_LABEL = '✨ Авто (по правилам)'
const UNSORTED_CATEGORY_NAME = 'не разобрано'

type TransactionType = 'income' | 'expense'

interface TransactionPayload {
  type: TransactionType
  amount: number
  currency: string
  category_id: string | null
  category_name: string
  comment: string
  source: string
  occurred_at: string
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
    const key = `${item.type}:${item.name.toLowerCase()}`
    const existing = dedupedMap.get(key)
    if (!existing || (!existing.isUserOwned && item.isUserOwned)) {
      dedupedMap.set(key, item)
    }
  }

  return [...dedupedMap.values()]
}

function buildSelectableNames(categories: UserCategory[]): string[] {
  const selectable = categories.filter((c) => c.name.toLowerCase() !== UNSORTED_CATEGORY_NAME)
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

function buildTransaction(body: Record<string, unknown>): {
  payload: TransactionPayload
  explicitCategoryName: string | undefined
  keywordCategory: string | null
} {
  const rawText = optionalString(body.raw_text, 'raw_text')
  const occurredAt = parseOccurredAt(body.occurred_at)
  const source = limitText(
    optionalString(body.source, 'source') ?? (rawText ? 'notification' : 'manual'),
    100,
  )
  const requestedCategory = optionalString(body.category_name, 'category_name')
  const explicitCategoryName =
    requestedCategory &&
    requestedCategory !== AUTO_CATEGORY_LABEL &&
    requestedCategory.toLowerCase() !== UNSORTED_CATEGORY_NAME
      ? requestedCategory
      : undefined

  if (rawText) {
    const parsed = parseNotification(rawText)
    return {
      explicitCategoryName,
      keywordCategory: parsed.keywordCategory,
      payload: {
        type: parsed.type,
        amount: parsed.amount,
        currency: 'KGS',
        category_id: null,
        category_name: explicitCategoryName ? limitText(explicitCategoryName, 100) : 'Не разобрано',
        comment: limitText(optionalString(body.comment, 'comment') ?? rawText, 2000),
        source,
        occurred_at: occurredAt,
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
      occurred_at: occurredAt,
    },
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
      const selectable = categories.filter((c) => c.name.toLowerCase() !== UNSORTED_CATEGORY_NAME)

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
        requestedCategory.toLowerCase() !== UNSORTED_CATEGORY_NAME
      ) {
        const userCategories = await loadUserCategories(admin, userId, txType)
        const allUserCategories = await loadUserCategories(admin, userId, null)
        const targetLower = requestedCategory.toLowerCase()
        const matched =
          userCategories.find((c) => c.name.toLowerCase() === targetLower) ??
          allUserCategories.find((c) => c.name.toLowerCase() === targetLower)

        if (matched) {
          updates.category_id = matched.id
          updates.category_name = matched.name
          updates.is_reviewed = true
          if (newComment && matched.name.toLowerCase() !== 'прочее') {
            await learnCategoryRule(admin, userId, txType, newComment, matched.id)
          }
        }
      } else if (newComment) {
        // Если нажали «✨ Авто», но дописали комментарий «Что это?» — пробуем подобрать по новому комментарию
        const learned = await findRuleCategory(admin, userId, txType, newComment)
        if (learned && learned.name.toLowerCase() !== UNSORTED_CATEGORY_NAME) {
          updates.category_id = learned.id
          updates.category_name = learned.name
          updates.is_reviewed = true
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
    const { payload, explicitCategoryName, keywordCategory } = buildTransaction(body)

    const userCategories = await loadUserCategories(admin, userId, payload.type)
    const allUserCategories = await loadUserCategories(admin, userId, null)

    const findCategoryByName = (name: string) => {
      const target = name.trim().toLowerCase()
      return (
        userCategories.find((c) => c.name.toLowerCase() === target) ??
        allUserCategories.find((c) => c.name.toLowerCase() === target) ??
        null
      )
    }

    let isResolved = false

    if (explicitCategoryName) {
      const matched = findCategoryByName(explicitCategoryName)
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
      if (learnedCategory && learnedCategory.name.toLowerCase() !== UNSORTED_CATEGORY_NAME) {
        payload.category_id = learnedCategory.id
        payload.category_name = learnedCategory.name
        isResolved = true
      }
    }

    if (!isResolved && keywordCategory) {
      const matchedKeywordCat = findCategoryByName(keywordCategory)
      if (matchedKeywordCat) {
        payload.category_id = matchedKeywordCat.id
        payload.category_name = matchedKeywordCat.name
        isResolved = true
      }
    }

    if (!isResolved) {
      const unsortedCat = findCategoryByName('Не разобрано') ?? findCategoryByName('Прочее')
      if (unsortedCat) {
        payload.category_id = unsortedCat.id
        payload.category_name = unsortedCat.name
      } else {
        payload.category_id = null
        payload.category_name = 'Не разобрано'
      }
    }

    const { data, error } = await admin
      .from('transactions')
      .insert({
        user_id: userId,
        ...payload,
        is_reviewed: isResolved,
      })
      .select('*')
      .single()

    if (error) {
      throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
    }

    const response: Record<string, unknown> = {
      transaction: data,
      transaction_id: data.id,
      category_names: buildSelectableNames(userCategories),
    }

    if (optionalString(body.raw_text, 'raw_text')) {
      response.parsed = {
        type: payload.type,
        amount: payload.amount,
        currency: payload.currency,
        category_id: payload.category_id,
        category_name: payload.category_name,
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