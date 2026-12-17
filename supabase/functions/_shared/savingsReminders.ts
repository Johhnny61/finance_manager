/**
 * Карта файла:
 * - Локальная для Edge Function копия расчёта следующего напоминания копилки
 *   (Asia/Bishkek, UTC+6) и начала текущего периода для антиспама.
 * - Не импортирует src/, чтобы деплой savings-reminders не зависел от Vite-алиасов.
 */

export type ReminderFrequency = 'daily' | 'weekly' | 'monthly'

export interface ReminderGoalInput {
  reminder_enabled?: boolean | null
  reminder_frequency?: ReminderFrequency | string | null
  reminder_weekday?: number | null
  reminder_day_of_month?: number | null
  reminder_time?: string | null
}

const BISHKEK_OFFSET_MS = 6 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

interface BishkekParts {
  year: number
  month: number
  day: number
  weekday: number
  hours: number
  minutes: number
}

function getBishkekParts(date: Date): BishkekParts {
  const shifted = new Date(date.getTime() + BISHKEK_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
  }
}

function parseReminderTime(value: string | null | undefined): {
  hours: number
  minutes: number
} {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? '').trim())
  if (!match) {
    return { hours: 20, minutes: 0 }
  }
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return { hours: 20, minutes: 0 }
  }
  return { hours, minutes }
}

function bishkekCivilToDate(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
): Date {
  return new Date(Date.UTC(year, month - 1, day, hours, minutes) - BISHKEK_OFFSET_MS)
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function addCivilDays(
  year: number,
  month: number,
  day: number,
  days: number,
): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + days)
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  }
}

function resolveFrequency(value: string | null | undefined): ReminderFrequency {
  return value === 'weekly' || value === 'monthly' ? value : 'daily'
}

/** Ближайшее напоминание строго после `now` (или null, если выключено). */
export function computeNextReminderAt(
  goal: ReminderGoalInput,
  now: Date = new Date(),
): Date | null {
  if (!goal.reminder_enabled) {
    return null
  }
  if (!Number.isFinite(now.getTime())) {
    return null
  }

  const { hours, minutes } = parseReminderTime(goal.reminder_time)
  const parts = getBishkekParts(now)
  const frequency = resolveFrequency(goal.reminder_frequency)

  if (frequency === 'daily') {
    let candidate = bishkekCivilToDate(parts.year, parts.month, parts.day, hours, minutes)
    if (candidate.getTime() <= now.getTime()) {
      candidate = new Date(candidate.getTime() + DAY_MS)
    }
    return candidate
  }

  if (frequency === 'weekly') {
    const isoWeekday = parts.weekday === 0 ? 7 : parts.weekday
    const rawTarget = Number(goal.reminder_weekday)
    const target = Number.isInteger(rawTarget) && rawTarget >= 1 && rawTarget <= 7 ? rawTarget : 1
    const delta = (target - isoWeekday + 7) % 7
    const civil = addCivilDays(parts.year, parts.month, parts.day, delta)
    let candidate = bishkekCivilToDate(civil.year, civil.month, civil.day, hours, minutes)
    if (candidate.getTime() <= now.getTime()) {
      candidate = new Date(candidate.getTime() + 7 * DAY_MS)
    }
    return candidate
  }

  const rawDay = Number(goal.reminder_day_of_month)
  const desiredDay = Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 31 ? rawDay : 1
  const clampedDay = Math.min(desiredDay, daysInMonth(parts.year, parts.month))
  let candidate = bishkekCivilToDate(parts.year, parts.month, clampedDay, hours, minutes)
  if (candidate.getTime() <= now.getTime()) {
    const nextMonth = parts.month === 12 ? 1 : parts.month + 1
    const nextYear = parts.month === 12 ? parts.year + 1 : parts.year
    const nextDay = Math.min(desiredDay, daysInMonth(nextYear, nextMonth))
    candidate = bishkekCivilToDate(nextYear, nextMonth, nextDay, hours, minutes)
  }
  return candidate
}

/**
 * Начало текущего периода напоминания в Asia/Bishkek:
 * день — 00:00 сегодня, неделя — 00:00 понедельника, месяц — 00:00 первого числа.
 * Используется для антиспама: если в периоде уже было пополнение, пуш не шлём.
 */
export function getReminderPeriodStart(goal: ReminderGoalInput, now: Date): Date {
  const parts = getBishkekParts(now)
  const frequency = resolveFrequency(goal.reminder_frequency)

  if (frequency === 'daily') {
    return bishkekCivilToDate(parts.year, parts.month, parts.day, 0, 0)
  }

  if (frequency === 'weekly') {
    const isoWeekday = parts.weekday === 0 ? 7 : parts.weekday
    const monday = addCivilDays(parts.year, parts.month, parts.day, -(isoWeekday - 1))
    return bishkekCivilToDate(monday.year, monday.month, monday.day, 0, 0)
  }

  return bishkekCivilToDate(parts.year, parts.month, 1, 0, 0)
}
