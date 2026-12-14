import { isSupabaseConfigured } from './env'
import { notifyFinanceChanges } from './financeEvents'
import { getSupabaseClient } from './supabaseClient'

export function subscribeToFinanceRealtime(): () => void {
  if (!isSupabaseConfigured()) {
    return () => {}
  }

  const supabase = getSupabaseClient()

  const channel = supabase
    .channel('finance-realtime-sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'transactions' },
      () => {
        notifyFinanceChanges()
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'categories' },
      () => {
        notifyFinanceChanges()
      },
    )
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}