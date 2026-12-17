import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseBankNotification } from './bankNotification.ts'

test('MBANK: Top-up / Cash-in / Card — доход без мерчанта', () => {
  const parsed = parseBankNotification('Top-up: 10 KGS\nCash-in\nCard: *1871', 'mbank')
  assert.ok(parsed)
  assert.equal(parsed.bank, 'mbank')
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.amount, 10)
  assert.equal(parsed.merchantName, null)
})

test('MBANK: Purchase — расход, баланс не путается с суммой', () => {
  const parsed = parseBankNotification(
    'Purchase: 320 KGS\nCard: *1871\nBalance: 1 234 KGS',
    'mbank',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'mbank')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 320)
  assert.equal(parsed.balance, 1234)
  assert.equal(parsed.merchantName, null)
})

test('MBANK: Перевод/Purchase — расход без мерчанта', () => {
  const parsed = parseBankNotification('Перевод/Purchase 500 KGS\nCard: *1871')
  assert.ok(parsed)
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 500)
  assert.equal(parsed.merchantName, null)
})

test('MBANK: перевод от — доход', () => {
  const parsed = parseBankNotification('Перевод 700 KGS от Айбека\nMBANK')
  assert.ok(parsed)
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.amount, 700)
  assert.equal(parsed.merchantName, 'Айбека')
})

test('MBANK: получатель из перевода — мерчант для расхода', () => {
  const parsed = parseBankNotification('Перевод 500 KGS\nПолучатель: Айбек')
  assert.ok(parsed)
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.merchantName, 'Айбек')
})

test('Bakai: Успешный платеж — расход с мерчантом', () => {
  const parsed = parseBankNotification(
    'Bakai Bank\nУспешный платеж: 320 KGS\nМерчант: GLOBUS',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 320)
  assert.equal(parsed.merchantName, 'GLOBUS')
})

test('Bakai: Поступление — доход', () => {
  const parsed = parseBankNotification(
    'Bakai Bank\nПоступление: 1 500 KGS\nОт: Айбек',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.amount, 1500)
  assert.equal(parsed.merchantName, 'Айбек')
})

test('Bakai: Успешное пополнение баланса телефона — расход', () => {
  const parsed = parseBankNotification(
    'Bakai Bank\nУспешное пополнение баланса +996 555 123 456 на 100 KGS',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 100)
  assert.equal(parsed.merchantName, null)
})

test('Bakai: Пополнение по QR — расход без мерчанта', () => {
  const parsed = parseBankNotification('Bakai Bank\nПополнение по QR: 250 KGS')
  assert.ok(parsed)
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 250)
  assert.equal(parsed.merchantName, null)
})

test('Optima: Пополнение по QR — расход', () => {
  const parsed = parseBankNotification('Optima Bank\nПополнение по QR 250 KGS')
  assert.ok(parsed)
  assert.equal(parsed.bank, 'optima')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 250)
  assert.equal(parsed.merchantName, null)
})

test('Optima: Оплата — расход с местом purchase', () => {
  const parsed = parseBankNotification('Optima Bank\nОплата 320 KGS\nМесто: Народный')
  assert.ok(parsed)
  assert.equal(parsed.bank, 'optima')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 320)
  assert.equal(parsed.merchantName, 'Народный')
})

test('Simbank: 💸 — расход', () => {
  const parsed = parseBankNotification('Simbank\n💸 Оплата 320 KGS\nCard *1871')
  assert.ok(parsed)
  assert.equal(parsed.bank, 'simbank')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 320)
  assert.equal(parsed.merchantName, null)
})

test('Simbank: 🤑 — доход', () => {
  const parsed = parseBankNotification('Simbank\n🤑 Поступление 1 000 KGS\nОт: Айбек')
  assert.ok(parsed)
  assert.equal(parsed.bank, 'simbank')
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.amount, 1000)
  assert.equal(parsed.merchantName, 'Айбек')
})

test('Simbank: Purchase с мерчантом', () => {
  const parsed = parseBankNotification('Simbank\n💸 Purchase 320 KGS GLOBUS')
  assert.ok(parsed)
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.merchantName, 'GLOBUS')
})

test('Simbank: Top-up без эмодзи — доход', () => {
  const parsed = parseBankNotification('Simbank\nTop-up 10 KGS Cash-in')
  assert.ok(parsed)
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.merchantName, null)
})

test('Явный знак перед суммой важнее текста', () => {
  const plus = parseBankNotification('Purchase: +320 KGS')
  assert.ok(plus)
  assert.equal(plus.type, 'income')

  const minus = parseBankNotification('Top-up: -10 KGS')
  assert.ok(minus)
  assert.equal(minus.type, 'expense')
})

test('Дефис в Top-up/Cash-in не считается знаком минус', () => {
  const parsed = parseBankNotification('Top-up - 10 KGS\nCash-in')
  assert.ok(parsed)
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.amount, 10)
})

test('Без сигнатур банка: fallback и расход по умолчанию', () => {
  const parsed = parseBankNotification('Оплата 100 KGS')
  assert.ok(parsed)
  assert.equal(parsed.bank, null)
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.merchantName, null)
})

test('Технические слова не попадают в merchant_name', () => {
  for (const raw of [
    'MBANK\nTop-up: 10 KGS\nCash-in\nCard: *1871',
    'Bakai Bank\nPayment: 120 KGS\nTransfer: 0 KGS',
    'Optima Bank\nУспешная операция: 50 KGS\nОписание: Оплата',
  ]) {
    const parsed = parseBankNotification(raw)
    assert.ok(parsed)
    assert.equal(parsed.merchantName, null, raw)
  }
})

test('Отказ банка (RU): status declined, без мерчанта и без суммы в merchant_name', () => {
  for (const raw of [
    'MBANK\nОплата 320 KGS\nОтклонено: недостаточно средств\nКарта 4714***2633',
    'Bakai Bank\nПлатёж 150 KGS не выполнен\nНедостаточно средств на карте *1871',
    'Optima Bank\nОперация отклонена: 500 KGS\nМерчант: GLOBUS',
    'Simbank\nПокупка 260 KGS\nОтклонён банком',
  ]) {
    const parsed = parseBankNotification(raw)
    assert.ok(parsed, raw)
    assert.equal(parsed.type, 'expense', raw)
    assert.equal(parsed.status, 'declined', raw)
    assert.equal(parsed.declined, true, raw)
    assert.equal(parsed.merchantName, null, raw)
  }
})

test('Отказ банка (EN): declined/denied/failed/insufficient funds', () => {
  for (const raw of [
    'MBANK\nPayment declined: 320 KGS\nCard 4714***2633',
    'Bakai Bank\nTransaction failed: 150 KGS\nMerchant: GLOBUS',
    'Optima Bank\nPayment denied 500 KGS',
    'Simbank\nInsufficient funds for purchase 260 KGS',
  ]) {
    const parsed = parseBankNotification(raw)
    assert.ok(parsed, raw)
    assert.equal(parsed.status, 'declined', raw)
    assert.equal(parsed.declined, true, raw)
    assert.equal(parsed.merchantName, null, raw)
  }
})

test('Маска карты: 4714***2633, *2633, **1234', () => {
  const full = parseBankNotification('MBANK\nPurchase: 320 KGS\nCard: 4714***2633\nBalance: 1 234 KGS')
  assert.ok(full)
  assert.equal(full.cardMask, '4714***2633')
  assert.equal(full.balance, 1234)

  const short = parseBankNotification('Bakai Bank\nУспешный платеж: 100 KGS\nКарта *2633')
  assert.ok(short)
  assert.equal(short.cardMask, '*2633')

  const doubleStar = parseBankNotification('Simbank\n💸 Оплата 250 KGS\nCard **1234')
  assert.ok(doubleStar)
  assert.equal(doubleStar.cardMask, '**1234')
})

test('«MB QR Pay dt» в тексте пополнения — доход, а не расход', () => {
  const parsed = parseBankNotification(
    'MBANK\nПополнение: +10 сом\nДоступно: 10.00 KGS\nMB QR Pay dt\n4714***2633',
  )
  assert.ok(parsed)
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.amount, 10)
  assert.equal(parsed.cardMask, '4714***2633')
  assert.equal(parsed.balance, 10)
})

test('«MB QR Pay dt» без явного пополнения — расход', () => {
  const parsed = parseBankNotification('MBANK\nMB QR Pay dt: 120 KGS\nCard 4714***2633')
  assert.ok(parsed)
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.amount, 120)
})

test('Пуш пополнения копилки: +10 сом, Доступно 10.00 KGS, маска', () => {
  const parsed = parseBankNotification(
    'Bakai Bank\n+10 сом\nДоступно: 10.00 KGS\n4714***2633',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.status, 'posted')
  assert.equal(parsed.amount, 10)
  assert.equal(parsed.balance, 10)
  assert.equal(parsed.cardMask, '4714***2633')
})

test('Продовый Bakai: Пополнение счета — income, без мерчанта, occurredAt из пуша', () => {
  const parsed = parseBankNotification(
    'Пополнение счета\nУспешное пополнение счета 10.00 KGS, MB QR Pay dt, KG, 17.12.26 21:14, 4714***2633, Доступно: 20.00 KGS',
    'bakai',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.type, 'income')
  assert.equal(parsed.status, 'posted')
  assert.equal(parsed.amount, 10)
  assert.equal(parsed.balance, 20)
  assert.equal(parsed.cardMask, '4714***2633')
  assert.equal(parsed.merchantName, null)
  assert.equal(parsed.occurredAt, '2026-12-17T15:14:00.000Z')
})

test('Продовый MBANK QR: Purchase с QR — expense, 119.79, маска *1871', () => {
  const parsed = parseBankNotification(
    'Purchase : 10 KGS\nПеревод по QR\nCard : *1871\nAvailable balance: 119,79 KGS',
    'mbank',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'mbank')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.status, 'posted')
  assert.equal(parsed.amount, 10)
  assert.equal(parsed.balance, 119.79)
  assert.equal(parsed.cardMask, '*1871')
  assert.equal(parsed.merchantName, null)
  assert.equal(parsed.occurredAt, null)
})

test('Продовый старый «Успешный платеж»: merchantName=null', () => {
  const parsed = parseBankNotification(
    'Оплата\nУспешный платеж 1.00 KGS, MB Mbank, KG, 17.12.26 14:44, 4714***2633, Доступно: 0.00 KGS',
  )
  assert.ok(parsed)
  assert.equal(parsed.bank, 'mbank')
  assert.equal(parsed.type, 'expense')
  assert.equal(parsed.status, 'posted')
  assert.equal(parsed.amount, 1)
  assert.equal(parsed.balance, 0)
  assert.equal(parsed.cardMask, '4714***2633')
  assert.equal(parsed.merchantName, null)
  assert.equal(parsed.occurredAt, '2026-12-17T08:44:00.000Z')
})
