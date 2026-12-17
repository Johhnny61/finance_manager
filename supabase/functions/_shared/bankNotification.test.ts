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
