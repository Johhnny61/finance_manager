const kgsFormatter = new Intl.NumberFormat('ru-KG', {
  style: 'currency',
  currency: 'KGS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

const compactKgsFormatter = new Intl.NumberFormat('ru-KG', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

const monthTitleFormatter = new Intl.DateTimeFormat('ru-KG', {
  month: 'long',
  year: 'numeric',
})

const dayHeadingFormatter = new Intl.DateTimeFormat('ru-KG', {
  day: 'numeric',
  month: 'long',
})

const weekdayFormatter = new Intl.DateTimeFormat('ru-KG', {
  weekday: 'short',
})

export function formatKgs(amount: number): string {
  return kgsFormatter.format(amount).replace('KGS', 'сом').trim()
}

export function formatKgsPlain(amount: number): string {
  return `${compactKgsFormatter.format(amount)} сом`
}

export function formatSignedKgs(amount: number, kind: 'income' | 'expense'): string {
  const abs = formatKgs(Math.abs(amount))
  return kind === 'income' ? `+${abs}` : `−${abs}`
}

export function formatMonthTitle(year: number, month: number): string {
  const title = monthTitleFormatter.format(new Date(year, month - 1, 1))
  return title.charAt(0).toUpperCase() + title.slice(1)
}

export function toDateKey(iso: string): string {
  const date = new Date(iso)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function isSameDay(iso: string, compare: Date): boolean {
  const date = new Date(iso)
  return (
    date.getFullYear() === compare.getFullYear() &&
    date.getMonth() === compare.getMonth() &&
    date.getDate() === compare.getDate()
  )
}

export function formatDayHeading(iso: string, now = new Date()): string {
  if (isSameDay(iso, now)) {
    return 'Сегодня'
  }

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (isSameDay(iso, yesterday)) {
    return 'Вчера'
  }

  return `${dayHeadingFormatter.format(new Date(iso))}`
}

export function formatWeekday(iso: string): string {
  return weekdayFormatter.format(new Date(iso))
}

export function inMonth(iso: string, year: number, month: number): boolean {
  const date = new Date(iso)
  return date.getFullYear() === year && date.getMonth() + 1 === month
}

export function toDatetimeLocalValue(iso: string): string {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromDatetimeLocalValue(value: string): string {
  return new Date(value).toISOString()
}

const SHORT_MONTHS = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
]

/** Локальный ключ дня `YYYY-MM-DD` без перевода в UTC. */
export function toLocalDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Разбирает локальный ключ `YYYY-MM-DD` в дату на локальную полночь. */
export function localDateKeyToDate(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) {
    return null
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

export function shiftDateKey(key: string, deltaDays: number): string {
  const date = localDateKeyToDate(key)
  if (!date) {
    return key
  }
  date.setDate(date.getDate() + deltaDays)
  return toLocalDateKey(date)
}

export function formatDateLabel(key: string): string {
  const date = localDateKeyToDate(key)
  if (!date) {
    return key
  }
  return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()] ?? ''} ${date.getFullYear()}`
}

export function formatPeriodRangeLabel(fromKey: string, toKey: string): string {
  const from = localDateKeyToDate(fromKey)
  const to = localDateKeyToDate(toKey)
  if (!from || !to) {
    return fromKey === toKey ? fromKey : `${fromKey} — ${toKey}`
  }
  if (fromKey === toKey) {
    return formatDateLabel(fromKey)
  }

  const fromMonth = SHORT_MONTHS[from.getMonth()] ?? ''
  const toMonth = SHORT_MONTHS[to.getMonth()] ?? ''

  if (from.getFullYear() === to.getFullYear()) {
    if (from.getMonth() === to.getMonth()) {
      return `${from.getDate()}–${to.getDate()} ${toMonth} ${to.getFullYear()}`
    }
    return `${from.getDate()} ${fromMonth} — ${to.getDate()} ${toMonth} ${to.getFullYear()}`
  }

  return `${from.getDate()} ${fromMonth} ${from.getFullYear()} — ${to.getDate()} ${toMonth} ${to.getFullYear()}`
}