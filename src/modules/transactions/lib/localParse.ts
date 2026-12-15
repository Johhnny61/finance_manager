/**
 * Карта файла:
 * - локальный резервный разбор свободной фразы без Gemini
 * - даты («вчера», «12.05»), суммы («1 000», «50к») и категории по словам
 */

import type { Category } from '@/modules/categories'
import { normalizePattern } from '@/shared/lib/normalizePattern'
import type { ParsedTransaction } from '../model/parsedTransaction'
import type { TransactionKind } from '../model/types'

const INCOME_MARKERS = [
  'зарплат',
  'аванс',
  'получил',
  'получила',
  'пришло',
  'пришли',
  'зачислили',
  'поступление',
  'доход',
  'вернули',
  'продал',
  'продала',
  'фриланс',
  'гонорар',
  'кэшбэк',
  'кешбэк',
  'cashback',
  'перевод от',
]

const CATEGORY_HINTS: Array<{ names: string[]; keywords: string[] }> = [
  {
    names: ['продукт', 'еда', 'магазин'],
    keywords: ['продукт', 'магазин', 'глобус', 'нартух', 'макси', 'супермаркет', 'хлеб', 'молоко', 'овощ'],
  },
  {
    names: ['кафе', 'ресторан', 'кофе'],
    keywords: ['кафе', 'кофе', 'обед', 'ужин', 'завтрак', 'ресторан', 'чай', 'фастфуд', 'столовая', 'шаурм', 'пицц'],
  },
  {
    names: ['такси'],
    keywords: ['такси', 'яндекс', 'bolt', 'indrive', 'поездк'],
  },
  {
    names: ['транспорт'],
    keywords: ['автобус', 'маршрут', 'метро', 'бензин', 'заправк', 'проезд'],
  },
  {
    names: ['здоров'],
    keywords: ['аптек', 'клиник', 'врач', 'лекарств', 'медицин', 'стоматолог'],
  },
  {
    names: ['жиль', 'дом', 'квартир'],
    keywords: ['аренд', 'квартир', 'коммунал', 'жиль'],
  },
  {
    names: ['связ', 'интернет'],
    keywords: ['связь', 'интернет', 'мобильн', 'билайн', 'мегаком'],
  },
  {
    names: ['развлечен', 'кино'],
    keywords: ['кино', 'концерт', 'игр', 'развлечен'],
  },
  {
    names: ['зарплат'],
    keywords: ['зарплат', 'аванс', 'оклад'],
  },
  {
    names: ['фриланс', 'работа'],
    keywords: ['фриланс', 'гонорар', 'заказ', 'проект'],
  },
  {
    names: ['кэшбэк', 'кешбэк'],
    keywords: ['кэшбэк', 'кешбэк', 'cashback'],
  },
]

function parseNumber(raw: string): number {
  return Number(raw.replace(/[\s\u00A0]/g, '').replace(',', '.'))
}

function extractAmount(chunk: string): { amount: number; matched: string } | null {
  const thousandMatch = chunk.match(/(\d+(?:[.,]\d+)?)\s*(?:тыс[а-я]*)/iu)
  if (thousandMatch?.[1]) {
    return { amount: parseNumber(thousandMatch[1]) * 1000, matched: thousandMatch[0] }
  }

  const kMatch = chunk.match(/(\d+(?:[.,]\d+)?)\s*(?:к|k)(?=\s|$|[^\p{L}\p{N}])/iu)
  if (kMatch?.[1]) {
    return { amount: parseNumber(kMatch[1]) * 1000, matched: kMatch[0] }
  }

  const plainMatch = chunk.match(
    /(\d{1,3}(?:[ \u00A0]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/u,
  )
  if (plainMatch?.[1]) {
    return { amount: parseNumber(plainMatch[1]), matched: plainMatch[0] }
  }

  return null
}

function extractDate(chunk: string, base: Date): { date: Date; rest: string } {
  const relative = chunk.match(/(?<![\p{L}\p{N}])(позавчера|вчера|сегодня|завтра)(?![\p{L}\p{N}])/iu)
  if (relative?.[1]) {
    const date = new Date(base)
    const word = relative[1].toLowerCase()
    const shift = word === 'позавчера' ? -2 : word === 'вчера' ? -1 : word === 'завтра' ? 1 : 0
    date.setDate(date.getDate() + shift)
    return { date, rest: chunk.replace(relative[0], ' ') }
  }

  const iso = chunk.match(/(\d{4})-(\d{1,2})-(\d{1,2})/u)
  if (iso?.[1] && iso[2] && iso[3]) {
    const date = new Date(base)
    date.setFullYear(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    return { date, rest: chunk.replace(iso[0], ' ') }
  }

  const dotted = chunk.match(/(?<![\p{L}\p{N}])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?![\p{L}\p{N}])/u)
  if (dotted?.[1] && dotted[2]) {
    const date = new Date(base)
    const rawYear = dotted[3]
    const year = rawYear
      ? rawYear.length === 2
        ? 2000 + Number(rawYear)
        : Number(rawYear)
      : base.getFullYear()
    date.setFullYear(year, Number(dotted[2]) - 1, Number(dotted[1]))
    return { date, rest: chunk.replace(dotted[0], ' ') }
  }

  return { date: new Date(base), rest: chunk }
}

function detectType(chunk: string): TransactionKind {
  const lower = chunk.toLowerCase()
  return INCOME_MARKERS.some((marker) => lower.includes(marker)) ? 'income' : 'expense'
}

function pickCategory(
  type: TransactionKind,
  chunk: string,
  categories: Category[],
): string {
  const available = categories.filter(
    (category) => category.kind === type || category.kind === 'both',
  )
  const normalizedChunk = normalizePattern(chunk)

  const byName = available.find((category) => {
    const name = normalizePattern(category.name)
    return name.length >= 3 && normalizedChunk.includes(name)
  })
  if (byName) {
    return byName.id
  }

  for (const hint of CATEGORY_HINTS) {
    if (!hint.keywords.some((keyword) => normalizedChunk.includes(keyword))) {
      continue
    }
    const category = available.find((item) => {
      const name = normalizePattern(item.name)
      return hint.names.some((hintName) => name.includes(hintName))
    })
    if (category) {
      return category.id
    }
  }

  const generic = available.find((category) => {
    const name = normalizePattern(category.name)
    return name === 'прочее' || name === 'другое' || name === 'не разобрано'
  })

  return (generic ?? available[0])?.id ?? ''
}

function cleanComment(chunk: string): string {
  return chunk
    .replace(/(?<![\p{L}\p{N}])(?:купил|купила|оплатил|оплатила|заплатил|заплатила|потратил|потратила|дал|дала|перевел|перевёл|снял|сняла)(?![\p{L}\p{N}])/giu, ' ')
    .replace(/(?<![\p{L}])(?:сом(?:ов|а)?|kgs|руб(?:лей|ля)?|доллар(?:ов|а)?|usd|eur)(?![\p{L}])/giu, ' ')
    .replace(/(?<![\p{L}\p{N}])(?:за|на|в|во|из|от|по|с|со|для|у|мне|нам)(?![\p{L}\p{N}])/giu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function localParseTransactions(
  text: string,
  categories: Category[],
  currentDate = new Date(),
): ParsedTransaction[] {
  const chunks = text
    .replace(/\s+/g, ' ')
    .split(/\s*[,;]\s*|\s+(?:и|плюс|также)\s+/giu)
    .map((chunk) => chunk.trim())
    .filter(Boolean)

  const operations: ParsedTransaction[] = []

  for (const chunk of chunks) {
    const { date, rest } = extractDate(chunk, currentDate)
    const amount = extractAmount(rest)
    if (!amount || !Number.isFinite(amount.amount) || amount.amount <= 0) {
      continue
    }

    const type = detectType(chunk)
    const restWithoutAmount = rest.replace(amount.matched, ' ')
    const comment = cleanComment(restWithoutAmount)
    const categoryId = pickCategory(type, chunk, categories)

    operations.push({
      type,
      amount: Math.round(amount.amount * 100) / 100,
      category_id: categoryId,
      comment: comment || (type === 'income' ? 'Доход' : 'Расход'),
      occurred_at: date.toISOString(),
    })
  }

  return operations
}
