/**
 * Карта файла:
 * - App — маршруты, realtime и локальный AppLockGuard
 */

import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppLockGuard } from '@/modules/lock'
import { HomePage, ProfilePage } from '@/pages'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { subscribeToFinanceRealtime } from '@/shared/api/financeRealtime'

/** Корневой компонент: данные + экран блокировки поверх всех страниц. */
export function App() {
  useEffect(() => {
    const unsubscribe = subscribeToFinanceRealtime()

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
  }, [])

  return (
    <BrowserRouter>
      <AppLockGuard>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppLockGuard>
    </BrowserRouter>
  )
}
