import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeNextReminderAt } from './reminders.ts'

test('computeNextReminderAt: daily — сегодня или завтра в 20:00 по Бишкеку', () => {
  const sameDay = computeNextReminderAt(
    { reminder_enabled: true, reminder_frequency: 'daily', reminder_time: '20:00' },
    // 16:00 по Бишкеку 17 декабря 2026.
    new Date('2026-12-17T10:00:00Z'),
  )
  assert.ok(sameDay)
  // 20:00 по Бишкеку = 14:00 UTC.
  assert.equal(sameDay.toISOString(), '2026-12-17T14:00:00.000Z')

  const nextDay = computeNextReminderAt(
    { reminder_enabled: true, reminder_frequency: 'daily', reminder_time: '20:00' },
    // 21:00 по Бишкеку — время уже прошло, переносим на завтра.
    new Date('2026-12-17T15:00:00Z'),
  )
  assert.ok(nextDay)
  assert.equal(nextDay.toISOString(), '2026-12-18T14:00:00.000Z')
})

test('computeNextReminderAt: weekly — ближайший выбранный день недели', () => {
  const nextMonday = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: 'weekly',
      reminder_weekday: 1,
      reminder_time: '09:00',
    },
    // Четверг 17 декабря 2026, 16:00 по Бишкеку.
    new Date('2026-12-17T10:00:00Z'),
  )
  assert.ok(nextMonday)
  // Понедельник 21 декабря 2026, 09:00 по Бишкеку = 03:00 UTC.
  assert.equal(nextMonday.toISOString(), '2026-12-21T03:00:00.000Z')

  // Воскресенье (7) при now в воскресенье до времени напоминания — сегодня.
  const sunday = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: 'weekly',
      reminder_weekday: 7,
      reminder_time: '20:00',
    },
    // Воскресенье 20 декабря 2026, 10:00 по Бишкеку.
    new Date('2026-12-20T04:00:00Z'),
  )
  assert.ok(sunday)
  assert.equal(sunday.toISOString(), '2026-12-20T14:00:00.000Z')
})

test('computeNextReminderAt: monthly 31-го в феврале — последний день февраля', () => {
  const result = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: 'monthly',
      reminder_day_of_month: 31,
      reminder_time: '10:00',
    },
    // 10 февраля 2026, 12:00 по Бишкуку.
    new Date('2026-02-10T06:00:00Z'),
  )
  assert.ok(result)
  // 28 февраля 2026, 10:00 по Бишкеку = 04:00 UTC.
  assert.equal(result.toISOString(), '2026-02-28T04:00:00.000Z')

  const afterFebruary = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: 'monthly',
      reminder_day_of_month: 31,
      reminder_time: '10:00',
    },
    // 28 февраля 2026, 11:00 по Бишкеку — февральское уже прошло.
    new Date('2026-02-28T05:00:00Z'),
  )
  assert.ok(afterFebruary)
  // 31 марта 2026, 10:00 по Бишкеку.
  assert.equal(afterFebruary.toISOString(), '2026-03-31T04:00:00.000Z')
})

test('computeNextReminderAt: monthly 31-го в апреле — 30 апреля', () => {
  const result = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: 'monthly',
      reminder_day_of_month: 31,
      reminder_time: '10:00',
    },
    // 10 апреля 2026, 12:00 по Бишкеку.
    new Date('2026-04-10T06:00:00Z'),
  )
  assert.ok(result)
  // 30 апреля 2026, 10:00 по Бишкеку = 04:00 UTC.
  assert.equal(result.toISOString(), '2026-04-30T04:00:00.000Z')

  // Високосный февраль 2028: 29 февраля.
  const leap = computeNextReminderAt(
    {
      reminder_enabled: true,
      reminder_frequency: 'monthly',
      reminder_day_of_month: 31,
      reminder_time: '10:00',
    },
    new Date('2028-02-10T06:00:00Z'),
  )
  assert.ok(leap)
  assert.equal(leap.toISOString(), '2028-02-29T04:00:00.000Z')
})

test('computeNextReminderAt: выключенные напоминания дают null', () => {
  assert.equal(
    computeNextReminderAt(
      { reminder_enabled: false, reminder_frequency: 'daily', reminder_time: '20:00' },
      new Date('2026-12-17T10:00:00Z'),
    ),
    null,
  )
})
