import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import type { MoneyKind } from '@/shared/model/database'
import type { Category, CreateCategoryDTO, UpdateCategoryDTO } from '../model/types'

interface ListCategoriesParams {
  userId?: string
  txType?: MoneyKind
}

/** Оставляет категории подходящего типа, включая общие для прихода и расхода. */
export function filterCategoriesByType(categories: Category[], txType: MoneyKind): Category[] {
  return categories.filter((category) => {
    const type = category.kind
    return type === txType || type === 'both'
  })
}

function dedupeCategories(categories: Category[]): Category[] {
  const seen = new Set<string>()

  return categories.filter((category) => {
    const key = category.name.trim().toLowerCase()
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

export const categoryService = {
  async list(params?: ListCategoriesParams): Promise<Category[]> {
    const rows = await getFinanceAdapter().listCategories(params?.userId)
    const scoped = params?.txType ? filterCategoriesByType(rows, params.txType) : rows
    return dedupeCategories(scoped)
  },

  async create(input: CreateCategoryDTO): Promise<Category> {
    const name = input.name.trim()
    if (!name) {
      throw new Error('Введите название категории')
    }

    const categories = await categoryService.list({ userId: input.userId })
    const duplicate = categories.some(
      (category) => category.name.trim().toLowerCase() === name.toLowerCase(),
    )
    if (duplicate) {
      throw new Error('Категория с таким названием уже есть')
    }

    return getFinanceAdapter().createCategory({
      name,
      icon: input.icon,
      color: input.color,
      kind: input.kind,
      ...(input.userId ? { user_id: input.userId } : {}),
    })
  },

  async update(id: string, payload: UpdateCategoryDTO): Promise<Category> {
    const categories = await categoryService.list()
    const category = categories.find((item) => item.id === id)
    if (!category) {
      throw new Error('Категория не найдена')
    }
    if (category.user_id === null) {
      throw new Error('Системную категорию нельзя изменить')
    }
    return getFinanceAdapter().updateCategory(id, payload)
  },

  async remove(id: string): Promise<void> {
    const categories = await categoryService.list()
    const category = categories.find((item) => item.id === id)
    if (!category) {
      throw new Error('Категория не найдена')
    }
    if (category.user_id === null) {
      throw new Error('Системную категорию нельзя удалить')
    }
    await getFinanceAdapter().deleteCategory(id)
  },
}
