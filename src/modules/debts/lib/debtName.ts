/**
 * Карта файла:
 * - normalizePersonName — ключ для сравнения имён людей в долгах
 * - isLikelyPersonName / suggestDebtPersonName — автоподстановка имени из merchant_name
 */

const TECH_SUBSTRINGS = [
  'перевод',
  'перечисл',
  'платеж',
  'платёж',
  'оплат',
  'покупк',
  'списан',
  'зачисл',
  'поступл',
  'пополн',
  'сняти',
  'кэшбэк',
  'кешбэк',
  'cashback',
  'qr',
  'куар',
  'карт',
  'счет',
  'счёт',
  'банк',
  'bank',
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'demir',
  'kicb',
  'megacom',
  'beeline',
  'билайн',
  'о!',
  'такси',
  'taxi',
  'globus',
  'глобус',
  'нартух',
  'магазин',
  'супермаркет',
  'market',
  'shop',
  'кафе',
  'кофе',
  'coffee',
  'cafe',
  'ресторан',
  'аптек',
  'клиник',
  'заправк',
  'бензин',
  'аренда',
  'квартир',
  'коммунал',
  'интернет',
  'связь',
  'кино',
  'концерт',
  'зарплат',
  'аванс',
  'премия',
  'бонус',
  'товар',
  'услуг',
  'прочее',
  'не разобрано',
  'без категории',
]

const TECH_EXACT = new Set([
  'от',
  'на',
  'за',
  'из',
  'для',
  'по',
  'с',
  'со',
  'в',
  'во',
  'и',
  'или',
  'оплата',
  'перевод',
  'платеж',
])

/** Нормализует имя человека: нижний регистр, ё→е, только буквы/цифры через пробел. */
export function normalizePersonName(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function isCapitalizedWord(rawWord: string): boolean {
  const letters = rawWord.replace(/[.'’-]/g, '')
  if (letters.length < 2) {
    return /^\p{Lu}\.$/u.test(rawWord) || /^\p{Lu}[\p{Ll}]+$/u.test(letters)
  }
  if (/^\p{Lu}[\p{Ll}]+$/u.test(letters)) {
    return true
  }
  // Инициалы заглавными (ZH.), только если слово с точкой или часть ФИО.
  return /^\p{Lu}{2}$/u.test(letters) && rawWord.endsWith('.')
}

/** Похоже ли название на имя/ФИО, а не на техническое описание операции. */
export function isLikelyPersonName(value: string | null | undefined): boolean {
  if (typeof value !== 'string') {
    return false
  }
  const trimmed = value.replace(/\s+/g, ' ').trim()
  if (trimmed.length < 2 || trimmed.length > 60) {
    return false
  }
  if (/\d/.test(trimmed)) {
    return false
  }
  if (!/^[\p{L}\s.'’-]+$/u.test(trimmed)) {
    return false
  }

  const normalized = normalizePersonName(trimmed)
  if (!normalized) {
    return false
  }
  const lower = normalized
  if (TECH_SUBSTRINGS.some((word) => lower.includes(word))) {
    return false
  }

  const rawWords = trimmed.split(' ')
  if (rawWords.length < 1 || rawWords.length > 3) {
    return false
  }
  const tokens = normalized.split(' ')
  if (tokens.some((token) => TECH_EXACT.has(token))) {
    return false
  }
  if (tokens.some((token) => token.length > 30)) {
    return false
  }
  if (!rawWords.every(isCapitalizedWord)) {
    return false
  }
  // Одно слово: не допускаем аббревиатуры/ALL CAPS вроде GLOBUS.
  if (rawWords.length === 1) {
    const word = rawWords[0] ?? ''
    const letters = word.replace(/[.'’-]/g, '')
    if (!/^\p{Lu}[\p{Ll}]+$/u.test(letters)) {
      return false
    }
  }
  return true
}

/** Возвращает очищенное имя из merchant_name или пустую строку. */
export function suggestDebtPersonName(merchantName: string | null | undefined): string {
  if (!isLikelyPersonName(merchantName)) {
    return ''
  }
  return (merchantName ?? '').replace(/\s+/g, ' ').trim()
}
