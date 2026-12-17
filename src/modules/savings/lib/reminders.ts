/**
 * Карта файла:
 * - computeNextReminderAt — чистая функция следующего напоминания копилки
 *   по времени Asia/Bishkek (UTC+6, без перехода на летнее время).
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

function parseReminderTime(value: string | null | undefined): { hours: number; minutes: number } {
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

function addCivilDays(year: number, month: number, day: number, days: number): {
  year: number
  month: number
  day: number
} {
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + days)
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  }
}

/**
 * Возвращает ближайший момент напоминания строго после `now` или null,
 * если напоминание выключено. 31-е число в коротком месяце переносится
 * на последний день этого месяца (например, 28/29 февраля, 30 апреля).
 */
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
  const frequency: ReminderFrequency =
    goal.reminder_frequency === 'weekly' || goal.reminder_frequency === 'monthly'
      ? goal.reminder_frequency
      : 'daily'

  if (frequency === 'daily') {
    let candidate = bishkekCivilToDate(
      parts.year,
      parts.month,
      parts.day,
      hours,
      minutes,
    )
    if (candidate.getTime() <= now.getTime()) {
      candidate = new Date(candidate.getTime() + DAY_MS)
    }
    return candidate
  }

  if (frequency === 'weekly') {
    const isoWeekday = parts.weekday === 0 ? 7 : parts.weekday
    const rawTarget = Number(goal.reminder_weekday)
    const target =
      Number.isInteger(rawTarget) && rawTarget >= 1 && rawTarget <= 7 ? rawTarget : 1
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
  let candidate = bishkekCivilToDate(
    parts.year,
    parts.month,
    clampedDay,
    hours,
    minutes,
  )
  if (candidate.getTime() <= now.getTime()) {
    const nextMonth = parts.month === 12 ? 1 : parts.month + 1
    const nextYear = parts.month === 12 ? parts.year + 1 : parts.year
    const nextDay = Math.min(desiredDay, daysInMonth(nextYear, nextMonth))
    candidate = bishkekCivilToDate(nextYear, nextMonth, nextDay, hours, minutes)
  }
  return candidate
}
