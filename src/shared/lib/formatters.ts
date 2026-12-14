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