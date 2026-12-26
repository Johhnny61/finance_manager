/**
 * Карта файла:
 * - isSupabaseConfigured — включён ли реальный бэкенд Supabase
 * - isTestModeEnabled — тестовый режим с автовходом под тестовым пользователем
 * - getTestUserCredentials — учётные данные тестового пользователя
 */

/** Тестовый пользователь проекта (создаётся скриптом сидирования). */
const DEFAULT_TEST_USER_EMAIL = 'tg_999000001@telegram.local'

export interface TestUserCredentials {
  email: string
  password: string
}

function isTruthyFlag(value: string | undefined): boolean {
  if (typeof value !== 'string') {
    return false
  }
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
}

export function isSupabaseConfigured(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL
  return typeof url === 'string' && url.trim().length > 0
}

/**
 * Тестовый режим: приложение само входит под тестовым пользователем,
 * без Telegram и ссылок входа. Включается через VITE_TEST_MODE=true.
 */
export function isTestModeEnabled(): boolean {
  return isTruthyFlag(import.meta.env.VITE_TEST_MODE)
}

export function getTestUserCredentials(): TestUserCredentials | null {
  if (!isTestModeEnabled()) {
    return null
  }

  const email = import.meta.env.VITE_TEST_EMAIL?.trim() || DEFAULT_TEST_USER_EMAIL
  const password = import.meta.env.VITE_TEST_PASSWORD?.trim() ?? ''

  if (email.length === 0 || password.length === 0) {
    return null
  }

  return { email, password }
}
