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
    const [listResult, countResult] = await Promise.all([
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .is('read_at', null)
        .order('created_at', { ascending: false })
        .limit(limit),
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .is('read_at', null),
    ])

    if (listResult.error) {
      throw listResult.error
    }

    const items = dedupeNotifications(
      ((listResult.data ?? []) as Array<Record<string, unknown>>).map(
        mapNotificationRow,
      ),
    )
    const count =
      countResult.error || typeof countResult.count !== 'number'
        ? null
        : countResult.count
    const unreadCount =
      items.length < limit ? items.length : Math.max(count ?? 0, items.length)

    return { items, unreadCount }
  },

  async markRead(id: string): Promise<void> {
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
