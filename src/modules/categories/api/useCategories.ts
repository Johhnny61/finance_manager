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
  const queryKey = `${userId ?? 'anon'}:${txType ?? 'all'}`
  const [state, setState] = useState<{ key: string; rows: Category[] }>({
    key: '',
    rows: [],
  })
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
        setState({ key: queryKey, rows })
      }
    } catch {
      if (requestId === requestIdRef.current) {
        setState((current) => ({ key: queryKey, rows: current.rows }))
      }
    }
  }, [queryKey, txType, userId])

  const addCategory = useCallback((category: Category) => {
    setState((current) =>
      current.rows.some((item) => item.id === category.id)
        ? current
        : { key: current.key, rows: [...current.rows, category] },
    )
  }, [])

  useEffect(() => {
    let active = true
    const load = async () => {
      const requestId = requestIdRef.current + 1
      requestIdRef.current = requestId
      try {
        const rows = await categoryService.list({
          ...(userId ? { userId } : {}),
          ...(txType ? { txType } : {}),
        })
        if (active && requestId === requestIdRef.current) {
          setState({ key: queryKey, rows })
        }
      } catch {
        if (active && requestId === requestIdRef.current) {
          setState((current) => ({ key: queryKey, rows: current.rows }))
        }
      }
    }
    void load()
    const unsubscribe = subscribeFinanceChanges(() => {
      void load()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [queryKey, txType, userId])

  return {
    categories: state.rows,
    loading: state.key !== queryKey,
    addCategory,
    refresh,
  }
}
