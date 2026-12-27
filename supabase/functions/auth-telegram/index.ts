// deno-lint-ignore-file no-import-prefix

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const encoder = new TextEncoder()
const MAX_AUTH_AGE_SECONDS = (() => {
  const value = Number(Deno.env.get('TELEGRAM_AUTH_MAX_AGE_SECONDS') ?? '86400')
  return Number.isFinite(value) && value > 0 ? value : 86400
})()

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
  avatarUrl: string | null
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
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function hmacSha256(key: Uint8Array, message: Uint8Array): Promise<Uint8Array> {
  const keyBytes = new Uint8Array(key)
  const messageBytes = new Uint8Array(message)
  const cryptoKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageBytes)
  return new Uint8Array(signature)
}

function bytesToHex(bytes: Uint8Array): string {
  let result = ''
  for (const byte of bytes) {
    result += byte.toString(16).padStart(2, '0')
  }
  return result
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }

  let diff = 0
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  }
  return diff === 0
}

function buildDataCheckString(data: Record<string, string>): string {
  return Object.keys(data)
    .filter((key) => key !== 'hash')
    .sort((a, b) => a.localeCompare(b))
    .map((key) => `${key}=${data[key]}`)
    .join('\n')
}

function assertAuthDateFresh(raw: string | undefined): void {
  if (!raw) {
    throw new HttpError(401, 'В данных авторизации отсутствует auth_date')
  }

  const authDate = Number(raw)
  if (!Number.isFinite(authDate)) {
    throw new HttpError(401, 'Некорректный auth_date')
  }

  const now = Math.floor(Date.now() / 1000)
  if (authDate > now + 300) {
    throw new HttpError(401, 'auth_date из будущего')
  }
  if (now - authDate > MAX_AUTH_AGE_SECONDS) {
    throw new HttpError(401, 'Данные авторизации устарели')
  }
}

function normalizeTelegramUser(value: unknown): TelegramUser {
  if (!isRecord(value)) {
    throw new HttpError(400, 'Некорректные данные пользователя Telegram')
  }

  const id = typeof value.id === 'number' ? value.id : Number(value.id)
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new HttpError(400, 'Некорректный Telegram ID')
  }

  const readString = (key: string): string | null => {
    const raw = value[key]
    if (typeof raw !== 'string') {
      return null
    }
    const trimmed = raw.trim()
    return trimmed.length > 0 ? trimmed : null
  }

  return {
    id,
    firstName: readString('first_name'),
    lastName: readString('last_name'),
    username: readString('username'),
    avatarUrl: readString('photo_url'),
  }
}

function parseInitData(initData: string): Record<string, string> {
  if (typeof initData !== 'string' || initData.trim().length === 0) {
    throw new HttpError(400, 'initData должен быть непустой строкой')
  }

  const data: Record<string, string> = Object.create(null)
  for (const [key, value] of new URLSearchParams(initData)) {
    data[key] = value
  }
  return data
}

async function verifyInitData(initData: string, botToken: string): Promise<TelegramUser> {
  const data = parseInitData(initData)
  const hash = data.hash?.toLowerCase()
  if (!hash) {
    throw new HttpError(401, 'В initData отсутствует hash')
  }

  // Mini App: secret_key = HMAC_SHA256(bot_token, key="WebAppData")
  const secretKey = await hmacSha256(encoder.encode('WebAppData'), encoder.encode(botToken))
  const expectedHash = bytesToHex(await hmacSha256(secretKey, encoder.encode(buildDataCheckString(data))))
  if (!timingSafeEqual(expectedHash, hash)) {
    throw new HttpError(401, 'Подпись initData неверна')
  }

  assertAuthDateFresh(data.auth_date)

  if (!data.user) {
    throw new HttpError(400, 'В initData отсутствует user')
  }

  let user: unknown
  try {
    user = JSON.parse(data.user)
  } catch {
    throw new HttpError(400, 'Некорректный JSON пользователя в initData')
  }

  return normalizeTelegramUser(user)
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

  // Create first: generateLink({ type: 'magiclink' }) creates an unmarked user
  // on its own when the email does not exist yet.
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: { telegram_id: String(telegramUser.id), telegram_auth: true },
    user_metadata: {
      telegram_id: String(telegramUser.id),
      username: telegramUser.username,
      first_name: telegramUser.firstName,
      last_name: telegramUser.lastName,
      avatar_url: telegramUser.avatarUrl,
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

function generateToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function getBotUsername(): string {
  const username = getRequiredEnv('TELEGRAM_BOT_USERNAME')
  return username.startsWith('@') ? username.slice(1) : username
}

async function initLoginLink(): Promise<Response> {
  const botUsername = getBotUsername()
  const token = generateToken()
  const { error } = await getAdminClient()
    .from('telegram_login_sessions')
    .insert({ token, status: 'pending' })

  if (error) {
    throw new HttpError(500, `Не удалось создать ссылку для входа: ${error.message}`)
  }

  return json({
    token,
    botUrl: `https://t.me/${botUsername}?start=auth_${token}`,
  })
}

function isMissingRpcError(error: { code?: string | null; message?: string | null }): boolean {
  const code = error.code ?? ''
  const message = (error.message ?? '').toLowerCase()
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'))
  )
}

async function pollLoginLink(rawToken: unknown): Promise<Response> {
  if (typeof rawToken !== 'string' || rawToken.trim().length === 0) {
    throw new HttpError(400, 'Передайте token')
  }

  const token = rawToken.trim()
  if (token.length > 256) {
    throw new HttpError(400, 'Некорректный token')
  }

  const admin = getAdminClient()

  // Предпочтительно: атомарное чтение + status='consumed' + зачистка токенов в одной транзакции.
  const { data: consumedPayload, error: rpcError } = await admin.rpc(
    'consume_telegram_login_session',
    { p_token: token },
  )

  if (!rpcError) {
    if (isRecord(consumedPayload)) {
      if (
        typeof consumedPayload.access_token === 'string' &&
        typeof consumedPayload.refresh_token === 'string'
      ) {
        return json({
          status: 'authorized',
          access_token: consumedPayload.access_token,
          refresh_token: consumedPayload.refresh_token,
        })
      }
      return json({ status: 'consumed' })
    }
  } else if (!isMissingRpcError(rpcError)) {
    throw new HttpError(500, `Не удалось проверить ссылку: ${rpcError.message}`)
  } else {
    // Временный fallback, если миграция consume_telegram_login_session ещё не применена.
    const now = new Date().toISOString()
    const { data: claimed, error: claimError } = await admin
      .from('telegram_login_sessions')
      .update({ status: 'consumed' })
      .eq('token', token)
      .eq('status', 'authorized')
      .gt('expires_at', now)
      .select('access_token, refresh_token')
      .maybeSingle()

    if (claimError) {
      throw new HttpError(500, `Не удалось проверить ссылку: ${claimError.message}`)
    }

    if (claimed) {
      const { error: clearError } = await admin
        .from('telegram_login_sessions')
        .update({ access_token: null, refresh_token: null })
        .eq('token', token)

      if (clearError) {
        console.error('auth-telegram clear session tokens error', clearError)
      }

      if (typeof claimed.access_token === 'string' && typeof claimed.refresh_token === 'string') {
        return json({
          status: 'authorized',
          access_token: claimed.access_token,
          refresh_token: claimed.refresh_token,
        })
      }

      return json({ status: 'consumed' })
    }
  }

  const { data: session, error: sessionError } = await admin
    .from('telegram_login_sessions')
    .select('status, expires_at')
    .eq('token', token)
    .maybeSingle()

  if (sessionError) {
    throw new HttpError(500, `Не удалось проверить ссылку: ${sessionError.message}`)
  }

  if (!session) {
    return json({ status: 'expired' })
  }

  if (new Date(String(session.expires_at)).getTime() <= Date.now()) {
    return json({ status: 'expired' })
  }

  return json({ status: session.status })
}

async function upsertProfile(
  admin: SupabaseClient,
  authUserId: string,
  telegramUser: TelegramUser,
): Promise<Record<string, unknown>> {
  const { data: profile, error } = await admin
    .from('profiles')
    .upsert(
      {
        id: authUserId,
        telegram_id: telegramUser.id,
        username: telegramUser.username,
        first_name: telegramUser.firstName,
        avatar_url: telegramUser.avatarUrl,
      },
      { onConflict: 'id' },
    )
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      throw new HttpError(409, 'Этот Telegram-аккаунт уже привязан к другому пользователю')
    }
    throw new HttpError(500, `Не удалось сохранить профиль: ${error.message}`)
  }

  let row = profile as Record<string, unknown>
  if (!row.ingest_token) {
    const { data: updated, error: updateError } = await admin
      .from('profiles')
      .update({ ingest_token: generateToken() })
      .eq('id', authUserId)
      .select('*')
      .single()

    if (updateError) {
      throw new HttpError(500, `Не удалось создать ingest_token: ${updateError.message}`)
    }
    row = updated as Record<string, unknown>
  }

  return row
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается' }, 405)
  }

  try {
    let parsedBody: unknown
    try {
      parsedBody = await req.json()
    } catch {
      throw new HttpError(400, 'Некорректный JSON')
    }

    if (!isRecord(parsedBody)) {
      throw new HttpError(400, 'Тело запроса должно быть JSON-объектом')
    }

    if (parsedBody.action === 'init_link') {
      return await initLoginLink()
    }

    if (parsedBody.action === 'poll_link') {
      return await pollLoginLink(parsedBody.token)
    }

    if (parsedBody.action !== undefined) {
      throw new HttpError(400, 'Неизвестное действие')
    }

    if (typeof parsedBody.initData !== 'string' || parsedBody.initData.trim().length === 0) {
      throw new HttpError(400, 'Передайте initData или action')
    }

    const botToken = getRequiredEnv('TELEGRAM_BOT_TOKEN')
    const telegramUser = await verifyInitData(parsedBody.initData, botToken)

    const admin = getAdminClient()
    const { id: authUserId, email, hashedToken } = await resolveAuthUser(admin, telegramUser)
    const profile = await upsertProfile(admin, authUserId, telegramUser)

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

    const session = otpData.session
    return json({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      expires_at: session.expires_at,
      token_type: session.token_type,
      session: {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_in: session.expires_in,
        expires_at: session.expires_at,
        token_type: session.token_type,
      },
      user: { id: authUserId, email },
      profile,
    })
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status)
    }

    console.error('auth-telegram error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
