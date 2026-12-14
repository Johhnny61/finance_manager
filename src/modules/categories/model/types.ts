import type { MoneyKind } from '@/shared/model/database'

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  kind: MoneyKind
  created_at: string
}
