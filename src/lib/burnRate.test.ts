import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addDaysToDateKey,
  calculateBurnRate,
  calculateDailyAllowance,
  getBishkekDateParts,
} from './burnRate.ts'

// 12:00 по Бишкеку (UTC+6) 1 декабря 2026.
const DAY_ONE = new Date('2026-12-01T06:00:00Z')
// 21:00 по Бишкеку 31 декабря 2026.
const LAST_DAY = new Date('2026-12-31T15:00:00Z')

test('День 1: «Можно тратить сегодня» делит остаток на все дни месяца', () => {
  const result = calculateDailyAllowance({
    balance: 31000,
    plannedPayments: 0,
    now: DAY_ONE,
  })
  assert.equal(result.daysLeft, 31)
  assert.equal(result.freeBalance, 31000)
  assert.equal(result.dailyAllowance, 1000)

  const withPlanned = calculateDailyAllowance({
    balance: 31000,
    plannedPayments: 6200,
    now: DAY_ONE,
  })
  assert.equal(withPlanned.freeBalance, 24800)
  assert.equal(withPlanned.dailyAllowance, 800)
})

test('День 1: умеренный темп укладывается в месячный бюджет', () => {
  const burn = calculateBurnRate({
    monthlyLimit: 31000,
    spentThisMonth: 1000,
    now: DAY_ONE,
  })
  assert.equal(burn.dailyRate, 1000)
  assert.equal(burn.remaining, 30000)
  assert.equal(burn.daysLeftByBudget, 30)
  assert.equal(burn.daysRemainingInMonth, 30)
  assert.equal(burn.willExhaust, false)
  assert.equal(burn.level, 'ok')
  assert.equal(burn.exhaustionDate, null)
  assert.equal(burn.shortfallDays, 0)
})

test('Последний день месяца: остаётся один день на траты', () => {
  const allowance = calculateDailyAllowance({
    balance: 5000,
    plannedPayments: 1000,
    now: LAST_DAY,
  })
  assert.equal(allowance.daysLeft, 1)
  assert.equal(allowance.freeBalance, 4000)
  assert.equal(allowance.dailyAllowance, 4000)

  const burn = calculateBurnRate({
    monthlyLimit: 31000,
    spentThisMonth: 30000,
    now: LAST_DAY,
  })
  assert.equal(burn.daysRemainingInMonth, 0)
  assert.equal(burn.willExhaust, false)
  assert.equal(burn.level, 'ok')
  assert.equal(burn.shortfallDays, 0)
})

test('Перерасход: бюджет уже исчерпан, подсветка danger и нехватка дней', () => {
  const midMonth = new Date('2026-12-15T06:00:00Z')
  const burn = calculateBurnRate({
    monthlyLimit: 10000,
    spentThisMonth: 12500,
    now: midMonth,
  })
  assert.equal(burn.remaining, -2500)
  assert.equal(burn.willExhaust, true)
  assert.equal(burn.level, 'danger')
  assert.equal(burn.exhaustionDate, '2026-12-15')
  assert.equal(burn.shortfallDays, 17)
})

test('Нет расходов: нет деления на ноль и ложного исчерпания', () => {
  const burn = calculateBurnRate({
    monthlyLimit: 10000,
    spentThisMonth: 0,
    now: new Date('2026-12-10T06:00:00Z'),
  })
  assert.equal(burn.dailyRate, 0)
  assert.equal(burn.daysLeftByBudget, Number.POSITIVE_INFINITY)
  assert.equal(burn.willExhaust, false)
  assert.equal(burn.level, 'ok')
})

test('Границы месяца считаются по Asia/Bishkek, а не по UTC', () => {
  // 31.12.2026 18:30 UTC — это уже 01.01.2027 00:30 в Бишкеке.
  const parts = getBishkekDateParts(new Date('2026-12-31T18:30:00Z'))
  assert.equal(parts.dateKey, '2027-01-01')
  assert.equal(parts.daysInMonth, 31)
  assert.equal(addDaysToDateKey('2026-12-31', 1), '2027-01-01')
})
