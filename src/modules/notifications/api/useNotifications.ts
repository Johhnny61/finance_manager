import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import type { AppNotification } from '../model/types'
import {
  NOTIFICATIONS_CHANGED_EVENT,
  notificationService,
} from './notificationService'

export interface UseNotificationsResult {
  notifications: AppNotification[]
  unreadCount: number
  loading: boolean
  refresh: () => Promise<void>
  markRead: (id: string) => Promise<void>
  markReadByTransaction: (transactionId: string) => Promise<void>
  clearAll: () => Promise<void>
}

export function useNotifications(): UseNotificationsResult {
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const requestSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const clearingRef = useRef(false)
  const clearPromiseRef = useRef<Promise<void> | null>(null)
  const pendingIdRef = useRef(new Map<string, number>())
  const pendingTxRef = useRef(new Map<string, number>())

  const hold = (map: Map<string, number>, key: string) => {
    map.set(key, (map.get(key) ?? 0) + 1)
  }
  const release = (map: Map<string, number>, key: string) => {
    const next = (map.get(key) ?? 0) - 1
    if (next > 0) {
      map.set(key, next)
    } else {
      map.delete(key)
    }
  }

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
      if (
        !mountedRef.current ||
        seq !== requestSeqRef.current ||
        clearingRef.current
      ) {
        return
      }
      // Не даём уже закрытому в UI уведомлению вернуться из устаревшего
      // realtime/focus-refresh, пока запись read_at ещё не подтверждена.
      const items = result.items.filter(
        (item) =>
          !pendingIdRef.current.has(item.id) &&
          !(item.transaction_id && pendingTxRef.current.has(item.transaction_id)),
      )
      const hidden = result.items.length - items.length
      setNotifications(items)
      setUnreadCount(Math.max(0, result.unreadCount - hidden))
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

    const onNotificationsChanged = () => {
      void refresh()
    }
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)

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
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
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
      hold(pendingIdRef.current, id)
      const target = notifications.find((item) => item.id === id)
      if (target) {
        setNotifications((items) => items.filter((item) => item.id !== id))
        setUnreadCount((count) => Math.max(0, count - 1))
      }

      try {
        await notificationService.markRead(id)
      } catch (error) {
        console.error('Не удалось отметить уведомление прочитанным', error)
        release(pendingIdRef.current, id)
        void refresh()
        return
      }
      release(pendingIdRef.current, id)
    },
    [notifications, refresh],
  )

  const markReadByTransaction = useCallback(
    async (transactionId: string) => {
      hold(pendingTxRef.current, transactionId)
      const affected = notifications.filter(
        (item) => item.transaction_id === transactionId,
      )
      if (affected.length > 0) {
        const affectedIds = new Set(affected.map((item) => item.id))
        setNotifications((items) =>
          items.filter((item) => !affectedIds.has(item.id)),
        )
        setUnreadCount((count) => Math.max(0, count - affected.length))
      }

      try {
        await notificationService.markReadByTransaction(transactionId)
      } catch (error) {
        console.error('Не удалось отметить уведомление операции прочитанным', error)
        release(pendingTxRef.current, transactionId)
        void refresh()
        return
      }
      release(pendingTxRef.current, transactionId)
    },
    [notifications, refresh],
  )

  const clearAll = useCallback(async () => {
    if (clearPromiseRef.current) {
      return clearPromiseRef.current
    }

    const run = (async () => {
      const previous = notifications
      const previousUnread = unreadCount
      clearingRef.current = true
      // Инвалидируем уже летящие refresh, чтобы они не вернули старый список.
      requestSeqRef.current += 1
      setNotifications([])
      setUnreadCount(0)

      try {
        await notificationService.clearAll()
        clearingRef.current = false
      } catch (error) {
        clearingRef.current = false
        console.error('Не удалось очистить уведомления', error)
        if (mountedRef.current) {
          setNotifications(previous)
          setUnreadCount(previousUnread)
        }
        void refresh()
      } finally {
        clearPromiseRef.current = null
      }
    })()

    clearPromiseRef.current = run
    return run
  }, [notifications, refresh, unreadCount])

  return {
    notifications,
    unreadCount,
    loading,
    refresh,
    markRead,
    markReadByTransaction,
    clearAll,
  }
}
