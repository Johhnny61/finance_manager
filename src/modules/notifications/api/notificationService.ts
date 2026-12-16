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

    const items = ((listResult.data ?? []) as Array<Record<string, unknown>>).map(
      mapNotificationRow,
    )
    const fallbackUnread = items.filter((item) => item.read_at === null).length
    const unreadCount =
      countResult.error || typeof countResult.count !== 'number'
        ? fallbackUnread
        : countResult.count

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
  },

  async markAllRead(): Promise<void> {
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
      .is('read_at', null)

    if (error) {
      throw error
    }
  },
}
