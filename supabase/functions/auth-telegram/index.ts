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

async function sha256(message: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(message))
  return new Uint8Array(digest)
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
    .sort()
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

function parseAuthData(authData: unknown): Record<string, string> {
  if (typeof authData === 'string') {
    const trimmed = authData.trim()
    if (!trimmed) {
      throw new HttpError(400, 'authData не может быть пустым')
    }

    if (trimmed.startsWith('{')) {
      let parsed: unknown
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        throw new HttpError(400, 'Некорректный JSON в authData')
      }
      return toRecord(parsed)
    }

    const data: Record<string, string> = Object.create(null)
    const query = trimmed.startsWith('?') ? trimmed.slice(1) : trimmed
    for (const [key, value] of new URLSearchParams(query)) {
      data[key] = value
    }
    return data
  }

  return toRecord(authData)
}

function toRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    throw new HttpError(400, 'authData должен быть объектом или query-строкой')
  }

  const data: Record<string, string> = Object.create(null)
  for (const [key, raw] of Object.entries(value)) {
    if (raw === undefined || raw === null || typeof raw === 'object') {
      continue
    }
    data[key] = String(raw)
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

async function verifyLoginWidget(authData: Record<string, string>, botToken: string): Promise<TelegramUser> {
  const hash = authData.hash?.toLowerCase()
  if (!hash) {
    throw new HttpError(401, 'В authData отсутствует hash')
  }

  // Login Widget: secret_key = SHA256(bot_token)
  const secretKey = await sha256(encoder.encode(botToken))
  const expectedHash = bytesToHex(await hmacSha256(secretKey, encoder.encode(buildDataCheckString(authData))))
  if (!timingSafeEqual(expectedHash, hash)) {
    throw new HttpError(401, 'Подпись authData неверна')
  }

  assertAuthDateFresh(authData.auth_date)
  return normalizeTelegramUser(authData)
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

function generateIngestToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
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
      .update({ ingest_token: generateIngestToken() })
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
    const botToken = getRequiredEnv('TELEGRAM_BOT_TOKEN')

    let parsedBody: unknown
    try {
      parsedBody = await req.json()
    } catch {
      throw new HttpError(400, 'Некорректный JSON')
    }

    if (!isRecord(parsedBody)) {
      throw new HttpError(400, 'Тело запроса должно быть JSON-объектом')
    }

    let telegramUser: TelegramUser
    if (typeof parsedBody.initData === 'string' && parsedBody.initData.trim().length > 0) {
      telegramUser = await verifyInitData(parsedBody.initData, botToken)
    } else if (parsedBody.authData !== undefined) {
      telegramUser = await verifyLoginWidget(parseAuthData(parsedBody.authData), botToken)
    } else {
      throw new HttpError(400, 'Передайте initData или authData')
    }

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
