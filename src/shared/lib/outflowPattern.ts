function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
}

/** Опасные/слишком общие шаблоны: по ним нельзя матчить перевод в копилку. */
export const BLOCKED_OUTFLOW_PATTERNS: readonly string[] = [
  'qr',
  'pay',
  'перевод',
  'перевод по qr',
  'purchase',
  'оплата',
  'пополнение',
  'mb',
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'kg',
  'card',
  'kgs',
  'elqr',
]

const BLOCKED_OUTFLOW_PATTERN_SET = new Set(BLOCKED_OUTFLOW_PATTERNS)
const OUTFLOW_GENERIC_TOKENS = new Set([
  ...BLOCKED_OUTFLOW_PATTERNS,
  'dt',
  'по',
  'в',
  'во',
  'на',
  'с',
  'со',
  'для',
  'из',
  'от',
  'к',
  'ко',
  'и',
])

export function normalizeOutflowPattern(value: string | null | undefined): string {
  return normalizeSearchText(value ?? '')
}

export function isBlockedOutflowPattern(value: string | null | undefined): boolean {
  const normalized = normalizeOutflowPattern(value)
  if (!normalized) {
    return true
  }
  if (BLOCKED_OUTFLOW_PATTERN_SET.has(normalized)) {
    return true
  }
  const tokens = normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (tokens.length === 0) {
    return true
  }
  return tokens.every((token) => OUTFLOW_GENERIC_TOKENS.has(token))
}

export function sanitizeOutflowPattern(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  if (!trimmed || isBlockedOutflowPattern(trimmed)) {
    return null
  }
  return trimmed
}
