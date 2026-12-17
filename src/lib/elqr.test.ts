import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildSavingsTopupPayload,
  parseSavingsQrLink,
  type SavingsTopupPayloadInput,
} from './elqr.ts'

const BAKAI_CONTROL_PREFIX =
  'https://bakai.app#00020101021232460011qr.bakai.kg010131016124207015655478813021233120008BAKAIAPP5204653853034175912Zhediger%20ZH.5405100006304'

const baseInput: SavingsTopupPayloadInput = {
  storageBank: 'bakai',
  topupBank: 'mbank',
  accountNumber: '1242070156554788',
  recipientName: 'Zhediger ZH.',
  amount: 10000,
}

test('Bakai: контрольная строка пополнения на 10 000 сом', async () => {
  const link = await buildSavingsTopupPayload(baseInput)
  assert.ok(
    link.startsWith(BAKAI_CONTROL_PREFIX),
    `Неожиданное начало ссылки: ${link.slice(0, BAKAI_CONTROL_PREFIX.length)}`,
  )
  const checksum = link.slice(BAKAI_CONTROL_PREFIX.length)
  assert.match(checksum, /^[0-9A-F]{4}$/)
})

test('Парсер достаёт банк, 16-значный счёт и имя из Bakai-ссылки', async () => {
  const link = await buildSavingsTopupPayload(baseInput)
  const parsed = parseSavingsQrLink(link)
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.accountNumber, '1242070156554788')
  assert.equal(parsed.recipientName, 'Zhediger ZH.')
})

test('MBANK: сборка и разбор ссылки app.mbank.kg/qr/#', async () => {
  const link = await buildSavingsTopupPayload({
    storageBank: 'mbank',
    topupBank: 'bakai',
    accountNumber: '9965509977091234',
    recipientName: 'Айбек Асанов',
    amount: 1500.5,
  })
  assert.ok(link.startsWith('https://app.mbank.kg/qr/#'))
  const parsed = parseSavingsQrLink(link)
  assert.ok(parsed)
  assert.equal(parsed.bank, 'mbank')
  assert.equal(parsed.accountNumber, '9965509977091234')
  assert.equal(parsed.recipientName, 'Айбек Асанов')
})

test('Запрет пополнения между счетами одного банка', async () => {
  await assert.rejects(
    buildSavingsTopupPayload({ ...baseInput, storageBank: 'bakai', topupBank: 'bakai' }),
    /одного банка|том же банке/i,
  )
  await assert.rejects(
    buildSavingsTopupPayload({ ...baseInput, storageBank: 'mbank', topupBank: 'mbank' }),
    /одного банка|том же банке/i,
  )
})

test('Парсер отклоняет чужие домены и некорректные ссылки', () => {
  assert.equal(parseSavingsQrLink('https://example.com/#000201'), null)
  assert.equal(parseSavingsQrLink('not a link'), null)
  assert.equal(parseSavingsQrLink('https://bakai.app#'), null)
  assert.equal(parseSavingsQrLink('https://bakai.app#broken'), null)
})

test('Сборка проверяет 16-значный счёт и имя получателя', async () => {
  await assert.rejects(
    buildSavingsTopupPayload({ ...baseInput, accountNumber: '123456' }),
    /16 цифр/,
  )
  await assert.rejects(
    buildSavingsTopupPayload({ ...baseInput, recipientName: '   ' }),
    /имя получателя/i,
  )
})
