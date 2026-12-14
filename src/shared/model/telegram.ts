export interface TelegramLoginUser {
  id: number
  first_name?: string
  last_name?: string
  username?: string
  photo_url?: string
  auth_date: number
  hash: string
}

export interface TelegramWebApp {
  initData?: string
  ready?: () => void
  expand?: () => void
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp
    }
    onTelegramAuth?: (user: TelegramLoginUser) => void
  }
}

export function getTelegramInitData(): string {
  return window.Telegram?.WebApp?.initData?.trim() ?? ''
}
