import { useCallback, useEffect, useState } from 'react'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { Category } from '../model/types'
import { categoryService } from './categoryService'

export function useCategories(): { categories: Category[]; loading: boolean } {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const rows = await categoryService.list()
    setCategories(rows)
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
    return subscribeFinanceChanges(() => {
      void refresh()
    })
  }, [refresh])

  return { categories, loading }
}
