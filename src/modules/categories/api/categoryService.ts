import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import {
  isUncategorizedCategoryName,
  UNCATEGORIZED_CATEGORY_KEY,
} from '@/shared/lib/categoryIdentity'
import type { MoneyKind } from '@/shared/model/database'
import type { Category, CreateCategoryDTO, UpdateCategoryDTO } from '../model/types'

const OTHER_CATEGORY_NAME = 'Прочее'

interface ListCategoriesParams {
  userId?: string
  txType?: MoneyKind
}

export interface CategoryMutationOptions {
  userId?: string
}

/** Оставляет категории подходящего типа, включая общие для прихода и расхода. */
export function filterCategoriesByType(categories: Category[], txType: MoneyKind): Category[] {
  return categories.filter((category) => {
    // «Не разобрано» — общая служебная категория, доступная и для прихода, и для расхода.
    if (isUncategorizedCategoryName(category.name)) {
      return true
    }
    const type = category.kind
    return type === txType || type === 'both'
  })
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase()
}

function filterHiddenCategories(categories: Category[], hiddenIds: readonly string[]): Category[] {
  if (hiddenIds.length === 0) {
    return categories
  }
  const hidden = new Set(hiddenIds)
  return categories.filter(
    (category) => !(category.user_id === null && hidden.has(category.id)),
  )
}

function categoryDedupeKey(category: Category): string {
  const name = normalizeName(category.name)
  // «Не разобрано»/«Без категории» могут прийти из разных источников с
  // type='expense'/'income'/'both' — в интерфейсе это один служебный бакет.
  return isUncategorizedCategoryName(name)
    ? UNCATEGORIZED_CATEGORY_KEY
    : `${category.kind}:${name}`
}

function dedupeCategories(categories: Category[]): Category[] {
  const seen = new Map<string, Category>()

  for (const category of categories) {
    const key = categoryDedupeKey(category)
    const existing = seen.get(key)
    if (!existing) {
      seen.set(key, category)
      continue
    }
    // Личная категория важнее системной с тем же названием; при равном
    // приоритете общая ('both') важнее узкой.
    if (
      (existing.user_id === null && category.user_id !== null) ||
      (existing.user_id === category.user_id &&
        existing.kind !== 'both' &&
        category.kind === 'both')
    ) {
      seen.set(key, category)
    }
  }

  return [...seen.values()]
}

async function loadVisibleRows(userId?: string): Promise<Category[]> {
  const adapter = getFinanceAdapter()
  const [rows, profile] = await Promise.all([
    adapter.listCategories(userId),
    adapter.getProfile().catch(() => null),
  ])
  return filterHiddenCategories(rows, profile?.hidden_category_ids ?? [])
}

async function loadVisibleCategories(userId?: string): Promise<Category[]> {
  return dedupeCategories(await loadVisibleRows(userId))
}

async function resolveUserId(options?: CategoryMutationOptions): Promise<string> {
  const adapter = getFinanceAdapter()
  const userId = options?.userId ?? (await adapter.getCurrentUserId())
  if (!userId) {
    throw new Error('Требуется авторизация')
  }
  return userId
}

async function addHiddenCategoryIds(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) {
    return
  }
  const adapter = getFinanceAdapter()
  const profile = await adapter.getProfile().catch(() => null)
  const hidden = new Set(profile?.hidden_category_ids ?? [])
  for (const id of ids) {
    hidden.add(id)
  }
  await adapter.updateProfile({ hidden_category_ids: [...hidden] })
}

async function reassignTransactions(
  fromCategoryId: string,
  toCategoryId: string | null,
  toCategoryName: string,
): Promise<void> {
  const adapter = getFinanceAdapter()
  const rows = await adapter.listTransactions()
  const affected = rows.filter((row) => row.category_id === fromCategoryId)
  for (const row of affected) {
    await adapter.updateTransaction(row.id, {
      category_id: toCategoryId,
      category_name: toCategoryName,
    })
  }
}

async function resolveFallbackCategory(
  kind: MoneyKind,
  excludeId: string,
  userId: string,
): Promise<{ id: string | null; name: string }> {
  const categories = await loadVisibleCategories(userId)
  const candidates = filterCategoriesByType(categories, kind).filter(
    (category) => category.id !== excludeId,
  )
  const other = candidates.find(
    (category) => normalizeName(category.name) === normalizeName(OTHER_CATEGORY_NAME),
  )
  if (other) {
    return { id: other.id, name: other.name }
  }
  return { id: null, name: OTHER_CATEGORY_NAME }
}

async function reassignToOtherCategory(category: Category, userId: string): Promise<void> {
  const adapter = getFinanceAdapter()
  const rows = await adapter.listTransactions()
  const affected = rows.filter((row) => row.category_id === category.id)
  if (affected.length === 0) {
    return
  }

  const fixedKind: MoneyKind | null = category.kind === 'both' ? null : category.kind
  const fallbackByKind = new Map<MoneyKind, { id: string | null; name: string }>()
  if (fixedKind) {
    fallbackByKind.set(fixedKind, await resolveFallbackCategory(fixedKind, category.id, userId))
  }

  for (const row of affected) {
    const kind = fixedKind ?? row.kind
    let fallback = fallbackByKind.get(kind)
    if (!fallback) {
      fallback = await resolveFallbackCategory(kind, category.id, userId)
      fallbackByKind.set(kind, fallback)
    }
    await adapter.updateTransaction(row.id, {
      category_id: fallback.id,
      category_name: fallback.name,
    })
  }
}

async function copySystemCategory(
  source: Category,
  payload: UpdateCategoryDTO,
  userId: string,
  visibleRows: Category[],
): Promise<Category> {
  const adapter = getFinanceAdapter()
  const created = await adapter.createCategory({
    name: payload.name ?? source.name,
    icon: payload.icon ?? source.icon,
    color: payload.color ?? source.color,
    kind: source.kind === 'income' ? 'income' : 'expense',
    sort_order: source.sort_order,
    user_id: userId,
  })

  await reassignTransactions(source.id, created.id, created.name)

  // Исходная системная категория (и возможные системные дубли/алиасы)
  // скрывается только в профиле текущего пользователя.
  const hiddenIds = new Set<string>([source.id])
  const sourceUncategorized = isUncategorizedCategoryName(source.name)
  for (const item of visibleRows) {
    if (item.user_id !== null) {
      continue
    }
    const isDuplicate = sourceUncategorized
      ? isUncategorizedCategoryName(item.name)
      : normalizeName(item.name) === normalizeName(source.name)
    if (isDuplicate) {
      hiddenIds.add(item.id)
    }
  }
  await addHiddenCategoryIds([...hiddenIds])

  return created
}

export const categoryService = {
  async list(params?: ListCategoriesParams): Promise<Category[]> {
    const adapter = getFinanceAdapter()
    const userId = params?.userId ?? (await adapter.getCurrentUserId()) ?? undefined
    const visible = await loadVisibleRows(userId)
    const scoped = params?.txType ? filterCategoriesByType(visible, params.txType) : visible
    return dedupeCategories(scoped)
  },

  async create(input: CreateCategoryDTO): Promise<Category> {
    const name = input.name.trim()
    if (!name) {
      throw new Error('Введите название категории')
    }

    const adapter = getFinanceAdapter()
    const userId = input.userId ?? (await adapter.getCurrentUserId())
    if (!userId) {
      throw new Error('Требуется авторизация')
    }

    const categories = await loadVisibleCategories(userId)
    const targetUncategorized = isUncategorizedCategoryName(name)
    const duplicate = categories.some((category) =>
      targetUncategorized
        ? isUncategorizedCategoryName(category.name)
        : normalizeName(category.name) === normalizeName(name),
    )
    if (duplicate) {
      throw new Error('Категория с таким названием уже есть')
    }

    return adapter.createCategory({
      name,
      icon: input.icon,
      color: input.color,
      kind: input.kind,
      user_id: userId,
    })
  },

  async update(
    id: string,
    payload: UpdateCategoryDTO,
    options?: CategoryMutationOptions,
  ): Promise<Category> {
    const adapter = getFinanceAdapter()
    const userId = await resolveUserId(options)
    const visibleRows = await loadVisibleRows(userId)
    const categories = dedupeCategories(visibleRows)
    const category = categories.find((item) => item.id === id)
    if (!category) {
      throw new Error('Категория не найдена')
    }
    if (category.user_id !== null && category.user_id !== userId) {
      throw new Error('Эту категорию нельзя изменить')
    }

    const trimmedName = payload.name?.trim()
    if (payload.name !== undefined && !trimmedName) {
      throw new Error('Введите название категории')
    }

    const nextPayload: UpdateCategoryDTO = {
      ...payload,
      ...(trimmedName !== undefined ? { name: trimmedName } : {}),
    }

    if (trimmedName !== undefined) {
      const targetName = normalizeName(trimmedName)
      const targetUncategorized = isUncategorizedCategoryName(trimmedName)
      const duplicate = categories.some((item) => {
        if (item.id === category.id) {
          return false
        }
        const matches = targetUncategorized
          ? isUncategorizedCategoryName(item.name)
          : normalizeName(item.name) === targetName
        if (!matches) {
          return false
        }
        // Системные дубли исходной категории будут скрыты вместе с ней.
        return !(
          category.user_id === null &&
          item.user_id === null &&
          item.kind === category.kind
        )
      })
      if (duplicate) {
        throw new Error('Категория с таким названием уже есть')
      }
    }

    if (category.user_id === null) {
      return copySystemCategory(category, nextPayload, userId, visibleRows)
    }

    return adapter.updateCategory(category.id, nextPayload, userId)
  },

  async remove(id: string, options?: CategoryMutationOptions): Promise<void> {
    const adapter = getFinanceAdapter()
    const userId = await resolveUserId(options)
    const categories = await loadVisibleCategories(userId)
    const category = categories.find((item) => item.id === id)
    if (!category) {
      throw new Error('Категория не найдена')
    }
    if (category.user_id !== null && category.user_id !== userId) {
      throw new Error('Эту категорию нельзя удалить')
    }

    await reassignToOtherCategory(category, userId)

    if (category.user_id === null) {
      // Системные строки не удаляем — скрываем категорию только у себя.
      await addHiddenCategoryIds([category.id])
      return
    }

    await adapter.deleteCategory(category.id, userId)
  },
}
