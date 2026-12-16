import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import type { AppNotification } from '../model/types'
import { notificationService } from './notificationService'

export interface UseNotificationsResult {
  notifications: AppNotification[]
  unreadCount: number
  loading: boolean
  refresh: () => Promise<void>
  markRead: (id: string) => Promise<void>
  markAllRead: () => Promise<void>
}

export function useNotifications(): UseNotificationsResult {
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const requestSeqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refresh = useCallback(async () => {
    const seq = requestSeqRef.current + 1
    requestSeqRef.current = seq
    try {
      const result = await notificationService.list()
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return
      }
      setNotifications(result.items)
      setUnreadCount(result.unreadCount)
    } catch (error) {
      console.error('Не удалось загрузить уведомления', error)
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    let disposed = false
    void refresh()

    const reloadIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh()
      }
    }

    window.addEventListener('focus', reloadIfVisible)
    document.addEventListener('visibilitychange', reloadIfVisible)

    const onServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown } | null
      if (data && data.type === 'push-notification') {
        void refresh()
      }
    }

    const swContainer = 'serviceWorker' in navigator ? navigator.serviceWorker : null
    swContainer?.addEventListener('message', onServiceWorkerMessage)

    let activeSupabase: SupabaseClient | null = null
    let activeChannel: RealtimeChannel | null = null

    const subscribeRealtime = async () => {
      if (!isSupabaseConfigured()) {
        return
      }
      try {
        const userId = await getFinanceAdapter().getCurrentUserId()
        if (!userId || disposed) {
          return
        }
        activeSupabase = getSupabaseClient()
        activeChannel = activeSupabase
          .channel(`notifications-rt-${userId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'notifications',
              filter: `user_id=eq.${userId}`,
            },
            () => {
              void refresh()
            },
          )
          .subscribe()
      } catch {
        // realtime — необязательная часть, ошибки игнорируем
      }
    }
    void subscribeRealtime()

    return () => {
      disposed = true
      window.removeEventListener('focus', reloadIfVisible)
      document.removeEventListener('visibilitychange', reloadIfVisible)
      swContainer?.removeEventListener('message', onServiceWorkerMessage)
      if (activeSupabase && activeChannel) {
        try {
          void activeSupabase.removeChannel(activeChannel).catch(() => undefined)
        } catch {
          // игнорируем
        }
      }
    }
  }, [refresh])

  const markRead = useCallback(
    async (id: string) => {
      const target = notifications.find((item) => item.id === id)
      if (target && target.read_at === null) {
        const now = new Date().toISOString()
        setNotifications((items) =>
          items.map((item) =>
            item.id === id && item.read_at === null ? { ...item, read_at: now } : item,
          ),
        )
        setUnreadCount((count) => Math.max(0, count - 1))
      }

      try {
        await notificationService.markRead(id)
      } catch (error) {
        console.error('Не удалось отметить уведомление прочитанным', error)
        void refresh()
      }
    },
    [notifications, refresh],
  )

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString()
    setNotifications((items) =>
      items.map((item) => (item.read_at === null ? { ...item, read_at: now } : item)),
    )
    setUnreadCount(0)

    try {
      await notificationService.markAllRead()
    } catch (error) {
      console.error('Не удалось отметить все уведомления прочитанными', error)
      void refresh()
    }
  }, [refresh])

  return {
    notifications,
    unreadCount,
    loading,
    refresh,
    markRead,
    markAllRead,
  }
}
