/**
 * Карта файла:
 * - forecastGoalDate — прогноз даты достижения цели по среднему темпу пополнений
 * - formatForecastDate — дата прогноза в коротком русском формате
 */

import { addDaysToDateKey, getBishkekDateParts } from '@/lib/burnRate'
import type { DbSavingsGoal } from '@/shared/model/database'

const DAY_MS = 24 * 60 * 60 * 1000

export function forecastGoalDate(goal: DbSavingsGoal, now: Date = new Date()): string | null {
  const baseKey = getBishkekDateParts(now).dateKey
  if (goal.current_amount >= goal.target_amount && goal.target_amount > 0) {
    return baseKey
  }
  if (goal.current_amount <= 0) {
    return null
  }
  const createdMs = new Date(goal.created_at).getTime()
  const nowMs = now.getTime()
  if (!Number.isFinite(createdMs) || !Number.isFinite(nowMs)) {
    return null
  }
  const elapsedDays = Math.max(1, (nowMs - createdMs) / DAY_MS)
  const pacePerDay = goal.current_amount / elapsedDays
  if (!Number.isFinite(pacePerDay) || pacePerDay <= 0) {
    return null
  }
  const remaining = Math.max(0, goal.target_amount - goal.current_amount)
  const daysNeeded = Math.ceil(remaining / pacePerDay)
  return addDaysToDateKey(baseKey, daysNeeded)
}

export function formatForecastDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) {
    return dateKey
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}
