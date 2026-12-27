// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

interface TelegramUser {
  id: number
  firstName: string | null
  lastName: string | null
  username: string | null
}

interface ParsedStart {
  token: string
  chatId: number
  user: TelegramUser
}

let adminClient: SupabaseClient | null = null
let authClient: SupabaseClient | null = null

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

function getAuthClient(): SupabaseClient {
  if (authClient) {
    return authClient
  }

  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim()
  if (!anonKey) {
    throw new HttpError(500, 'Не настроен SUPABASE_ANON_KEY')
  }

  authClient = createClient(getRequiredEnv('SUPABASE_URL'), anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })

  return authClient
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseStart(update: unknown): ParsedStart | null {
  if (!isRecord(update) || !isRecord(update.message)) {
    return null
  }

  const message = update.message
  const text = typeof message.text === 'string' ? message.text.trim() : ''
  const [command, payload] = text.split(/\s+/, 2)
  if (!command || (command !== '/start' && !command.startsWith('/start@'))) {
    return null
  }
  if (!payload?.startsWith('auth_')) {
    return null
  }

  const token = payload.slice('auth_'.length)
  if (!/^[a-f0-9]{32,128}$/i.test(token)) {
    return null
  }

  if (!isRecord(message.from) || !isRecord(message.chat)) {
    return null
  }

  const id = Number(message.from.id)
  const chatId = Number(message.chat.id)
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(chatId)) {
    return null
  }

  const readString = (value: unknown): string | null => {
    if (typeof value !== 'string') {
      return null
    }
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }

  return {
    token,
    chatId,
    user: {
      id,
      firstName: readString(message.from.first_name),
      lastName: readString(message.from.last_name),
      username: readString(message.from.username),
    },
  }
}

function isAlreadyRegistered(error: { code?: string; status?: number; message?: string } | null): boolean {
  if (!error) {
    return false
  }
  return (
    error.code === 'email_exists' ||
    error.code === 'user_already_exists' ||
    (error.status === 422 && (error.message ?? '').toLowerCase().includes('already'))
  )
}

async function resolveAuthUser(
  admin: SupabaseClient,
  telegramUser: TelegramUser,
): Promise<{ id: string; email: string; hashedToken: string }> {
  const email = `tg_${telegramUser.id}@telegram.local`

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: { telegram_id: String(telegramUser.id), telegram_auth: true },
    user_metadata: {
      telegram_id: String(telegramUser.id),
      username: telegramUser.username,
      first_name: telegramUser.firstName,
      last_name: telegramUser.lastName,
    },
  })

  if (createError && !isAlreadyRegistered(createError)) {
    throw new HttpError(500, `Не удалось создать пользователя: ${createError.message}`)
  }

  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error || !link.data?.user) {
    throw new HttpError(500, `Не удалось создать сессию: ${link.error?.message ?? 'пользователь не найден'}`)
  }

  const authUser = link.data.user
  if (created?.user && authUser.id !== created.user.id) {
    throw new HttpError(500, 'Не удалось сопоставить пользователя Telegram')
  }

  const metadata = (authUser.app_metadata ?? {}) as Record<string, unknown>
  if (String(metadata.telegram_id ?? '') !== String(telegramUser.id)) {
    throw new HttpError(409, 'Аккаунт с таким Telegram ID уже существует')
  }

  return { id: authUser.id, email, hashedToken: link.data.properties.hashed_token }
}

function generateIngestToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function upsertProfile(
  admin: SupabaseClient,
  authUserId: string,
  telegramUser: TelegramUser,
  chatId: number,
): Promise<void> {
  const { data: existing, error: profileError } = await admin
    .from('profiles')
    .select('avatar_url, ingest_token')
    .eq('id', authUserId)
    .maybeSingle()

  if (profileError) {
    throw new HttpError(500, `Не удалось прочитать профиль: ${profileError.message}`)
  }

  const existingIngestToken =
    typeof existing?.ingest_token === 'string' && existing.ingest_token.trim().length > 0
      ? existing.ingest_token
      : null

  const { error } = await admin.from('profiles').upsert(
    {
      id: authUserId,
      telegram_id: telegramUser.id,
      telegram_chat_id: chatId,
      username: telegramUser.username,
      first_name: telegramUser.firstName,
      avatar_url: existing?.avatar_url ?? null,
      ...(existingIngestToken ? {} : { ingest_token: generateIngestToken() }),
    },
    { onConflict: 'id' },
  )

  if (error) {
    if (error.code === '23505') {
      throw new HttpError(409, 'Этот Telegram-аккаунт уже привязан к другому пользователю')
    }
    throw new HttpError(500, `Не удалось сохранить профиль: ${error.message}`)
  }
}

async function sendMessage(
  botToken: string,
  chatId: number,
  text: string,
  buttonUrl?: string,
): Promise<void> {
  const body: Record<string, unknown> = { chat_id: chatId, text }
  if (buttonUrl) {
    body.reply_markup = {
      inline_keyboard: [[{ text: 'Открыть приложение', url: buttonUrl }]],
    }
  }

  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    console.error('telegram-webhook sendMessage error', response.status, await response.text())
  }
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

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается' }, 405)
  }

  let webhookSecret: string
  try {
    webhookSecret = getRequiredEnv('TELEGRAM_WEBHOOK_SECRET')
  } catch (error) {
    console.error('telegram-webhook missing secret', error)
    return json({ error: 'Вебхук не настроен' }, 500)
  }

  const providedSecret = req.headers.get('x-telegram-bot-api-secret-token')?.trim() ?? ''
  if (!safeEqual(providedSecret, webhookSecret)) {
    return json({ error: 'Неверный секрет вебхука' }, 401)
  }

  try {
    let update: unknown
    try {
      update = await req.json()
    } catch {
      throw new HttpError(400, 'Некорректный JSON')
    }

    const start = parseStart(update)
    if (!start) {
      return json({ ok: true })
    }

    const botToken = getRequiredEnv('TELEGRAM_BOT_TOKEN')
    let appUrl = getRequiredEnv('APP_URL')
    while (appUrl.endsWith('/')) {
      appUrl = appUrl.slice(0, -1)
    }
    const admin = getAdminClient()
    const now = new Date().toISOString()

    const { data: loginSession, error: sessionError } = await admin
      .from('telegram_login_sessions')
      .select('token')
      .eq('token', start.token)
      .eq('status', 'pending')
      .gt('expires_at', now)
      .maybeSingle()

    if (sessionError) {
      throw new HttpError(500, `Не удалось проверить ссылку: ${sessionError.message}`)
    }

    if (!loginSession) {
      await sendMessage(
        botToken,
        start.chatId,
        'Ссылка для входа недействительна или истекла. Вернитесь в приложение и попробуйте снова.',
      )
      return json({ ok: true })
    }

    const { id: authUserId, hashedToken } = await resolveAuthUser(admin, start.user)
    await upsertProfile(admin, authUserId, start.user, start.chatId)

    const { data: otpData, error: otpError } = await getAuthClient().auth.verifyOtp({
      type: 'magiclink',
      token_hash: hashedToken,
    })

    if (otpError || !otpData.session) {
      throw new HttpError(500, `Не удалось создать сессию: ${otpError?.message ?? 'сессия не создана'}`)
    }

    if (otpData.user && otpData.user.id !== authUserId) {
      throw new HttpError(500, 'Сессия создана для другого пользователя')
    }

    const { data: updated, error: updateError } = await admin
      .from('telegram_login_sessions')
      .update({
        status: 'authorized',
        telegram_id: start.user.id,
        access_token: otpData.session.access_token,
        refresh_token: otpData.session.refresh_token,
      })
      .eq('token', start.token)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .select('token')
      .maybeSingle()

    if (updateError) {
      throw new HttpError(500, `Не удалось сохранить сессию: ${updateError.message}`)
    }

    if (!updated) {
      await sendMessage(
        botToken,
        start.chatId,
        'Ссылка для входа недействительна или истекла. Вернитесь в приложение и попробуйте снова.',
      )
      return json({ ok: true })
    }

    const loginUrl = `${appUrl}/login?token=${encodeURIComponent(start.token)}`

    await sendMessage(
      botToken,
      start.chatId,
      'Вы успешно авторизованы. Возвращайтесь в приложение или нажмите на кнопку ниже.',
      loginUrl,
    )

    return json({ ok: true })
  } catch (error) {
    if (error instanceof HttpError) {
      console.error('telegram-webhook error', error.status, error.message)
      return json({ error: error.message }, error.status)
    }

    console.error('telegram-webhook error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
