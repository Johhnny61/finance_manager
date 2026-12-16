import { useCallback, useEffect, useState } from 'react'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { getSupabaseClient } from '@/shared/api/supabaseClient'

const VITE_ENV = import.meta.env as ImportMetaEnv & {
  readonly VITE_VAPID_PUBLIC_KEY?: string
}
const VAPID_PUBLIC_KEY = VITE_ENV.VITE_VAPID_PUBLIC_KEY?.trim() ?? ''

export interface UsePushSubscriptionResult {
  supported: boolean
  configured: boolean
  enabled: boolean
  loading: boolean
  busy: boolean
  error: string | null
  hint: string
  canToggle: boolean
  toggle: (next: boolean) => Promise<void>
}

export type PushPermissionResult = 'enabled' | 'denied' | 'unsupported' | 'error'

function detectPushSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/** PWA запущено с домашнего экрана iPhone / в standalone-режиме. */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  const standalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  return window.matchMedia('(display-mode: standalone)').matches || standalone
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(rawData.length))
  for (let index = 0; index < rawData.length; index += 1) {
    bytes[index] = rawData.charCodeAt(index)
  }
  return bytes
}

function bufferToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) {
    return null
  }
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0)
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function getReadyRegistration(timeoutMs: number): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) {
    return null
  }

  try {
    const readyRegistration = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), timeoutMs)
      }),
    ])
    if (readyRegistration) {
      return readyRegistration
    }
    const existing = await navigator.serviceWorker.getRegistration()
    return existing ?? null
  } catch {
    return null
  }
}

function describePushError(error: unknown): string {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return 'Разрешение на уведомления отклонено'
    }
  }
  if (error instanceof Error) {
    if (/[а-яё]/i.test(error.message)) {
      return error.message
    }
  }
  return 'Не удалось включить Web Push. Попробуйте ещё раз'
}

/** Регистрирует текущее устройство в push-подписках. */
async function upsertCurrentPushSubscription(): Promise<void> {
  const userId = await getFinanceAdapter().getCurrentUserId()
  if (!userId) {
    throw new Error('Требуется авторизация')
  }

  const registration = await getReadyRegistration(8000)
  if (!registration) {
    throw new Error('Service Worker ещё не готов. Обновите страницу и попробуйте снова')
  }

  let subscription = await registration.pushManager.getSubscription()
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })
  }

  const json = subscription.toJSON()
  const endpoint = json.endpoint ?? subscription.endpoint
  const p256dh = json.keys?.p256dh ?? bufferToBase64Url(subscription.getKey('p256dh'))
  const auth = json.keys?.auth ?? bufferToBase64Url(subscription.getKey('auth'))

  if (!endpoint || !p256dh || !auth) {
    throw new Error('Не удалось получить ключи push-подписки')
  }

  const { error: upsertError } = await getSupabaseClient()
    .from('push_subscriptions')
    .upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent,
      },
      { onConflict: 'user_id,endpoint' },
    )

  if (upsertError) {
    throw upsertError
  }
}

/**
 * Запрашивает разрешение и подписывает устройство на Web Push.
 * Вызывать прямо из обработчика клика: Notification.requestPermission()
 * должен выполниться до первого await, пока действует user gesture.
 */
export async function requestPushPermissionInGesture(): Promise<PushPermissionResult> {
  if (!detectPushSupport() || !isSupabaseConfigured() || !VAPID_PUBLIC_KEY) {
    return 'unsupported'
  }
  if (typeof Notification === 'undefined') {
    return 'unsupported'
  }

  try {
    let permission = Notification.permission
    if (permission === 'default') {
      permission = await Notification.requestPermission()
    }
    if (permission !== 'granted') {
      return 'denied'
    }

    await upsertCurrentPushSubscription()
    return 'enabled'
  } catch (error) {
    console.error('Не удалось включить Web Push после онбординга', error)
    return 'error'
  }
}

export function usePushSubscription(): UsePushSubscriptionResult {
  const [supported] = useState<boolean>(() => detectPushSupport())
  const demo = !isSupabaseConfigured()
  const configured = !demo && VAPID_PUBLIC_KEY.length > 0

  const [enabled, setEnabled] = useState(false)
  const [loading, setLoading] = useState(supported && configured)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  )

  useEffect(() => {
    if (!supported || !configured) {
      setLoading(false)
      return
    }

    let active = true
    void (async () => {
      try {
        const registration = await getReadyRegistration(3000)
        const subscription = registration
          ? await registration.pushManager.getSubscription()
          : null
        if (active) {
          setEnabled(Boolean(subscription))
          if (typeof Notification !== 'undefined') {
            setPermission(Notification.permission)
          }
        }
      } catch (checkError) {
        console.error('Не удалось проверить push-подписку', checkError)
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [configured, supported])

  const enable = useCallback(async () => {
    setError(null)

    if (!supported) {
      setError('Браузер не поддерживает Web Push')
      return
    }
    if (!isSupabaseConfigured()) {
      setError('Web Push доступен только при подключённом Supabase')
      return
    }
    if (!VAPID_PUBLIC_KEY) {
      setError('Web Push не настроен на сервере')
      return
    }

    setBusy(true)
    try {
      if (typeof Notification === 'undefined') {
        throw new Error('Браузер не поддерживает уведомления')
      }

      let nextPermission = Notification.permission
      if (nextPermission === 'default') {
        nextPermission = await Notification.requestPermission()
      }
      setPermission(nextPermission)
      if (nextPermission !== 'granted') {
        setError(
          nextPermission === 'denied'
            ? 'Уведомления запрещены в настройках браузера'
            : 'Разрешите уведомления, чтобы включить Web Push',
        )
        return
      }

      await upsertCurrentPushSubscription()
      setEnabled(true)
    } catch (enableError) {
      console.error('Не удалось включить Web Push', enableError)
      setError(describePushError(enableError))
    } finally {
      setBusy(false)
    }
  }, [supported])

  const disable = useCallback(async () => {
    setError(null)

    if (!supported) {
      setEnabled(false)
      return
    }

    setBusy(true)
    try {
      const registration = await getReadyRegistration(3000)
      const subscription = registration
        ? await registration.pushManager.getSubscription()
        : null
      const endpoint = subscription?.endpoint ?? null

      if (subscription) {
        await subscription.unsubscribe()
      }

      if (endpoint && isSupabaseConfigured()) {
        try {
          const userId = await getFinanceAdapter().getCurrentUserId()
          const supabase = getSupabaseClient()
          let query = supabase.from('push_subscriptions').delete().eq('endpoint', endpoint)
          if (userId) {
            query = query.eq('user_id', userId)
          }
          const { error: deleteError } = await query
          if (deleteError) {
            console.error('Не удалось удалить push-подписку', deleteError.message)
          }
        } catch (deleteError) {
          console.error('Не удалось удалить push-подписку', deleteError)
        }
      }

      setEnabled(false)
    } catch (disableError) {
      console.error('Не удалось отключить Web Push', disableError)
      setError('Не удалось отключить Web Push. Попробуйте ещё раз')
    } finally {
      setBusy(false)
    }
  }, [supported])

  const toggle = useCallback(
    async (next: boolean) => {
      if (next) {
        await enable()
      } else {
        await disable()
      }
    },
    [disable, enable],
  )

  let hint: string
  if (demo) {
    hint = 'Доступно только при подключённом Supabase'
  } else if (!supported) {
    hint = 'Браузер не поддерживает Web Push'
  } else if (!VAPID_PUBLIC_KEY) {
    hint = 'Push не настроен на сервере'
  } else if (permission === 'denied') {
    hint = 'Уведомления запрещены в настройках браузера'
  } else if (enabled) {
    hint = 'Уведомления приходят на это устройство'
  } else {
    hint = 'Получать уведомления даже при закрытой вкладке'
  }

  const canToggle =
    supported && configured && permission !== 'denied' && !loading && !busy

  return {
    supported,
    configured,
    enabled,
    loading,
    busy,
    error,
    hint,
    canToggle,
    toggle,
  }
}
