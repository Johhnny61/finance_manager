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
  }
}

export function getTelegramInitData(): string {
  return window.Telegram?.WebApp?.initData?.trim() ?? ''
}
