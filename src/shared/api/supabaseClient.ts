import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isSupabaseConfigured } from './env'

let client: SupabaseClient | null = null

export function getSupabaseClient(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase не настроен: отсутствует VITE_SUPABASE_URL')
  }

  if (client) {
    return client
  }

  const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

  if (anonKey.length === 0) {
    throw new Error('Supabase не настроен: отсутствует VITE_SUPABASE_ANON_KEY')
  }

  client = createClient(url, anonKey)
  return client
}
