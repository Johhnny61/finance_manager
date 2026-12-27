// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { sendPushNotification } from '../_shared/notifications.ts'
import { fetchAllPages } from '../_shared/pagination.ts'
import {
  computeNextReminderAt,
  getReminderPeriodStart,
  type ReminderFrequency,
} from '../_shared/savingsReminders.ts'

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

interface GoalRow {
  id?: string
  user_id?: string
  title?: string | null
  target_amount?: number | string | null
  current_amount?: number | string | null
  reminder_enabled?: boolean | null
  reminder_frequency?: ReminderFrequency | string | null
  reminder_weekday?: number | null
  reminder_day_of_month?: number | null
  reminder_time?: string | null
  reminder_amount?: number | string | null
  next_reminder_at?: string | null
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

function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

function formatKgs(value: number): string {
  return `${kgsFormatter.format(Number.isFinite(value) ? value : 0)} сом`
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
      console.error('savings-reminders telegram error', response.status, await response.text())
      return false
    }
    return true
  } catch (error) {
    console.error('savings-reminders telegram request failed', error)
    return false
  }
}

async function updateNextReminderAt(
  admin: SupabaseClient,
  goal: GoalRow,
  userId: string,
  goalId: string,
  now: Date,
): Promise<string | null> {
  const next = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: goal.reminder_frequency,
      reminder_weekday: goal.reminder_weekday,
      reminder_day_of_month: goal.reminder_day_of_month,
      reminder_time: goal.reminder_time,
    },
    now,
  )
  const nextIso = next ? next.toISOString() : null
  const { error } = await admin
    .from('savings_goals')
    .update({ next_reminder_at: nextIso })
    .eq('id', goalId)
    .eq('user_id', userId)
  if (error) {
    console.error('savings-reminders: не удалось сдвинуть next_reminder_at', error.message)
  }
  return nextIso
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
    const now = new Date()

    const { data: goalRows, error: goalsError } = await fetchAllPages<GoalRow>((from, to) =>
      admin
        .from('savings_goals')
        .select(
          'id, user_id, title, target_amount, current_amount, reminder_enabled, reminder_frequency, reminder_weekday, reminder_day_of_month, reminder_time, reminder_amount, next_reminder_at',
        )
        .eq('reminder_enabled', true)
        .not('next_reminder_at', 'is', null)
        .lte('next_reminder_at', now.toISOString())
        .order('id', { ascending: true })
        .range(from, to),
    )

    if (goalsError) {
      throw new HttpError(
        500,
        `Не удалось загрузить копилки с напоминаниями: ${goalsError.message}`,
      )
    }

    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')?.trim() ?? ''
    const appUrl = (
      Deno.env.get('APP_URL')?.trim() ??
      Deno.env.get('PUBLIC_APP_URL')?.trim() ??
      ''
    ).replace(/\/+$/, '')
    const webPushConfigured = Boolean(
      Deno.env.get('VAPID_PUBLIC_KEY')?.trim() && Deno.env.get('VAPID_PRIVATE_KEY')?.trim(),
    )

    const results: Array<{
      goal_id: string
      user_id: string
      delivered: string
      next_reminder_at?: string | null
      error?: string
    }> = []

    for (const goal of (goalRows ?? []) as GoalRow[]) {
      const goalId = typeof goal.id === 'string' ? goal.id : String(goal.id ?? '')
      const userId = typeof goal.user_id === 'string' ? goal.user_id : String(goal.user_id ?? '')
      if (!goalId || !userId) {
        continue
      }

      try {
        const targetAmount = toNumber(goal.target_amount)
        const currentAmount = toNumber(goal.current_amount)
        if (currentAmount >= targetAmount && targetAmount > 0) {
          const { error: disableError } = await admin
            .from('savings_goals')
            .update({ reminder_enabled: false, next_reminder_at: null })
            .eq('id', goalId)
            .eq('user_id', userId)
          if (disableError) {
            console.error(
              'savings-reminders: не удалось отключить напоминание завершённой цели',
              disableError.message,
            )
          }
          results.push({
            goal_id: goalId,
            user_id: userId,
            delivered: 'completed',
            next_reminder_at: null,
          })
          continue
        }

        // Антиспам: если в текущем периоде (день/неделя/месяц Asia/Bishkek)
        // уже есть пополнение, не беспокоим и сдвигаем следующее напоминание.
        const periodStart = getReminderPeriodStart(goal, now)
        const { data: deposits, error: depositsError } = await admin
          .from('savings_transactions')
          .select('id')
          .eq('user_id', userId)
          .eq('goal_id', goalId)
          .eq('type', 'deposit')
          .gte('created_at', periodStart.toISOString())
          .limit(1)

        if (depositsError) {
          throw new Error(
            `Не удалось проверить пополнения за период: ${depositsError.message}`,
          )
        }

        if ((deposits ?? []).length > 0) {
          const nextReminderAt = await updateNextReminderAt(admin, goal, userId, goalId, now)
          results.push({
            goal_id: goalId,
            user_id: userId,
            delivered: 'skipped_recent_deposit',
            next_reminder_at: nextReminderAt,
          })
          continue
        }

        const goalTitle = (goal.title ?? '').trim() || 'Копилка'
        const reminderAmount = toNumber(goal.reminder_amount)
        const progress = targetAmount > 0 ? Math.round((currentAmount / targetAmount) * 100) : 0
        const bodyParts = [
          `«${goalTitle}»: накоплено ${formatKgs(currentAmount)} из ${formatKgs(targetAmount)} (${progress}%).`,
        ]
        if (reminderAmount > 0) {
          bodyParts.push(`Пополните на ${formatKgs(reminderAmount)}.`)
        } else {
          bodyParts.push('Самое время пополнить копилку.')
        }
        const pushBody = bodyParts.join(' ')
        const goalUrl = `/savings/${encodeURIComponent(goalId)}?topup=1`

        let delivered = 'none'

        const { count: subscriptionCount, error: subscriptionError } = await admin
          .from('push_subscriptions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)

        if (subscriptionError) {
          console.error(
            'savings-reminders: не удалось проверить push-подписки',
            subscriptionError.message,
          )
        }

        if (!subscriptionError && (subscriptionCount ?? 0) > 0 && webPushConfigured) {
          const pushResult = await sendPushNotification(admin, userId, {
            title: `Напоминание о копилке · ${goalTitle}`,
            body: pushBody,
            url: goalUrl,
            kind: 'savings_reminder',
          })
          if (pushResult.deliveredCount > 0) {
            delivered = 'web_push'
          }
        }

        if (delivered === 'none') {
          const { data: profile, error: profileError } = await admin
            .from('profiles')
            .select('telegram_chat_id')
            .eq('id', userId)
            .maybeSingle()

          if (profileError) {
            console.error(
              'savings-reminders: не удалось загрузить профиль',
              profileError.message,
            )
          }

          const telegramChatId = Number(
            (profile as { telegram_chat_id?: number | string | null } | null)?.telegram_chat_id,
          )
          if (botToken && Number.isSafeInteger(telegramChatId) && telegramChatId !== 0) {
            if (!appUrl) {
              console.error('savings-reminders: не настроен APP_URL для Telegram-кнопки')
            } else {
              const sent = await sendTelegramMessage(
                botToken,
                telegramChatId,
                `🐷 ${pushBody}`,
                [
                  [
                    {
                      text: 'Пополнить копилку',
                      url: `${appUrl}${goalUrl}`,
                    },
                  ],
                ],
              )
              if (sent) {
                delivered = 'telegram'
              }
            }
          }
        }

        if (delivered === 'web_push' || delivered === 'telegram') {
          const nextReminderAt = await updateNextReminderAt(admin, goal, userId, goalId, now)
          results.push({
            goal_id: goalId,
            user_id: userId,
            delivered,
            next_reminder_at: nextReminderAt,
          })
        } else {
          results.push({ goal_id: goalId, user_id: userId, delivered })
        }
      } catch (error) {
        console.error('savings-reminders goal error', goalId, error)
        results.push({
          goal_id: goalId,
          user_id: userId,
          delivered: 'error',
          error: error instanceof Error ? error.message : 'Неизвестная ошибка',
        })
      }
    }

    return json({
      ok: true,
      checked_at: now.toISOString(),
      processed: results.length,
      results,
    })
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status)
    }
    console.error('savings-reminders error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
