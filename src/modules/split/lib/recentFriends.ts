/**
 * Карта файла:
 * - loadRecentFriends — недавние друзья из localStorage
 * - saveRecentFriend / saveRecentFriends — сохранить имена без дублей
 *
 * Ключ общий с другими экранами приложения: finance_recent_friends.
 */

const STORAGE_KEY = 'finance_recent_friends'
const MAX_STORED_FRIENDS = 12

function normalizeList(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return []
  }

  const result: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    if (typeof value !== 'string') {
      continue
    }
    const name = value.trim().replace(/\s+/g, ' ')
    if (!name) {
      continue
    }
    const key = name.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(name)
    if (result.length >= MAX_STORED_FRIENDS) {
      break
    }
  }
  return result
}

export function loadRecentFriends(): string[] {
  if (typeof window === 'undefined') {
    return []
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    return normalizeList(JSON.parse(raw))
  } catch {
    return []
  }
}

export function saveRecentFriends(names: string[]): string[] {
  const current = loadRecentFriends()
  const seen = new Set<string>()
  const next: string[] = []

  for (const name of [...names, ...current]) {
    const trimmed = name.trim().replace(/\s+/g, ' ')
    if (!trimmed) {
      continue
    }
    const key = trimmed.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    next.push(trimmed)
    if (next.length >= MAX_STORED_FRIENDS) {
      break
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // localStorage может быть недоступен в приватном режиме — не критично.
    }
  }

  return next
}

export function saveRecentFriend(name: string): string[] {
  return saveRecentFriends([name])
}
