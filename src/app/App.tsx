/**
 * Карта файла:
 * - App — маршруты, проверка сессии, realtime и локальный AppLockGuard
 * - TabLayout — общий layout вкладок с парящим нижним навбаром
 */

import { lazy, Suspense, useEffect, useState } from 'react'
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { AppLockGuard } from '@/modules/lock'
import { OnboardingWizard } from '@/modules/onboarding'
import { HomePage } from '@/pages/HomePage'

const DebtsPage = lazy(() =>
  import('@/pages/DebtsPage').then((m) => ({ default: m.DebtsPage })),
)
const DigestPage = lazy(() =>
  import('@/pages/DigestPage').then((m) => ({ default: m.DigestPage })),
)
const HistoryPage = lazy(() =>
  import('@/pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
)
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
)
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
)
const QrSplitPage = lazy(() =>
  import('@/pages/QrSplitPage').then((m) => ({ default: m.QrSplitPage })),
)
const SavingsGoalPage = lazy(() =>
  import('@/pages/SavingsGoalPage').then((m) => ({ default: m.SavingsGoalPage })),
)
const SavingsPage = lazy(() =>
  import('@/pages/SavingsPage').then((m) => ({ default: m.SavingsPage })),
)
import { isSupabaseConfigured, isTestModeEnabled } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { subscribeToFinanceRealtime } from '@/shared/api/financeRealtime'
import { useAuthSession } from '@/shared/api/useAuthSession'
import { useVisualViewport } from '@/shared/lib/useVisualViewport'
import type { DbProfile } from '@/shared/model/database'
import { BottomNavbar } from '@/shared/ui/BottomNavbar'
import { Button } from '@/shared/ui/Button'
import { LoadingScreen } from '@/shared/ui/LoadingScreen'
import { TopBarActions } from '@/shared/ui/TopBarActions'

/** Корневой компонент: сессия, данные + экран блокировки поверх всех страниц. */
export function App() {
  useVisualViewport()
  const { session, loading, testModeError } = useAuthSession()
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
    const handleFocus = () => {
      notifyFinanceChanges()
    }
    const handlePageShow = () => {
      notifyFinanceChanges()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)
    window.addEventListener('pageshow', handlePageShow)

    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('pageshow', handlePageShow)
    }
  }, [userId])

  const authGate = (
    <AuthGate
      loading={loading}
      authenticated={Boolean(session)}
      userId={userId}
      testModeError={testModeError}
    />
  )

  return (
    <BrowserRouter>
      {isTestModeEnabled() ? authGate : <AppLockGuard>{authGate}</AppLockGuard>}
    </BrowserRouter>
  )
}

interface AuthGateProps {
  loading: boolean
  authenticated: boolean
  userId: string | null
  testModeError: string | null
}

function AuthGate({ loading, authenticated, userId, testModeError }: AuthGateProps) {
  const location = useLocation()

  if (testModeError) {
    return <TestModeErrorScreen message={testModeError} />
  }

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

/** Экран ошибки автовхода в тестовом режиме. */
function TestModeErrorScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-app w-full flex-col items-center justify-center gap-5 bg-black px-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-900 text-[22px] font-bold tracking-tight text-white">
        С
      </div>
      <div className="max-w-sm space-y-2">
        <p className="text-[17px] font-semibold text-white">Тестовый режим недоступен</p>
        <p className="text-[14px] leading-relaxed text-zinc-500">{message}</p>
      </div>
      <Button className="max-w-sm" onClick={() => window.location.reload()}>
        Повторить
      </Button>
    </div>
  )
}

interface AppRoutesProps {
  userId: string | null
}

function AppRoutes({ userId }: AppRoutesProps) {
  return (
    <>
      <ServiceWorkerNavigation />
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route element={<TabLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/qr" element={<QrSplitPage />} />
            <Route path="/savings" element={<SavingsPage />} />
            <Route path="/debts" element={<DebtsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
          <Route path="/savings/:id" element={<SavingsGoalPage />} />
          <Route path="/digest/:id" element={<DigestPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <OnboardingGate userId={userId} />
    </>
  )
}

/** Открывает операцию из push-уведомления или из уведомления в шторке. */
function ServiceWorkerNavigation() {
  const navigate = useNavigate()

  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      return
    }

    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: unknown
        transactionId?: unknown
        url?: unknown
      } | null
      if (!data) {
        return
      }

      if (
        data.type === 'OPEN_TRANSACTION' &&
        typeof data.transactionId === 'string' &&
        data.transactionId.trim()
      ) {
        navigate(`/?tx=${encodeURIComponent(data.transactionId.trim())}`)
        return
      }

      if (data.type === 'push-navigate' && typeof data.url === 'string' && data.url) {
        if (/^https?:\/\//i.test(data.url)) {
          window.location.href = data.url
        } else {
          navigate(data.url.startsWith('/') ? data.url : `/${data.url}`)
        }
      }
    }

    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => {
      navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [navigate])

  return null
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

/** Layout вкладок: обычный скролл документа + фиксированные навбар и уведомления. */
function TabLayout() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="relative min-h-app w-full bg-black">
      <div key={pathname} className="tab-page-transition min-h-app w-full">
        <Outlet />
      </div>
      <TopBarActions />
      <BottomNavbar />
    </div>
  )
}
