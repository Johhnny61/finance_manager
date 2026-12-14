export function isSupabaseConfigured(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL
  return typeof url === 'string' && url.trim().length > 0
}
