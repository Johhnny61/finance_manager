import type { CategoryKind, DbUpdateCategory } from '@/shared/model/database'

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  kind: CategoryKind
  user_id: string | null
  created_at: string
}

export type UpdateCategoryDTO = DbUpdateCategory
