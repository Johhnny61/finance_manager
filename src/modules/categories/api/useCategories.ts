import { useCallback, useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { useAuthSession } from '@/shared/api/useAuthSession'
import type { MoneyKind } from '@/shared/model/database'
import type { Category } from '../model/types'
import { categoryService } from './categoryService'

export function useCategories(txType?: MoneyKind): {
  categories: Category[]
  loading: boolean
  addCategory: (category: Category) => void
} {
  const { session } = useAuthSession()
  const userId = session?.user.id
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const rows = await categoryService.list({ userId, txType })
    setCategories(rows)
    setLoading(false)
  }, [txType, userId])

  const addCategory = useCallback((category: Category) => {
    setCategories((current) =>
      current.some((item) => item.id === category.id) ? current : [...current, category],
    )
  }, [])

  useEffect(() => {
    void refresh()
    return subscribeFinanceChanges(() => {
      void refresh()
    })
  }, [refresh])

  return { categories, loading, addCategory }
}
