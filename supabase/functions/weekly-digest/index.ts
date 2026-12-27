// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { sendPushNotification } from '../_shared/notifications.ts'
import { fetchAllPages } from '../_shared/pagination.ts'

const BISHKEK_TIME_ZONE = 'Asia/Bishkek'
const BISHKEK_OFFSET = '+06:00'
const UNSORTED_CATEGORY_NAMES = new Set(['не разобрано', 'без категории'])

const bishkekPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BISHKEK_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const kgsFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 2,
})

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

interface BishkekDateParts {
  year: number
  month: number
  day: number
  dateKey: string
}

interface TransactionRow {
  id?: string
  type?: string
  amount?: number | string
  category_id?: string | null
  category_name?: string | null
  comment?: string | null
  merchant_name?: string | null
  occurred_at?: string
  is_reviewed?: boolean | null
  status?: string | null
  exclude_from_bank_balance?: boolean | null
  savings_goal_id?: string | null
}

interface ProfileRow {
  id?: string
  telegram_chat_id?: number | string | null
  first_name?: string | null
  username?: string | null
}

interface DigestPayload {
  period_start: string
  period_end: string
  expense_current: number
  expense_previous: number
  expense_delta_percent: number | null
  top_category: { name: string; amount: number } | null
  largest_purchase: {
    amount: number
    merchant_name: string | null
    category_name: string | null
    comment: string
    occurred_at: string
  } | null
  uncategorized_count: number
  generated_at: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim()
  if (!value) {
    throw new HttpError(500, `Не настроена переменная окружения ${name}`)
  }
  return value
}

function getAdminClient(): SupabaseClient {
  return createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
}

function safeEqual(left: string, right: string): boolean {
  if (left.length === 0 || right.length === 0 || left.length !== right.length) {
    return false
  }
  let diff = 0
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return diff === 0
}

/** Доступ только по Authorization: Bearer CRON_SECRET или SUPABASE_SERVICE_ROLE_KEY. */
function isAuthorized(req: Request): boolean {
  const header = req.headers.get('authorization')?.trim() ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  const token = match?.[1]?.trim() ?? ''
  if (!token) {
    return false
  }
  const secrets = [Deno.env.get('CRON_SECRET'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')]
    .map((value) => value?.trim() ?? '')
    .filter((value) => value.length > 0)
  return secrets.some((secret) => safeEqual(token, secret))
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0')
}

function getBishkekDateParts(date: Date): BishkekDateParts {
  let year = 0
  let month = 0
  let day = 0
  for (const part of bishkekPartsFormatter.formatToParts(date)) {
    if (part.type === 'year') year = Number(part.value)
    if (part.type === 'month') month = Number(part.value)
    if (part.type === 'day') day = Number(part.value)
  }
  if (!year || !month || !day) {
    const fallback = new Date(date.getTime() + 6 * 60 * 60 * 1000)
    year = fallback.getUTCFullYear()
    month = fallback.getUTCMonth() + 1
    day = fallback.getUTCDate()
  }
  return {
    year,
    month,
    day,
    dateKey: `${year}-${padTwo(month)}-${padTwo(day)}`,
  }
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) {
    return dateKey
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function dateKeyStartIso(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00${BISHKEK_OFFSET}`).toISOString()
}

function dateKeyEndExclusiveIso(dateKey: string): string {
  return dateKeyStartIso(addDaysToDateKey(dateKey, 1))
}

function formatKgs(value: number): string {
  return `${kgsFormatter.format(Number.isFinite(value) ? value : 0)} сом`
}

function formatShortRange(startKey: string, endKey: string): string {
  const left = `${startKey.slice(8, 10)}.${startKey.slice(5, 7)}`
  const right = `${endKey.slice(8, 10)}.${endKey.slice(5, 7)}`
  return `${left}–${right}`
}

function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

function isUnsortedCategoryName(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    UNSORTED_CATEGORY_NAMES.has(value.trim().toLowerCase())
  )
}

function isUncategorized(row: TransactionRow): boolean {
  if (row.is_reviewed !== true) {
    return true
  }
  if (isUnsortedCategoryName(row.category_name)) {
    return true
  }
  return !row.category_id && !String(row.category_name ?? '').trim()
}

function buildPayload(
  rows: TransactionRow[],
  periodStart: string,
  periodEnd: string,
  now: Date,
): DigestPayload {
  const currentStartMs = new Date(dateKeyStartIso(periodStart)).getTime()
  const currentEndMs = new Date(dateKeyEndExclusiveIso(periodEnd)).getTime()
  const previousStartKey = addDaysToDateKey(periodStart, -7)
  const previousEndKey = addDaysToDateKey(periodStart, -1)
  const previousStartMs = new Date(dateKeyStartIso(previousStartKey)).getTime()
  const previousEndMs = new Date(dateKeyEndExclusiveIso(previousEndKey)).getTime()

  const currentExpenses: TransactionRow[] = []
  let expensePrevious = 0
  let uncategorizedCount = 0

  for (const row of rows) {
    if (row.status === 'declined') {
      continue
    }
    if (row.savings_goal_id || row.exclude_from_bank_balance === true) {
      continue
    }
    const time = new Date(String(row.occurred_at ?? '')).getTime()
    if (!Number.isFinite(time)) {
      continue
    }
    const inCurrent = time >= currentStartMs && time < currentEndMs
    if (inCurrent && isUncategorized(row)) {
      uncategorizedCount += 1
    }
    if (row.type !== 'expense') {
      continue
    }
    if (inCurrent) {
      currentExpenses.push(row)
    } else if (time >= previousStartMs && time < previousEndMs) {
      expensePrevious += toNumber(row.amount)
    }
  }

  let expenseCurrent = 0
  const byCategory = new Map<string, number>()
  let largestPurchase: DigestPayload['largest_purchase'] = null

  for (const row of currentExpenses) {
    const amount = toNumber(row.amount)
    expenseCurrent += amount

    const categoryName =
      (typeof row.category_name === 'string' ? row.category_name.trim() : '') ||
      'Без категории'
    byCategory.set(categoryName, (byCategory.get(categoryName) ?? 0) + amount)

    if (!largestPurchase || amount > largestPurchase.amount) {
      largestPurchase = {
        amount,
        merchant_name:
          typeof row.merchant_name === 'string' && row.merchant_name.trim()
            ? row.merchant_name.trim()
            : null,
        category_name:
          typeof row.category_name === 'string' && row.category_name.trim()
            ? row.category_name.trim()
            : null,
        comment: typeof row.comment === 'string' ? row.comment : '',
        occurred_at: String(row.occurred_at ?? ''),
      }
    }
  }

  let topCategory: DigestPayload['top_category'] = null
  for (const [name, amount] of byCategory) {
    if (!topCategory || amount > topCategory.amount) {
      topCategory = { name, amount }
    }
  }

  const expenseDeltaPercent =
    expensePrevious > 0
      ? Math.round(((expenseCurrent - expensePrevious) / expensePrevious) * 1000) / 10
      : null

  return {
    period_start: periodStart,
    period_end: periodEnd,
    expense_current: Math.round(expenseCurrent * 100) / 100,
    expense_previous: Math.round(expensePrevious * 100) / 100,
    expense_delta_percent: expenseDeltaPercent,
    top_category: topCategory,
    largest_purchase: largestPurchase,
    uncategorized_count: uncategorizedCount,
    generated_at: now.toISOString(),
  }
}

function buildDeltaLabel(delta: number | null): string {
  if (delta === null) {
    return ''
  }
  const normalized = Math.abs(delta) % 1 === 0 ? Math.abs(delta).toFixed(0) : Math.abs(delta).toFixed(1)
  if (delta > 0) {
    return ` (+${normalized}%)`
  }
  if (delta < 0) {
    return ` (−${normalized}%)`
  }
  return ' (без изменений)'
}

async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  inlineKeyboard: Array<Array<{ text: string; url: string }>>,
): Promise<boolean> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: inlineKeyboard },
      }),
    })
    if (!response.ok) {
      console.error('weekly-digest telegram error', response.status, await response.text())
      return false
    }
    return true
  } catch (error) {
    console.error('weekly-digest telegram request failed', error)
    return false
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается' }, 405)
  }
  if (!isAuthorized(req)) {
    return json({ error: 'Требуется авторизация' }, 401)
  }

  try {
    const admin = getAdminClient()
    let body: Record<string, unknown> = {}
    const rawBody = await req.text()
    if (rawBody.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(rawBody)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>
        }
      } catch {
        return json({ error: 'Некорректный JSON' }, 400)
      }
    }

    const requestedUserId =
      typeof body.user_id === 'string' && body.user_id.trim() ? body.user_id.trim() : null

    const { data: profileRows, error: profilesError } = await fetchAllPages<ProfileRow>(
      (from, to) => {
        let query = admin
          .from('profiles')
          .select('id, telegram_chat_id, first_name, username')
          .order('id', { ascending: true })
        if (requestedUserId) {
          query = query.eq('id', requestedUserId)
        }
        return query.range(from, to)
      },
    )
    if (profilesError) {
      throw new HttpError(500, `Не удалось загрузить профили: ${profilesError.message}`)
    }

    const profiles = profileRows
    const now = new Date()
    const todayKey = getBishkekDateParts(now).dateKey
    const periodStart = addDaysToDateKey(todayKey, -6)
    const periodEnd = todayKey
    const queryStartIso = dateKeyStartIso(addDaysToDateKey(periodStart, -7))
    const queryEndExclusiveIso = dateKeyEndExclusiveIso(periodEnd)

    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')?.trim() ?? ''
    const appUrl = (
      Deno.env.get('APP_URL')?.trim() ??
      Deno.env.get('PUBLIC_APP_URL')?.trim() ??
      ''
    ).replace(/\/+$/, '')
    const webPushConfigured = Boolean(
      Deno.env.get('VAPID_PUBLIC_KEY')?.trim() &&
        Deno.env.get('VAPID_PRIVATE_KEY')?.trim(),
    )

    const results: Array<{
      user_id: string
      digest_id?: string
      delivered?: string
      error?: string
    }> = []

    for (const profile of profiles) {
      const userId = typeof profile.id === 'string' ? profile.id : String(profile.id ?? '')
      if (!userId) {
        continue
      }

      try {
        const { data: transactionRows, error: transactionsError } =
          await fetchAllPages<TransactionRow>((from, to) =>
            admin
              .from('transactions')
              .select(
                'id, type, amount, category_id, category_name, comment, merchant_name, occurred_at, is_reviewed, status, exclude_from_bank_balance, savings_goal_id',
              )
              .eq('user_id', userId)
              .gte('occurred_at', queryStartIso)
              .lt('occurred_at', queryEndExclusiveIso)
              .order('id', { ascending: true })
              .range(from, to),
          )

        if (transactionsError) {
          throw new Error(`Не удалось загрузить операции: ${transactionsError.message}`)
        }

        const payload = buildPayload(
          transactionRows,
          periodStart,
          periodEnd,
          now,
        )

        const { data: digestRow, error: digestError } = await admin
          .from('weekly_digests')
          .upsert(
            {
              user_id: userId,
              period_start: periodStart,
              period_end: periodEnd,
              payload,
            },
            { onConflict: 'user_id,period_start' },
          )
          .select('id')
          .single()

        if (digestError || !digestRow) {
          throw new Error(
            `Не удалось сохранить дайджест: ${digestError?.message ?? 'нет данных'}`,
          )
        }
        const digestId = String((digestRow as { id?: unknown }).id ?? '')
        if (!digestId) {
          throw new Error('Не удалось получить id дайджеста')
        }

        const { count: subscriptionCount, error: subscriptionError } = await admin
          .from('push_subscriptions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)

        if (subscriptionError) {
          console.error(
            'weekly-digest: не удалось проверить push-подписки',
            subscriptionError.message,
          )
        }

        let delivered = 'none'

        if (!subscriptionError && (subscriptionCount ?? 0) > 0 && webPushConfigured) {
          const parts = [
            `Расходы: ${formatKgs(payload.expense_current)}${buildDeltaLabel(payload.expense_delta_percent)}`,
          ]
          if (payload.top_category) {
            parts.push(
              `Топ: ${payload.top_category.name} — ${formatKgs(payload.top_category.amount)}`,
            )
          }
          parts.push(
            payload.uncategorized_count > 0
              ? `Не разобрано: ${payload.uncategorized_count}. Разберите за 30 сек.`
              : 'Все операции разобраны.',
          )
          const pushResult = await sendPushNotification(admin, userId, {
            title: `Воскресный дайджест · ${formatShortRange(periodStart, periodEnd)}`,
            body: parts.join('. '),
            url: `/digest/${digestId}`,
            kind: 'weekly_digest',
          })
          if (pushResult.deliveredCount > 0) {
            delivered = 'web_push'
          }
        }

        if (delivered === 'none') {
          const telegramChatId = Number(profile.telegram_chat_id)
          if (
            botToken &&
            Number.isSafeInteger(telegramChatId) &&
            telegramChatId !== 0
          ) {
            if (!appUrl) {
              console.error('weekly-digest: не настроен APP_URL для Telegram-кнопок')
            } else {
              const lines = [
                `📊 Дайджест за неделю (${formatShortRange(periodStart, periodEnd)})`,
                `Расходы: ${formatKgs(payload.expense_current)}${buildDeltaLabel(payload.expense_delta_percent)}`,
                payload.top_category
                  ? `Топ: ${payload.top_category.name} — ${formatKgs(payload.top_category.amount)}`
                  : 'Топ-категория: —',
                `Не разобрано: ${payload.uncategorized_count} операций`,
              ]
              const sent = await sendTelegramMessage(
                botToken,
                telegramChatId,
                lines.join('\n'),
                [
                  [{ text: 'Открыть дайджест', url: `${appUrl}/digest/${digestId}` }],
                  [{ text: 'Разобрать за 30 сек', url: `${appUrl}/?review_next=1` }],
                ],
              )
              if (sent) {
                delivered = 'telegram'
              }
            }
          }
        }

        results.push({ user_id: userId, digest_id: digestId, delivered })
      } catch (error) {
        console.error('weekly-digest user error', userId, error)
        results.push({
          user_id: userId,
          error: error instanceof Error ? error.message : 'Неизвестная ошибка',
        })
      }
    }

    return json({
      ok: true,
      period_start: periodStart,
      period_end: periodEnd,
      processed: results.length,
      results,
    })
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status)
    }
    console.error('weekly-digest error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
