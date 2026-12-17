import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import type { AppNotification } from '../model/types'

function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    title: typeof row.title === 'string' ? row.title : '',
    body: typeof row.body === 'string' ? row.body : '',
    url: typeof row.url === 'string' && row.url.trim() ? row.url : '/',
    transaction_id:
      row.transaction_id === null || row.transaction_id === undefined
        ? null
        : String(row.transaction_id),
    kind: row.kind === null || row.kind === undefined ? null : String(row.kind),
    read_at: row.read_at === null || row.read_at === undefined ? null : String(row.read_at),
    created_at:
      typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  }
}

function isBankPushCategoryNotification(item: AppNotification): boolean {
  return (
    item.kind === 'bank_push_category' ||
    item.title.trim().toLowerCase() === 'выберите категорию'
  )
}

function isSavingsTransactionRow(row: Record<string, unknown>): boolean {
  const categoryName =
    typeof row.category_name === 'string'
      ? row.category_name.trim().toLowerCase()
      : ''
  const goalId =
    row.savings_goal_id === null || row.savings_goal_id === undefined
      ? ''
      : String(row.savings_goal_id).trim()
  return categoryName === 'копилка' || goalId !== ''
}

/** Одна транзакция — одно уведомление: оставляем самое свежее. */
function dedupeNotifications(items: AppNotification[]): AppNotification[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = item.transaction_id ?? item.id
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

export const NOTIFICATIONS_CHANGED_EVENT = 'finance:notifications-changed'

function emitNotificationsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
  }
}

async function resolveUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) {
    return null
  }
  try {
    return await getFinanceAdapter().getCurrentUserId()
  } catch {
    return null
  }
}

type ServiceWorkerNotificationMessage =
  | { type: 'CLEAR_NOTIFICATIONS' }
  | {
      type: 'CLOSE_NOTIFICATIONS'
      notificationIds?: string[]
      transactionIds?: string[]
    }

/** Просит service worker закрыть системные уведомления, связанные с in-app. */
function postServiceWorkerMessage(message: ServiceWorkerNotificationMessage): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return
  }

  const send = (worker: ServiceWorker | null | undefined) => {
    if (!worker) {
      return
    }
    try {
      worker.postMessage(message)
    } catch {
      // SW мог быть недоступен — in-app состояние всё равно обновлено.
    }
  }

  const controller = navigator.serviceWorker.controller
  if (controller) {
    send(controller)
    return
  }

  void navigator.serviceWorker.ready
    .then((registration) => {
      send(registration.active ?? registration.waiting ?? registration.installing)
    })
    .catch(() => undefined)
}

export const notificationService = {
  async list(limit = 50): Promise<{ items: AppNotification[]; unreadCount: number }> {
    if (!isSupabaseConfigured()) {
      return { items: [], unreadCount: 0 }
    }

    const userId = await resolveUserId()
    if (!userId) {
      return { items: [], unreadCount: 0 }
    }

    const supabase = getSupabaseClient()
    // Берём все непрочитанные (с запасом), чтобы dedupe и unreadCount считались
    // по одному и тому же набору и бейдж не расходился со списком.
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .is('read_at', null)
      .order('created_at', { ascending: false })
      .limit(Math.max(limit, 500))

    if (error) {
      throw error
    }

    const mapped = ((data ?? []) as Array<Record<string, unknown>>).map(
      mapNotificationRow,
    )

    const candidateTransactionIds = new Set<string>()
    for (const item of mapped) {
      if (item.transaction_id && isBankPushCategoryNotification(item)) {
        candidateTransactionIds.add(item.transaction_id)
      }
    }

    const savingsTransactionIds = new Set<string>()
    if (candidateTransactionIds.size > 0) {
      const { data: transactionRows, error: transactionError } = await supabase
        .from('transactions')
        .select('id, category_name, savings_goal_id')
        .eq('user_id', userId)
        .in('id', Array.from(candidateTransactionIds))
      if (transactionError) {
        throw transactionError
      }
      for (const row of (transactionRows ?? []) as Array<Record<string, unknown>>) {
        if (isSavingsTransactionRow(row)) {
          savingsTransactionIds.add(String(row.id))
        }
      }
    }

    const visible = mapped.filter(
      (item) =>
        !(
          item.transaction_id &&
          isBankPushCategoryNotification(item) &&
          savingsTransactionIds.has(item.transaction_id)
        ),
    )
    const deduped = dedupeNotifications(visible)

    return {
      items: deduped.slice(0, limit),
      unreadCount: deduped.length,
    }
  },

  async markRead(id: string): Promise<void> {
    postServiceWorkerMessage({
      type: 'CLOSE_NOTIFICATIONS',
      notificationIds: [id],
    })
    if (!isSupabaseConfigured()) {
      return
    }

    const userId = await resolveUserId()
    if (!userId) {
      return
    }

    const { error } = await getSupabaseClient()
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .is('read_at', null)

    if (error) {
      throw error
    }
    emitNotificationsChanged()
  },

  async markReadByTransaction(transactionId: string): Promise<void> {
    postServiceWorkerMessage({
      type: 'CLOSE_NOTIFICATIONS',
      transactionIds: [transactionId],
    })
    if (!isSupabaseConfigured()) {
      return
    }

    const userId = await resolveUserId()
    if (!userId) {
      return
    }

    const { error } = await getSupabaseClient()
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('transaction_id', transactionId)
      .is('read_at', null)

    if (error) {
      throw error
    }
    emitNotificationsChanged()
  },

  async clearAll(): Promise<void> {
    postServiceWorkerMessage({ type: 'CLEAR_NOTIFICATIONS' })
    if (!isSupabaseConfigured()) {
      return
    }

    const userId = await resolveUserId()
    if (!userId) {
      return
    }

    const { error } = await getSupabaseClient()
      .from('notifications')
      .delete()
      .eq('user_id', userId)

    if (error) {
      throw error
    }
    emitNotificationsChanged()
  },
}
