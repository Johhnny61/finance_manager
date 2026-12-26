import type { Session } from '@supabase/supabase-js'
import { getTestUserCredentials, isTestModeEnabled } from './env'
import { getSupabaseClient } from './supabaseClient'

interface AuthFunctionResponse {
  access_token?: string
  refresh_token?: string
  token?: string
  botUrl?: string
  status?: string
  error?: string
}

export interface TelegramLink {
  token: string
  botUrl: string
}

export type TelegramLinkStatus = 'pending' | 'authorized' | 'consumed' | 'expired'

async function readFunctionError(error: unknown): Promise<string> {
  const context = (error as { context?: unknown }).context

  if (context instanceof Response) {
    try {
      const payload = (await context.clone().json()) as { error?: unknown }
      if (typeof payload.error === 'string' && payload.error.trim().length > 0) {
        return payload.error
      }
    } catch {
      return error instanceof Error ? error.message : 'Не удалось войти через Telegram'
    }
  }

  return error instanceof Error && error.message
    ? error.message
    : 'Не удалось войти через Telegram'
}

async function invokeAuthFunction(body: Record<string, unknown>): Promise<AuthFunctionResponse> {
  const { data, error } = await getSupabaseClient().functions.invoke<AuthFunctionResponse>('auth-telegram', {
    body,
  })

  if (error) {
    throw new Error(await readFunctionError(error))
  }

  if (!data) {
    throw new Error('Пустой ответ сервера')
  }

  return data
}

async function setSession(accessToken: string | undefined, refreshToken: string | undefined): Promise<void> {
  if (!accessToken || !refreshToken) {
    throw new Error('Не удалось получить сессию')
  }

  const { error } = await getSupabaseClient().auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  })

  if (error) {
    throw error
  }
}

export async function loginWithTelegramInitData(initData: string): Promise<void> {
  const data = await invokeAuthFunction({ initData })
  await setSession(data.access_token, data.refresh_token)
}

export async function initTelegramLink(): Promise<TelegramLink> {
  const data = await invokeAuthFunction({ action: 'init_link' })

  if (typeof data.token !== 'string' || typeof data.botUrl !== 'string') {
    throw new Error('Не удалось создать ссылку для входа')
  }

  return { token: data.token, botUrl: data.botUrl }
}

export async function pollTelegramLink(token: string): Promise<TelegramLinkStatus> {
  const data = await invokeAuthFunction({ action: 'poll_link', token })

  if (data.status === 'authorized') {
    await setSession(data.access_token, data.refresh_token)
    return 'authorized'
  }

  if (data.status === 'pending' || data.status === 'consumed' || data.status === 'expired') {
    return data.status
  }

  throw new Error('Неизвестный статус входа')
}

let testSignInRequest: Promise<Session | null> | null = null

/**
 * Автовход под тестовым пользователем (VITE_TEST_MODE=true).
 * Запрос общий на всё приложение, чтобы параллельные вызовы useAuthSession
 * не дёргали signInWithPassword несколько раз.
 */
export async function signInTestUser(): Promise<Session | null> {
  if (!isTestModeEnabled()) {
    return null
  }

  const credentials = getTestUserCredentials()
  if (!credentials) {
    throw new Error('Тестовый режим включён, но в .env не задан VITE_TEST_PASSWORD')
  }

  if (!testSignInRequest) {
    testSignInRequest = (async () => {
      const supabase = getSupabaseClient()
      const { data } = await supabase.auth.getSession()
      const currentEmail = data.session?.user.email?.trim().toLowerCase() ?? ''

      if (data.session && currentEmail === credentials.email.toLowerCase()) {
        return data.session
      }

      const { data: signIn, error } = await supabase.auth.signInWithPassword(credentials)
      if (error) {
        throw new Error(`Не удалось войти под тестовым пользователем: ${error.message}`)
      }

      return signIn.session
    })().finally(() => {
      testSignInRequest = null
    })
  }

  return testSignInRequest
}
