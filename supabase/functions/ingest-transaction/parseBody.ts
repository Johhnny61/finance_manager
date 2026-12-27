// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { detectBank, parseBankNotification } from '../_shared/bankNotification.ts'
import { HttpError } from '../_shared/http.ts'
import { detectCategoryByKeywords } from './categories.ts'
import {
  AUTO_CATEGORY_LABEL,
  MAX_BODY_BYTES,
  MAX_MERCHANT_LENGTH,
  MAX_RAW_TEXT_LENGTH,
  isRecord,
  isUnsortedCategoryName,
  type BuiltTransaction,
  type TransactionType,
} from './types.ts'

const RAW_AMOUNT_RE =
  /(\d+(?:[ \u00A0\u202F]\d{3}){0,4}(?:[.,]\d{1,2})?|\d{1,3}(?:[.,]\d{3}){1,4}(?:[.,]\d{1,2})?)\s*(?:kgs|сом(?:ов|а)?)(?![а-яёa-z])/i

const BALANCE_CONTEXT_RE = /(?:баланс|остаток|доступно)(?![а-яёa-z])[^.!?\n]{0,24}:?\s*$/i

const INCOME_MARKERS = ['пополнени', 'зачислени', 'поступлени', 'перевод от']

export async function readJson(req: Request): Promise<Record<string, unknown>> {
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

export function collectTokens(req: Request, body: Record<string, unknown> = {}): string[] {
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

export async function resolveUserId(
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

export function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `Поле ${field} должно быть строкой`)
  }

  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

export function limitText(value: string, maxLength: number): string {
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

export function normalizeType(value: string | undefined): TransactionType | null {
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

export function buildTransaction(body: Record<string, unknown>): BuiltTransaction {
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
