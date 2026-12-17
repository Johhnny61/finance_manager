/** Ключ служебной категории: «Не разобрано»/«Без категории» — один бакет. */
export const UNCATEGORIZED_CATEGORY_KEY = 'uncategorized'

const UNCATEGORIZED_CATEGORY_NAMES = new Set([
  '',
  'не разобрано',
  'без категории',
])

export function isUncategorizedCategoryName(
  value: string | null | undefined,
): boolean {
  return UNCATEGORIZED_CATEGORY_NAMES.has((value ?? '').trim().toLowerCase())
}

/**
 * Стабильный ключ категории для группировки, фильтрации и drill-down:
 * служебные названия всегда сводятся в один бакет независимо от category_id,
 * остальные категории — по id, а без id — по нормализованному названию.
 */
export function categoryIdentityKey(
  categoryId: string | null | undefined,
  categoryName: string | null | undefined,
): string {
  if (isUncategorizedCategoryName(categoryName)) {
    return UNCATEGORIZED_CATEGORY_KEY
  }
  if (categoryId) {
    return categoryId
  }
  return `name:${(categoryName ?? '').trim() || 'Без категории'}`
}
