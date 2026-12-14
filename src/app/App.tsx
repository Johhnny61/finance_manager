/**
 * Карта файла:
 * - App — маршруты, проверка сессии, realtime и локальный AppLockGuard
 */

import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppLockGuard } from '@/modules/lock'
import { HomePage, LoginPage, ProfilePage } from '@/pages'
import { isSupabaseConfigured } from '@/shared/api/env'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { subscribeToFinanceRealtime } from '@/shared/api/financeRealtime'
import { useAuthSession } from '@/shared/api/useAuthSession'
import { LoadingScreen } from '@/shared/ui/LoadingScreen'

/** Корневой компонент: сессия, данные + экран блокировки поверх всех страниц. */
export function App() {
  const { session, loading } = useAuthSession()
  const userId = session?.user.id ?? null

  useEffect(() => {
    const webApp = window.Telegram?.WebApp
    webApp?.ready?.()
    webApp?.expand?.()
  }, [])

  useEffect(() => {
    if (!userId) {
      return
    }

    const unsubscribe = subscribeToFinanceRealtime(userId)

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        notifyFinanceChanges()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [userId])

  return (
    <BrowserRouter>
      <AppLockGuard>
        <AuthGate loading={loading} authenticated={Boolean(session)} />
      </AppLockGuard>
    </BrowserRouter>
  )
}

interface AuthGateProps {
  loading: boolean
  authenticated: boolean
}

function AuthGate({ loading, authenticated }: AuthGateProps) {
  const location = useLocation()

  if (loading) {
    return <LoadingScreen />
  }

  if (!isSupabaseConfigured()) {
    return location.pathname === '/login' ? <Navigate to="/" replace /> : <AppRoutes />
  }

  if (!authenticated && location.pathname !== '/login') {
    return <Navigate to="/login" replace />
  }

  if (authenticated && location.pathname === '/login') {
    return <Navigate to="/" replace />
  }

  return <AppRoutes />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
