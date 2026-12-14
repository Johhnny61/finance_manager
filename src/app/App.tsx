import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { HomePage } from '@/pages/HomePage'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { subscribeToFinanceRealtime } from '@/shared/api/financeRealtime'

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
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}