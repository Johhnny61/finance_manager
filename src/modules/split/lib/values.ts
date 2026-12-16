/**
 * Карта файла:
 * - isRecord / toFiniteNumber — безопасный разбор ответов Edge Function
 * - roundMoney / roundQty / roundWeight — округление денег и количеств
 * - normalizeDisplayName / nameKey — единое написание имён участников
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim()) {
    const normalized = value
      .replace(/\s/g, '')
      .replace(/[^\d.,-]/g, '')
      .replace(',', '.')
    if (!normalized) {
      return null
    }
    const parsed = Number(normalized)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function roundQty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000
}

export function roundWeight(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000
}

export function nameKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function normalizeDisplayName(value: string): string {
  const collapsed = value.trim().replace(/\s+/g, ' ')
  if (!collapsed) {
    return ''
  }
  return collapsed.charAt(0).toUpperCase() + collapsed.slice(1)
}
