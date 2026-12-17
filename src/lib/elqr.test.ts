import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildSavingsTopupPayload,
  parseSavingsQrLink,
  type SavingsTopupPayloadInput,
} from './elqr.ts'

const BAKAI_STATIC_PAYLOAD =
  '00020101021132460011qr.bakai.kg010131016124207015655478813021233120008BAKAIAPP5204653853034175912Zhediger%20ZH.63040f12'

const BAKAI_AMOUNT_PREFIX =
  '00020101021232460011qr.bakai.kg010131016124207015655478813021233120008BAKAIAPP5204653853034175912Zhediger%20ZH.5405100006304'

function assertSameLink(actual: string, expected: string): void {
  assert.equal(actual.slice(0, -4), expected.slice(0, -4))
  assert.equal(actual.slice(-4).toLowerCase(), expected.slice(-4).toLowerCase())
}

const staticInput: SavingsTopupPayloadInput = {
  storageBank: 'bakai',
  topupBank: 'mbank',
  accountNumber: '1242070156554788',
  recipientName: 'Zhediger ZH.',
  amount: 0,
}

test('Контрольная строка без суммы: mbank-префикс и checksum 0f12', async () => {
  const link = await buildSavingsTopupPayload(staticInput)
  assertSameLink(link, `https://app.mbank.kg/qr/#${BAKAI_STATIC_PAYLOAD}`)
})

test('Контрольная строка без суммы: другой topupBank ведёт на pay.payqr.kg', async () => {
  const optimaLink = await buildSavingsTopupPayload({ ...staticInput, topupBank: 'optima' })
  assertSameLink(optimaLink, `https://pay.payqr.kg/#${BAKAI_STATIC_PAYLOAD}`)

  const { amount: _amount, ...withoutAmount } = staticInput
  const otherLink = await buildSavingsTopupPayload({ ...withoutAmount, topupBank: 'other' })
  assertSameLink(otherLink, `https://pay.payqr.kg/#${BAKAI_STATIC_PAYLOAD}`)

  const parsed = parseSavingsQrLink(optimaLink)
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.accountNumber, '1242070156554788')
  assert.equal(parsed.recipientName, 'Zhediger ZH.')
})

test('Bakai-префикс выбирается по topupBank, а TLV — по storageBank', async () => {
  const link = await buildSavingsTopupPayload({
    storageBank: 'mbank',
    topupBank: 'bakai',
    accountNumber: '9965509977091234',
    recipientName: 'Айбек Асанов',
    amount: 1500.5,
  })
  assert.ok(link.startsWith('https://bakai.app#'))
  const parsed = parseSavingsQrLink(link)
  assert.ok(parsed)
  assert.equal(parsed.bank, 'mbank')
  assert.equal(parsed.accountNumber, '9965509977091234')
  assert.equal(parsed.recipientName, 'Айбек Асанов')
})

test('MBANK: префикс app.mbank.kg/qr/# и пересчёт суммы с тегом 54', async () => {
  const link = await buildSavingsTopupPayload({ ...staticInput, amount: 10000 })
  const expectedHead = `https://app.mbank.kg/qr/#${BAKAI_AMOUNT_PREFIX}`
  assert.equal(link.slice(0, expectedHead.length), expectedHead)
  const checksum = link.slice(-4)
  assert.match(checksum, /^[0-9A-F]{4}$/)
  assert.equal(checksum, '6504')
  assert.notEqual(link.slice(0, -4), `https://app.mbank.kg/qr/#${BAKAI_STATIC_PAYLOAD}`.slice(0, -4))

  const parsed = parseSavingsQrLink(link)
  assert.ok(parsed)
  assert.equal(parsed.bank, 'bakai')
  assert.equal(parsed.accountNumber, '1242070156554788')
  assert.equal(parsed.recipientName, 'Zhediger ZH.')
})

test('Другие банки пополнения используют pay.payqr.kg/#', async () => {
  for (const topupBank of ['optima', 'simbank', 'demir', 'other']) {
    const link = await buildSavingsTopupPayload({ ...staticInput, topupBank })
    assert.ok(
      link.startsWith('https://pay.payqr.kg/#'),
      `Для ${topupBank} ожидался pay.payqr.kg: ${link.slice(0, 40)}`,
    )
    const parsed = parseSavingsQrLink(link)
    assert.ok(parsed)
    assert.equal(parsed.bank, 'bakai')
  }
})

test('Парсер разбирает все три префикса', async () => {
  const mbankLink = await buildSavingsTopupPayload(staticInput)
  const bakaiLink = await buildSavingsTopupPayload({
    ...staticInput,
    storageBank: 'mbank',
    topupBank: 'bakai',
    amount: 0,
  })
  const payQrLink = await buildSavingsTopupPayload({ ...staticInput, topupBank: 'optima' })

  assert.equal(parseSavingsQrLink(mbankLink)?.bank, 'bakai')
  assert.equal(parseSavingsQrLink(bakaiLink)?.bank, 'mbank')
  assert.equal(parseSavingsQrLink(payQrLink)?.bank, 'bakai')
})

test('Запрет пополнения между счетами одного банка', async () => {
  await assert.rejects(
    buildSavingsTopupPayload({ ...staticInput, storageBank: 'bakai', topupBank: 'bakai' }),
    /одного банка|том же банке/i,
  )
  await assert.rejects(
    buildSavingsTopupPayload({ ...staticInput, storageBank: 'mbank', topupBank: 'mbank' }),
    /одного банка|том же банке/i,
  )
})

test('Парсер отклоняет чужие домены и некорректные ссылки', () => {
  assert.equal(parseSavingsQrLink('https://example.com/#000201'), null)
  assert.equal(parseSavingsQrLink('not a link'), null)
  assert.equal(parseSavingsQrLink('https://bakai.app#'), null)
  assert.equal(parseSavingsQrLink('https://bakai.app#broken'), null)
  assert.equal(parseSavingsQrLink('https://pay.payqr.kg/#'), null)
  assert.equal(parseSavingsQrLink('https://pay.payqr.kg/#broken'), null)
})

test('Сборка проверяет 16-значный счёт и имя получателя', async () => {
  await assert.rejects(
    buildSavingsTopupPayload({ ...staticInput, accountNumber: '123456' }),
    /16 цифр/,
  )
  await assert.rejects(
    buildSavingsTopupPayload({ ...staticInput, recipientName: '   ' }),
    /имя получателя/i,
  )
})
