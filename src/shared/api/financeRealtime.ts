import { isSupabaseConfigured } from './env'
import { notifyFinanceChanges } from './financeEvents'
import { getSupabaseClient } from './supabaseClient'

export function subscribeToFinanceRealtime(userId: string): () => void {
  if (!isSupabaseConfigured() || !userId) {
    return () => {}
  }

  const supabase = getSupabaseClient()
  const filter = 'user_id=eq.' + userId

  const channel = supabase
    .channel(`finance-realtime-sync-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'transactions', filter },
      () => {
        notifyFinanceChanges()
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'categories', filter },
      () => {
        notifyFinanceChanges()
      },
    )
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}
