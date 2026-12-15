import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { useAuthSession } from '@/shared/api/useAuthSession'
import type { MoneyKind } from '@/shared/model/database'
import type { Category } from '../model/types'
import { categoryService } from './categoryService'

export function useCategories(txType?: MoneyKind): {
  categories: Category[]
  loading: boolean
  addCategory: (category: Category) => void
  refresh: () => Promise<void>
} {
  const { session } = useAuthSession()
  const userId = session?.user.id
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const requestIdRef = useRef(0)

  const refresh = useCallback(async () => {
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    try {
      const rows = await categoryService.list({
        ...(userId ? { userId } : {}),
        ...(txType ? { txType } : {}),
      })
      if (requestId === requestIdRef.current) {
        setCategories(rows)
        setLoading(false)
      }
    } catch {
      if (requestId === requestIdRef.current) {
        setLoading(false)
      }
    }
  }, [txType, userId])

  const addCategory = useCallback((category: Category) => {
    setCategories((current) =>
      current.some((item) => item.id === category.id) ? current : [...current, category],
    )
  }, [])

  useEffect(() => {
    setLoading(true)
    void refresh()
    return subscribeFinanceChanges(() => {
      void refresh()
    })
  }, [refresh])

  return { categories, loading, addCategory, refresh }
}
