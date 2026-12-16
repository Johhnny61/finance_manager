/**
 * Карта файла:
 * - App — маршруты, проверка сессии, realtime и локальный AppLockGuard
 * - TabLayout — общий layout вкладок с парящим нижним навбаром
 */

import { useEffect } from 'react'
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { AppLockGuard } from '@/modules/lock'
import { HistoryPage, HomePage, LoginPage, ProfilePage, QrSplitPage, SavingsPage } from '@/pages'
import { isSupabaseConfigured } from '@/shared/api/env'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { subscribeToFinanceRealtime } from '@/shared/api/financeRealtime'
import { useAuthSession } from '@/shared/api/useAuthSession'
import { BottomNavbar } from '@/shared/ui/BottomNavbar'
import { LoadingScreen } from '@/shared/ui/LoadingScreen'
import { NotificationsBell } from '@/shared/ui/NotificationsBell'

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
      <NotificationsBell />
      <BottomNavbar />
    </>
  )
}
