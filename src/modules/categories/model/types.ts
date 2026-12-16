import type { CategoryKind, DbUpdateCategory, MoneyKind } from '@/shared/model/database'

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  kind: CategoryKind
  sort_order: number
  user_id: string | null
  created_at: string
}

export interface CreateCategoryDTO {
  name: string
  icon: string
  color: string
  kind: MoneyKind
  userId?: string
}

export type UpdateCategoryDTO = DbUpdateCategory
