import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { signInTestUser } from './auth'
import { isSupabaseConfigured, isTestModeEnabled } from './env'
import { getSupabaseClient } from './supabaseClient'

export interface AuthSessionState {
  session: Session | null
  loading: boolean
  /** Ошибка автовхода в тестовом режиме (показывается вместо экрана логина). */
  testModeError: string | null
}

export function useAuthSession(): AuthSessionState {
  const configured = isSupabaseConfigured()
  const testMode = isTestModeEnabled()
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(configured)
  const [testModeError, setTestModeError] = useState<string | null>(null)

  useEffect(() => {
    if (!configured) {
      return
    }

    const supabase = getSupabaseClient()
    let active = true
    // Пока идёт автовход в тестовом режиме, не показываем старые/чужие сессии.
    let acceptAuthEvents = !testMode

    async function initSession() {
      try {
        if (testMode) {
          const testSession = await signInTestUser()
          if (!active) {
            return
          }
          if (testSession) {
            setSession(testSession)
            setLoading(false)
            acceptAuthEvents = true
            return
          }
        }

        const { data } = await supabase.auth.getSession()
        if (!active) {
          return
        }
        setSession(data.session)
        setLoading(false)
      } catch (error) {
        if (!active) {
          return
        }
        setTestModeError(
          error instanceof Error ? error.message : 'Не удалось войти в тестовом режиме',
        )
        setLoading(false)
      } finally {
        acceptAuthEvents = true
      }
    }

    void initSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active || !acceptAuthEvents) {
        return
      }
      setSession(nextSession)
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [configured, testMode])

  return { session, loading, testModeError }
}
