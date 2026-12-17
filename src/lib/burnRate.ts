/**
 * Карта файла:
 * - getBishkekDateParts — календарные части даты в Asia/Bishkek
 * - calculateBurnRate — темп расходов категории относительно месячного лимита
 * - calculateDailyAllowance — «Можно тратить сегодня» по свободному остатку
 */

const BISHKEK_TIME_ZONE = 'Asia/Bishkek'

const bishkekPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BISHKEK_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export interface BishkekDateParts {
  year: number
  month: number
  day: number
  daysInMonth: number
  dateKey: string
}

export type BurnRateLevel = 'ok' | 'warning' | 'danger'

export interface BurnRateInput {
  monthlyLimit: number
  spentThisMonth: number
  now?: Date
}

export interface BurnRateResult {
  dailyRate: number
  remaining: number
  daysLeftByBudget: number
  daysRemainingInMonth: number
  shortfallDays: number
  exhaustionDate: string | null
  willExhaust: boolean
  level: BurnRateLevel
}

export interface DailyAllowanceInput {
  balance: number
  plannedPayments?: number
  now?: Date
}

export interface DailyAllowanceResult {
  dailyAllowance: number
  daysLeft: number
  freeBalance: number
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0')
}

export function getBishkekDateParts(now: Date = new Date()): BishkekDateParts {
  const safeNow = Number.isNaN(now.getTime()) ? new Date() : now
  let year = 0
  let month = 0
  let day = 0
  for (const part of bishkekPartsFormatter.formatToParts(safeNow)) {
    if (part.type === 'year') year = Number(part.value)
    if (part.type === 'month') month = Number(part.value)
    if (part.type === 'day') day = Number(part.value)
  }
  if (!year || !month || !day) {
    const fallback = new Date(safeNow.getTime() + 6 * 60 * 60 * 1000)
    year = fallback.getUTCFullYear()
    month = fallback.getUTCMonth() + 1
    day = fallback.getUTCDate()
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    year,
    month,
    day,
    daysInMonth,
    dateKey: `${year}-${padTwo(month)}-${padTwo(day)}`,
  }
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) {
    return dateKey
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function isBishkekSameMonth(iso: string, now: Date = new Date()): boolean {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return false
  }
  const left = getBishkekDateParts(date)
  const right = getBishkekDateParts(now)
  return left.year === right.year && left.month === right.month
}

export function calculateBurnRate(input: BurnRateInput): BurnRateResult {
  const monthlyLimit =
    Number.isFinite(input.monthlyLimit) && input.monthlyLimit > 0 ? input.monthlyLimit : 0
  const spent =
    Number.isFinite(input.spentThisMonth) && input.spentThisMonth > 0
      ? input.spentThisMonth
      : 0
  const parts = getBishkekDateParts(input.now)
  const dayOfMonth = Math.max(1, parts.day)
  const dailyRate = spent / dayOfMonth
  const remaining = monthlyLimit - spent
  const daysRemainingInMonth = Math.max(0, parts.daysInMonth - parts.day)

  let daysLeftByBudget: number
  if (dailyRate > 0) {
    daysLeftByBudget = remaining / dailyRate
  } else {
    // Нет расходов — деления на ноль нет: бюджет не исчерпывается (или уже 0).
    daysLeftByBudget = remaining >= 0 ? Number.POSITIVE_INFINITY : 0
  }

  if (remaining <= 0) {
    return {
      dailyRate,
      remaining,
      daysLeftByBudget: 0,
      daysRemainingInMonth,
      shortfallDays: parts.daysInMonth - parts.day + 1,
      exhaustionDate: parts.dateKey,
      willExhaust: true,
      level: 'danger',
    }
  }

  const budgetRunsOut =
    Number.isFinite(daysLeftByBudget) && daysLeftByBudget < daysRemainingInMonth

  if (!budgetRunsOut) {
    return {
      dailyRate,
      remaining,
      daysLeftByBudget,
      daysRemainingInMonth,
      shortfallDays: 0,
      exhaustionDate: null,
      willExhaust: false,
      level: 'ok',
    }
  }

  const daysUntilExhaust = Math.max(1, Math.ceil(daysLeftByBudget))
  const shortfallDays = Math.max(1, Math.ceil(daysRemainingInMonth - daysLeftByBudget))
  return {
    dailyRate,
    remaining,
    daysLeftByBudget,
    daysRemainingInMonth,
    shortfallDays,
    exhaustionDate: addDaysToDateKey(parts.dateKey, daysUntilExhaust),
    willExhaust: true,
    level: daysLeftByBudget <= 3 || shortfallDays >= 10 ? 'danger' : 'warning',
  }
}

export function calculateDailyAllowance(input: DailyAllowanceInput): DailyAllowanceResult {
  const parts = getBishkekDateParts(input.now)
  const daysLeft = Math.max(1, parts.daysInMonth - parts.day + 1)
  const balance = Number.isFinite(input.balance) ? input.balance : 0
  const planned =
    typeof input.plannedPayments === 'number' && Number.isFinite(input.plannedPayments)
      ? input.plannedPayments
      : 0
  const freeBalance = balance - planned
  return {
    dailyAllowance: freeBalance / daysLeft,
    daysLeft,
    freeBalance,
  }
}
