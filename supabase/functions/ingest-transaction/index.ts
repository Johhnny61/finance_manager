// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ingest-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MAX_BODY_BYTES = 64 * 1024

type TransactionType = 'income' | 'expense'

interface TransactionPayload {
  type: TransactionType
  amount: number
  currency: string
  category_name: string
  comment: string
  source: string
  occurred_at: string
}

interface CategoryRule {
  category: string
  keywords: string[]
}

// Число перед «сом» / KGS. Пробелы — разделители тысяч, запятая/точка — копейки.
// Квантификаторы ограничены, чтобы исключить катастрофический backtracking.
const RAW_AMOUNT_RE =
  /(\d+(?:[ \u00A0\u202F]\d{3}){0,4}(?:[.,]\d{1,2})?|\d{1,3}(?:[.,]\d{3}){1,4}(?:[.,]\d{1,2})?)\s*(?:kgs|сом(?:ов|а)?)(?![а-яёa-z])/i

// Уведомления банков часто заканчиваются строкой «Баланс: … сом». Если в
// тексте есть другая сумма, предпочитаем её, чтобы не записать баланс.
// «Пополнение баланса на …» намеренно не считается строкой баланса.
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

function collectTokens(req: Request, body: Record<string, unknown>): string[] {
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

async function resolveUserId(admin: SupabaseClient, req: Request, body: Record<string, unknown>): Promise<string> {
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

  // Дополнительно принимаем обычный Supabase access_token.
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

function detectCategory(text: string, type: TransactionType): string {
  const rules = type === 'income' ? INCOME_CATEGORY_RULES : EXPENSE_CATEGORY_RULES
  const match = rules.find((rule) => rule.keywords.some((keyword) => text.includes(keyword)))
  return match?.category ?? 'Прочее'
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

function parseNotification(rawText: string): Pick<TransactionPayload, 'type' | 'amount' | 'category_name'> {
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
    category_name: detectCategory(lowerText, type),
  }
}

function buildTransaction(body: Record<string, unknown>): TransactionPayload {
  const rawText = optionalString(body.raw_text, 'raw_text')
  const occurredAt = parseOccurredAt(body.occurred_at)
  const source = limitText(
    optionalString(body.source, 'source') ?? (rawText ? 'notification' : 'manual'),
    100,
  )

  if (rawText) {
    const parsed = parseNotification(rawText)
    return {
      type: parsed.type,
      amount: parsed.amount,
      currency: 'KGS',
      category_name: parsed.category_name,
      comment: limitText(optionalString(body.comment, 'comment') ?? rawText, 2000),
      source,
      occurred_at: occurredAt,
    }
  }

  const type = normalizeType(optionalString(body.type, 'type') ?? optionalString(body.kind, 'kind'))
  if (!type) {
    throw new HttpError(400, 'Поле type должно быть income или expense')
  }

  return {
    type,
    amount: normalizeAmount(body.amount),
    currency: normalizeCurrency(body.currency),
    category_name: limitText(optionalString(body.category_name, 'category_name') ?? 'Прочее', 100),
    comment: limitText(optionalString(body.comment, 'comment') ?? '', 2000),
    source,
    occurred_at: occurredAt,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается' }, 405)
  }

  try {
    const body = await readJson(req)
    const admin = getAdminClient()
    const userId = await resolveUserId(admin, req, body)
    const payload = buildTransaction(body)

    const { data, error } = await admin
      .from('transactions')
      .insert({
        user_id: userId,
        ...payload,
        is_reviewed: false,
      })
      .select('*')
      .single()

    if (error) {
      throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
    }

    const response: Record<string, unknown> = { transaction: data }
    if (optionalString(body.raw_text, 'raw_text')) {
      response.parsed = {
        type: payload.type,
        amount: payload.amount,
        currency: payload.currency,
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
