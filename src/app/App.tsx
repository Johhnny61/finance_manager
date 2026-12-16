/**
 * Карта файла:
 * - App — маршруты, проверка сессии, realtime и локальный AppLockGuard
 * - TabLayout — общий layout вкладок с парящим нижним навбаром
 */

import { useEffect, useState } from 'react'
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { AppLockGuard } from '@/modules/lock'
import { OnboardingWizard } from '@/modules/onboarding'
import { HistoryPage, HomePage, LoginPage, ProfilePage, QrSplitPage, SavingsPage } from '@/pages'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { subscribeToFinanceRealtime } from '@/shared/api/financeRealtime'
import { useAuthSession } from '@/shared/api/useAuthSession'
import type { DbProfile } from '@/shared/model/database'
import { BottomNavbar } from '@/shared/ui/BottomNavbar'
import { LoadingScreen } from '@/shared/ui/LoadingScreen'
import { TopNotificationBar } from '@/shared/ui/TopNotificationBar'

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
        <AuthGate loading={loading} authenticated={Boolean(session)} userId={userId} />
      </AppLockGuard>
    </BrowserRouter>
  )
}

interface AuthGateProps {
  loading: boolean
  authenticated: boolean
  userId: string | null
}

function AuthGate({ loading, authenticated, userId }: AuthGateProps) {
  const location = useLocation()

  if (loading) {
    return <LoadingScreen />
  }

  if (!isSupabaseConfigured()) {
    return location.pathname === '/login' ? (
      <Navigate to="/" replace />
    ) : (
      <AppRoutes userId={userId} />
    )
  }

  if (!authenticated && location.pathname !== '/login') {
    return <Navigate to="/login" replace />
  }

  if (authenticated && location.pathname === '/login') {
    return <Navigate to="/" replace />
  }

  return <AppRoutes userId={userId} />
}

interface AppRoutesProps {
  userId: string | null
}

function AppRoutes({ userId }: AppRoutesProps) {
  return (
    <>
      <Routes>
        <Route element={<TabLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/qr" element={<QrSplitPage />} />
          <Route path="/savings" element={<SavingsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Route>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <OnboardingGate userId={userId} />
    </>
  )
}

interface OnboardingGateProps {
  userId: string | null
}

/** Автоматически открывает онбординг для авторизованного профиля в Supabase-режиме. */
function OnboardingGate({ userId }: OnboardingGateProps) {
  const location = useLocation()
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [open, setOpen] = useState(false)
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null)

  useEffect(() => {
    if (!isSupabaseConfigured() || !userId || location.pathname === '/login') {
      return
    }
    if (loadedForUserId === userId) {
      return
    }

    let active = true

    void (async () => {
      try {
        const next = await getFinanceAdapter().getProfile()
        if (!active) {
          return
        }
        setProfile(next)
        if (next && next.onboarding_completed === false) {
          setOpen(true)
        }
      } catch {
        // Профиль может быть ещё не создан — не блокируем приложение онбордингом.
      } finally {
        if (active) {
          setLoadedForUserId(userId)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [loadedForUserId, location.pathname, userId])

  if (!profile) {
    return null
  }

  return (
    <OnboardingWizard
      open={open}
      autoStart
      initialProfile={profile}
      onClose={() => setOpen(false)}
      onCompleted={(next) => {
        setProfile(next)
        setOpen(false)
      }}
    />
  )
}

/** Layout вкладок: страница + навбар; при смене вкладки возвращаем скролл наверх. */
function TabLayout() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <>
      <div key={pathname} className="tab-page-transition">
        <Outlet />
      </div>
      <TopNotificationBar />
      <BottomNavbar />
    </>
  )
}
