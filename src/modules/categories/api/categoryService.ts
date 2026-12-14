import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import type { Category } from '../model/types'

export const categoryService = {
  async list(): Promise<Category[]> {
    return getFinanceAdapter().listCategories()
  },
}
