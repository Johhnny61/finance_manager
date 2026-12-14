import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { isSupabaseConfigured } from './env'
import { getSupabaseClient } from './supabaseClient'

export function useAuthSession(): { session: Session | null; loading: boolean } {
  const configured = isSupabaseConfigured()
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(configured)

  useEffect(() => {
    if (!configured) {
      return
    }

    const supabase = getSupabaseClient()
    let active = true

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) {
          return
        }
        setSession(data.session)
        setLoading(false)
      })
      .catch(() => {
        if (active) {
          setLoading(false)
        }
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) {
        return
      }
      setSession(nextSession)
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [configured])

  return { session, loading }
}
