import type { TelegramLoginUser } from '@/shared/model/telegram'
import { getSupabaseClient } from './supabaseClient'

export type TelegramAuthPayload = { initData: string } | { authData: TelegramLoginUser }

interface AuthFunctionResponse {
  access_token?: string
  refresh_token?: string
  error?: string
}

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

export async function loginWithTelegram(payload: TelegramAuthPayload): Promise<void> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.functions.invoke<AuthFunctionResponse>('auth-telegram', {
    body: payload,
  })

  if (error) {
    throw new Error(await readFunctionError(error))
  }

  if (!data?.access_token || !data.refresh_token) {
    throw new Error(data?.error ?? 'Не удалось получить сессию')
  }

  const { error: sessionError } = await supabase.auth.setSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
  })

  if (sessionError) {
    throw sessionError
  }
}
