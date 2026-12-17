/**
 * Regex-парсер push-уведомлений банков КР: Bakai, MBANK, OptimaBank, Simbank.
 *
 * Модуль не использует Deno API, поэтому его можно проверять обычным Node.
 * На вход принимает уже собранный текст уведомления (title + body или raw_text).
 *
 * Строгий порядок:
 * 1. Отказ банка (RU/EN) — status='declined', мерчант не извлекается.
 * 2. Явный знак/эмодзи и явные доходы/пополнения (выше QR/Pay/dt).
 * 3. Служебные «пополнения» (телефон, QR-оплата) и расходы.
 * 4. Fallback — расход.
 */

export type BankId = 'mbank' | 'bakai' | 'optima' | 'simbank'
export type BankTransactionType = 'income' | 'expense'
export type BankTransactionStatus = 'posted' | 'declined'

export interface ParsedBankNotification {
  bank: BankId | null
  type: BankTransactionType
  status: BankTransactionStatus
  declined: boolean
  amount: number
  merchantName: string | null
  balance: number | null
  cardMask: string | null
  occurredAt: string | null
}

const MAX_MERCHANT_LENGTH = 200

const BANK_SIGNATURES: ReadonlyArray<{ bank: BankId; pattern: RegExp }> = [
  {
    bank: 'simbank',
    pattern:
      /(?:^|[^\p{L}\p{N}])(?:sim\s*bank|simba|сим\s*банк|симба)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    bank: 'mbank',
    pattern:
      /(?:^|[^\p{L}\p{N}])(?:mbank|m[-\s]*bank|м\s*-?\s*банк|maanavan)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    bank: 'bakai',
    pattern:
      /(?:^|[^\p{L}\p{N}])(?:bakai(?:\s*bank)?|бакай(?:\s*банк)?)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    bank: 'optima',
    pattern:
      /(?:^|[^\p{L}\p{N}])(?:optima(?:\s*bank)?|оптима(?:\s*банк)?)(?=$|[^\p{L}\p{N}])/iu,
  },
]

/** Определяет банк по названию приложения или по сигнатурам в тексте. */
export function detectBank(value?: string | null): BankId | null {
  const text = value?.trim()
  if (!text) {
    return null
  }

  for (const signature of BANK_SIGNATURES) {
    if (signature.pattern.test(text)) {
      return signature.bank
    }
  }

  return null
}

// Сумма с валютой: «1 234,56 KGS», «450 сом», «сом 450».
const MONEY_NUMBER_SOURCE =
  String.raw`[+\-−]?(?:\d{1,3}(?:[ \u00A0\u202F'.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`

// Сумма без валюты, но с десятичной частью или разрядами: «250.00», «1 250».
const STRICT_MONEY_NUMBER_SOURCE =
  String.raw`[+\-−]?(?:\d{1,3}(?:[ \u00A0\u202F']\d{3})+(?:[.,]\d{1,2})?|\d+[.,]\d{1,2})`

const MONEY_SUFFIX_RE = new RegExp(
  String.raw`(${MONEY_NUMBER_SOURCE})\s*(?:kgs|kgz|сом(?:ов|а)?)(?![\p{L}\p{N}])`,
  'giu',
)

const MONEY_PREFIX_RE = new RegExp(
  String.raw`(?:kgs|kgz|сом(?:ов|а)?)\s*(${MONEY_NUMBER_SOURCE})(?![\p{L}\p{N}])`,
  'giu',
)

const BALANCE_RE = new RegExp(
  String.raw`(?:баланс(?:\s+(?:после\s+операции|карты))?|остаток(?:\s+(?:на\s+счет[еу]|средств))?|доступн(?:ый|о)(?:\s+(?:остаток|к\s+использованию|баланс))?|balance(?:\s+after\s+transaction)?|available(?:\s+balance)?)[^\d\n+\-−]{0,30}(${MONEY_NUMBER_SOURCE})`,
  'iu',
)

const LABELED_AMOUNT_RE = new RegExp(
  String.raw`(?:сумма(?:\s+операции)?|amount)\s*[:\-—–]?\s*(${STRICT_MONEY_NUMBER_SOURCE})(?![\p{L}\p{N}])`,
  'iu',
)

const ACTION_AMOUNT_RE = new RegExp(
  String.raw`(?:списание|списано|оплата|оплачено|покупка|перевод|зачисление|пополнение|снятие|платеж|платёж)\s*[:\-—–]?\s*(${STRICT_MONEY_NUMBER_SOURCE})(?![\p{L}\p{N}])`,
  'iu',
)

const ACTION_CONTEXT_RE =
  /(?:списан|оплат|покуп|перевод|перевел|зачисл|пополн|снят|платеж|платёж|поступл|расход|приход|amount|сумма|payment|purchase|transfer|deposit|withdrawal)/iu

const FEE_CONTEXT_RE = /(?:комисси|сбор|fee)/iu

/** Явные отказы банка (RU + EN). Проверяются самым первым правилом. */
const DECLINED_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:отклонен[а-яё]*|отклонён[а-яё]*|отказ(?:ан[а-яё]*|ано)?|отказан[а-яё]*)(?![\p{L}\p{N}])/iu,
  /недостаточно\s+средств/iu,
  /(?:операция|платеж|платёж|покупка|перевод|списание|зачисление|транзакция)[^.!?\n]{0,48}не\s+(?:прошл[а-яё]*|выполнен[а-яё]*|завершен[а-яё]*|завершён[а-яё]*|удал[а-яё]*|успешн[а-яё]*)/iu,
  /(?<![\p{L}\p{N}])не\s+(?:прошл[а-яё]*|выполнен[а-яё]*|завершен[а-яё]*|завершён[а-яё]*|удал[а-яё]*)(?![\p{L}\p{N}])/iu,
  /(?:превышен\s+лимит|лимит\s+превышен|недостаточно\s+денег)/iu,
  /(?<![\p{L}\p{N}])(?:declined|denied|rejected|failed|unsuccessful|insufficient\s+funds|not\s+enough\s+(?:funds|money)|transaction\s+(?:failed|declined|rejected|denied)|payment\s+(?:failed|declined|rejected|denied)|card\s+declined)(?![\p{L}\p{N}])/iu,
]

/** Проверяет, является ли уведомление отказом банка в проведении операции. */
export function isDeclinedBankNotification(text: string): boolean {
  const normalized = text.replace(/ё/g, 'е')
  return DECLINED_PATTERNS.some((pattern) => pattern.test(normalized))
}

const FULL_CARD_MASK_RE = /(?<!\d)(\d{4})\s*[*•xX]{2,6}\s*(\d{4})(?!\d)/gu
const SHORT_CARD_MASK_RE = /(?<![\d*•xX])(\*{1,4}|•{1,4}|x{2,4}|X{2,4})\s*(\d{4})(?!\d)/gu

/**
 * Достаёт маску карты из текста: «4714***2633», «*2633», «**1234».
 * Возвращает null, если маски в тексте нет.
 */
export function extractCardMask(text: string): string | null {
  const candidates: Array<{ index: number; length: number; value: string }> = []

  for (const match of text.matchAll(FULL_CARD_MASK_RE)) {
    const first = match[1]
    const last = match[2]
    if (!first || !last) {
      continue
    }
    candidates.push({
      index: match.index ?? 0,
      length: match[0].length,
      value: `${first}***${last}`,
    })
  }

  for (const match of text.matchAll(SHORT_CARD_MASK_RE)) {
    const stars = match[1]
    const last = match[2]
    if (!stars || !last) {
      continue
    }
    candidates.push({
      index: match.index ?? 0,
      length: match[0].length,
      value: `${'*'.repeat(stars.length)}${last}`,
    })
  }

  if (candidates.length === 0) {
    return null
  }

  candidates.sort((a, b) => a.index - b.index || b.length - a.length)
  return candidates[0]?.value ?? null
}

const PUSH_DATETIME_RE =
  /(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/u

/**
 * Достаёт дату/время операции из текста пуша (`17.12.26 21:14`) и переводит
 * из Asia/Bishkek (UTC+6, без перехода на летнее время) в ISO UTC.
 */
export function extractPushOccurredAt(text: string): string | null {
  const match = PUSH_DATETIME_RE.exec(text)
  if (!match) {
    return null
  }
  const day = Number(match[1])
  const month = Number(match[2])
  const rawYear = Number(match[3])
  const year = match[3]?.length === 2 ? 2000 + rawYear : rawYear
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0

  if (
    !Number.isInteger(year) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - 6 * 60 * 60 * 1000
  const date = new Date(utcMs)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  const local = new Date(utcMs + 6 * 60 * 60 * 1000)
  if (
    local.getUTCFullYear() !== year ||
    local.getUTCMonth() !== month - 1 ||
    local.getUTCDate() !== day
  ) {
    return null
  }
  return date.toISOString()
}

/** Строгие сигнатуры дохода. Проверяются после знака/эмодзи и служебных пополнений. */
const INCOME_SIGNATURE_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:top[-\s]?up|topup|cash[-\s]?in|cashin|deposit|incoming|received|credit(?!\s+card)|salary|cashback|refund|reversal|p2p\s*in|transfer\s+from|credited|income)(?![\p{L}\p{N}])/iu,
  /пополнени/iu,
  /зачислени/iu,
  /поступлени/iu,
  /вам\s+перевели/iu,
  /перевод[^.!?\n]{0,80}(?<![\p{L}\p{N}])от(?![\p{L}\p{N}])/iu,
  /входящ/iu,
  /возврат/iu,
  /отмен[аы]\s+операции/iu,
  /к[эе]шб[эе]к/iu,
  /начислен/iu,
  /зарплат/iu,
  /внесени/iu,
  /приход/iu,
  /получен/iu,
]

/** Строгие сигнатуры расхода. */
const EXPENSE_SIGNATURE_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:purchase|payment|withdrawal|cash[-\s]?out|debit|paid|spend|spending|outgoing|transfer\s+to|pos|atm|qr\s*pay|mb\s+qr\s+pay)(?![\p{L}\p{N}])/iu,
  /оплат/iu,
  /покупк/iu,
  /списан/iu,
  /сняти/iu,
  /успешн[а-я]*\s+платеж/iu,
  /перевод\s+на/iu,
  /перевод[^.!?\n]{0,40}qr/iu,
  /исходящ/iu,
  /платеж/iu,
  /выдач[аи]\s+наличн/iu,
  /выплат/iu,
]

/**
 * «Пополнение» в банковских push-ах часто означает оплату услуги:
 * пополнение телефона, QR-платёж, оператор связи. Такие операции — расход.
 * «Успешное пополнение счета» — это доход: раньше общий шаблон
 * `/успешн... пополнени/` ошибочно относил его к служебным пополнениям.
 */
const PHONE_SERVICE_TOP_UP_PATTERNS: readonly RegExp[] = [
  /пополнени[^.!?\n]{0,60}(?:баланс[а-я]*\s+)?(?:телефон|номер)|(?:телефон|номер)[^.!?\n]{0,60}пополнени/iu,
  /пополнени[^.!?\n]{0,60}(?:megacom|beeline|мобильн|интернет|коммунал)/iu,
  /(?:megacom|beeline|мобильн|интернет|коммунал)[^.!?\n]{0,60}пополнени/iu,
  /\+996/iu,
]

const SERVICE_TOP_UP_PATTERNS: readonly RegExp[] = [
  /пополнени[^.!?\n]{0,60}оплат|оплат[а-я]*[^.!?\n]{0,60}пополнени/iu,
  /пополнени[^.!?\n]{0,24}по\s+qr|(?:оплата|платеж|платёж)[^.!?\n]{0,24}по\s+qr/iu,
]

/** Явные пополнения счёта/баланса: имеют приоритет над QR/Pay/dt/MB. */
const EXPLICIT_TOP_UP_PATTERNS: readonly RegExp[] = [
  /пополнени[ея]\s+сч[её]та/iu,
  /успешн[а-я]*\s+пополнени[ея]/iu,
  /зачислени/iu,
  /(?<![\p{L}\p{N}])(?:top[-\s]?up|topup|deposit)(?![\p{L}\p{N}])/iu,
]

const MERCHANT_LABEL_PATTERNS: readonly RegExp[] = [
  /(?:мерчант|магазин|торговая\s+точка|торговой\s+точке|точка\s+обслуживания|место\s+покупки|место|получатель|получателя|отправитель|отправителя|контрагент|назначение(?:\s+платежа)?|описание(?:\s+операции)?|комментарий|кому|от\s+кого|фио|merchant|shop|store|payee|recipient|sender|description|comment)\s*[:\-—–]?\s*([^\n\r;]{2,120})/iu,
  /(?:^|\n)\s*(?:от|from)\s*[:\-—–]\s*([^\n\r;]{2,120})/iu,
  /(?:перевод|перевели|переведено|отправлено|получено|зачисление|пополнение|возврат)\s+(?:от|для|пользователю|получателю|отправителю)\s+([^\n\r;]{2,120})/iu,
  /["«„“]([^"»“”\n\r]{2,80})["»“”]/u,
]

const MERCHANT_ACTION_PATTERNS: readonly RegExp[] = [
  /(?:purchase|payment|paid|spend|transfer|top[-\s]?up|topup|cash[-\s]?in|cashin|deposit|withdrawal)[^\S\n]*[:\-—–]?[^\S\n]*(?:to|at|for|from)?[^\S\n]*([^\n\r;]{2,120})/iu,
  /(?:оплата|оплачено|оплатили|покупка|купили|платеж|платёж|списание|списали|перевод|перевели|зачисление|зачислили|пополнение|пополнили|снятие|сняли|поступление|получили|отправили)[^\S\n]+(?:(?:в|во|на|у|для|от|из|через|по|к|ко|пользователю|получателю|отправителю)(?![\p{L}\p{N}])[^\S\n]*)?([^\n\r;]{2,120})/iu,
  /(?:в|во|на|у)\s+([A-ZА-ЯЁ«"][^\n\r;]{1,80})/iu,
]

const BANK_MERCHANT_PATTERNS: Record<BankId, readonly RegExp[]> = {
  mbank: [
    /(?:получатель|отправитель|кому|от\s+кого|от)\s*[:\-—–]\s*([^\n\r;]{2,120})/iu,
  ],
  bakai: [
    /(?:мерчант|торговая\s+точка|место\s+покупки|магазин)\s*[:\-—–]?\s*([^\n\r;]{2,120})/iu,
  ],
  optima: [
    /(?:место|описание|назначение(?:\s+платежа)?)\s*[:\-—–]?\s*([^\n\r;]{2,120})/iu,
  ],
  simbank: [
    /(?:пользовател[ья]|получател[ья]|отправител[ья])\s*[:\-—–]?\s*([^\n\r;]{2,120})/iu,
  ],
}

const MERCHANT_TECH_WORDS = new Set([
  'top',
  'up',
  'topup',
  'cash',
  'in',
  'cashin',
  'purchase',
  'payment',
  'pay',
  'paid',
  'spend',
  'transfer',
  'deposit',
  'withdrawal',
  'debit',
  'credit',
  'incoming',
  'received',
  'refund',
  'reversal',
  'cashback',
  'outgoing',
  'pos',
  'atm',
  'card',
  'cards',
  'qr',
  'qrpay',
  'mb',
  'dt',
  'mbank',
  'bakai',
  'optima',
  'simbank',
  'simba',
  'declined',
  'denied',
  'rejected',
  'failed',
  'unsuccessful',
  'transaction',
  'успешное',
  'успешный',
  'успешная',
  'успешно',
  'успешные',
  'to',
  'from',
  'at',
  'for',
  'by',
  'оплата',
  'оплачено',
  'оплатили',
  'покупка',
  'купили',
  'платеж',
  'платёж',
  'списание',
  'списали',
  'перевод',
  'перевели',
  'зачисление',
  'зачислили',
  'пополнение',
  'пополнили',
  'снятие',
  'сняли',
  'поступление',
  'получили',
  'отправили',
  'расход',
  'приход',
  'доход',
  'дебет',
  'кредит',
  'баланс',
  'остаток',
  'доступно',
  'доступный',
  'карта',
  'карты',
  'карте',
  'счет',
  'счёт',
  'счета',
  'счёта',
  'операция',
  'операции',
  'транзакция',
  'уведомление',
  'sms',
  'push',
  'код',
  'otp',
  'дата',
  'время',
  'комиссия',
  'сумма',
  'kgs',
  'kgz',
  'сом',
  'сомов',
  'сома',
  'bank',
  'банк',
  'получатель',
  'получателя',
  'получателю',
  'отправитель',
  'отправителя',
  'отправителю',
  'мерчант',
  'магазин',
  'место',
  'назначение',
  'описание',
  'комментарий',
  'фио',
  'торговая',
  'точка',
  'обслуживания',
  'отклонено',
  'отклонен',
  'отклонена',
  'отклонён',
  'отменено',
  'в',
  'во',
  'на',
  'у',
  'для',
  'от',
  'из',
  'через',
  'по',
  'к',
  'ко',
  'кому',
  'кого',
  'за',
  'с',
  'со',
])

const MERCHANT_REJECT_RE =
  /(?<![\p{L}\p{N}])(?:баланс[а-я]*|остат[а-я]*|доступн[а-я]*|карт[а-я]*|счет[а-я]*|счёт[а-я]*|операци[а-я]*|транзакци[а-я]*|уведомлен[а-я]*|sms|push|otp|комисси[а-я]*|сумма|kgs|kgz|сом(?:ов|а)?|qr|qrpay|card|mbank|bakai|optima|simbank|simba|top[-\s]?up|topup|cash[-\s]?in|cashin|purchase|payment|transfer|успешн[а-я]*|отклон[а-я]*|declined|failed|rejected|недостаточно)(?![\p{L}\p{N}])/iu

interface MoneyMatch {
  value: number
  sign: '+' | '-' | ''
  index: number
  end: number
}

interface BalanceMatch {
  value: number | null
  index: number
  end: number
}

function parseAmountString(input: string): number {
  const cleaned = input.replace(/[\s\u00A0\u202F']/g, '')
  if (!cleaned) {
    return Number.NaN
  }

  const lastSeparator = Math.max(cleaned.lastIndexOf(','), cleaned.lastIndexOf('.'))
  if (lastSeparator < 0) {
    return Number(cleaned)
  }

  const fraction = cleaned.slice(lastSeparator + 1)
  if (/^\d{1,2}$/.test(fraction)) {
    const integerPart = cleaned.slice(0, lastSeparator).replace(/[.,]/g, '')
    return Number(`${integerPart}.${fraction}`)
  }

  return Number(cleaned.replace(/[.,]/g, ''))
}

function parseMoneyValue(raw: string): number | null {
  const normalized = raw.replace(/[−–—]/g, '-').trim()
  const sign = normalized.startsWith('-') ? -1 : 1
  const unsigned = normalized.replace(/^[+-]/, '')
  const value = parseAmountString(unsigned)
  if (!Number.isFinite(value)) {
    return null
  }
  return Math.round(value * sign * 100) / 100
}

function collectMoneyMatches(text: string): MoneyMatch[] {
  const results: MoneyMatch[] = []

  for (const pattern of [MONEY_SUFFIX_RE, MONEY_PREFIX_RE]) {
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) {
      const raw = match[1]
      if (!raw) {
        continue
      }

      const value = parseMoneyValue(raw)
      if (value === null || value === 0) {
        continue
      }

      const offset = match[0].indexOf(raw)
      const index = match.index + (offset >= 0 ? offset : 0)
      const end = index + raw.length
      if (results.some((item) => item.index === index && item.end === end)) {
        continue
      }

      const sign: MoneyMatch['sign'] = raw.startsWith('+')
        ? '+'
        : raw.startsWith('-') || raw.startsWith('−')
          ? '-'
          : ''

      results.push({ value: Math.abs(value), sign, index, end })
    }
  }

  return results.sort((a, b) => a.index - b.index)
}

function extractBalance(text: string): BalanceMatch | null {
  const match = BALANCE_RE.exec(text)
  if (!match) {
    return null
  }

  const raw = match[1]
  if (!raw) {
    return null
  }

  const value = parseMoneyValue(raw)
  const offset = match[0].lastIndexOf(raw)
  const amountIndex = match.index + (offset >= 0 ? offset : 0)

  return {
    value: value === null ? null : Math.round(value * 100) / 100,
    index: match.index,
    end: amountIndex + raw.length,
  }
}

function buildMoneyMatch(match: RegExpExecArray): MoneyMatch | null {
  const raw = match[1]
  if (!raw) {
    return null
  }

  const value = parseMoneyValue(raw)
  if (value === null || value === 0) {
    return null
  }

  const offset = match[0].indexOf(raw)
  const index = match.index + (offset >= 0 ? offset : 0)
  const sign: MoneyMatch['sign'] = raw.startsWith('+')
    ? '+'
    : raw.startsWith('-') || raw.startsWith('−')
      ? '-'
      : ''

  return {
    value: Math.abs(value),
    sign,
    index,
    end: index + raw.length,
  }
}

function pickTransactionAmount(text: string, balance: BalanceMatch | null): MoneyMatch | null {
  const matches = collectMoneyMatches(text).filter((match) => {
    if (!balance) {
      return true
    }
    return match.end <= balance.index || match.index >= balance.end
  })

  let best: MoneyMatch | null = null
  let bestScore = Number.NEGATIVE_INFINITY

  for (const match of matches) {
    const prefix = text.slice(Math.max(0, match.index - 56), match.index).toLowerCase()
    const suffix = text.slice(match.end, Math.min(text.length, match.end + 24)).toLowerCase()
    let score = 0

    if (ACTION_CONTEXT_RE.test(prefix)) {
      score += 3
    }
    if (ACTION_CONTEXT_RE.test(suffix)) {
      score += 1
    }
    if (FEE_CONTEXT_RE.test(prefix)) {
      score -= 5
    }
    if (match.sign) {
      score += 1
    }

    if (score > bestScore) {
      best = match
      bestScore = score
    }
  }

  if (best) {
    return best
  }

  for (const pattern of [LABELED_AMOUNT_RE, ACTION_AMOUNT_RE]) {
    const match = pattern.exec(text)
    if (!match) {
      continue
    }

    const result = buildMoneyMatch(match)
    if (result) {
      return result
    }
  }

  return null
}

function nearestEmojiIndex(text: string, emoji: string, amountIndex: number): number | null {
  let best: number | null = null
  let index = text.indexOf(emoji)
  while (index >= 0) {
    if (
      best === null ||
      Math.abs(index - amountIndex) < Math.abs(best - amountIndex)
    ) {
      best = index
    }
    index = text.indexOf(emoji, index + emoji.length)
  }
  return best
}

/** 🤑 рядом с суммой — доход, 💸 — расход. */
function detectEmojiType(text: string, amountIndex: number): BankTransactionType | null {
  const incomeIndex = nearestEmojiIndex(text, '🤑', amountIndex)
  const expenseIndex = nearestEmojiIndex(text, '💸', amountIndex)

  if (incomeIndex === null && expenseIndex === null) {
    return null
  }
  if (incomeIndex === null) {
    return 'expense'
  }
  if (expenseIndex === null) {
    return 'income'
  }

  return Math.abs(incomeIndex - amountIndex) <= Math.abs(expenseIndex - amountIndex)
    ? 'income'
    : 'expense'
}

function isPhoneServiceTopUp(normalized: string): boolean {
  if (!normalized.includes('пополнени')) {
    return false
  }
  return PHONE_SERVICE_TOP_UP_PATTERNS.some((pattern) => pattern.test(normalized))
}

function isServiceTopUp(normalized: string): boolean {
  if (!normalized.includes('пополнени')) {
    return false
  }
  return SERVICE_TOP_UP_PATTERNS.some((pattern) => pattern.test(normalized))
}

/**
 * Приоритет классификации:
 * 1. явный знак суммы или эмодзи;
 * 2. служебное «пополнение» (телефон, QR-оплата, оператор) — расход;
 * 3. явные сигнатуры дохода/пополнения;
 * 4. строгие сигнатуры расхода;
 * 5. fallback — расход.
 */
function detectTransactionType(text: string, amount: MoneyMatch): BankTransactionType {
  if (amount.sign === '+') {
    return 'income'
  }
  if (amount.sign === '-') {
    return 'expense'
  }

  const normalized = text.toLowerCase().replace(/ё/g, 'е')

  const emojiType = detectEmojiType(text, amount.index)
  if (emojiType) {
    return emojiType
  }

  if (isPhoneServiceTopUp(normalized)) {
    return 'expense'
  }

  if (EXPLICIT_TOP_UP_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return 'income'
  }

  if (isServiceTopUp(normalized)) {
    return 'expense'
  }

  if (INCOME_SIGNATURE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return 'income'
  }

  if (EXPENSE_SIGNATURE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return 'expense'
  }

  return 'expense'
}

function isTechOnly(value: string): boolean {
  const words = value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

  if (words.length === 0) {
    return true
  }

  return words.every((word) => MERCHANT_TECH_WORDS.has(word) || /^\d+$/.test(word))
}

function cleanMerchantCandidate(
  raw: string,
  options: { stripAction?: boolean } = {},
): string | null {
  let text = raw
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // Всё, что идёт после баланса/остатка, уже не относится к мерчанту.
  // Границы слов — Unicode-классы: ASCII `\b` не работает перед кириллицей.
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:баланс[а-я]*|остат[а-я]*|доступн[а-я]*|balance|available)(?![\p{L}\p{N}])[\s\S]*$/iu,
    '',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:назначение|описание|комментарий|мерчант|получатель|отправитель|кому|от\s+кого|merchant|description|comment|recipient|sender)(?![\p{L}\p{N}])\s*[:\-—–][\s\S]*$/iu,
    '',
  )

  // Маски карт и служебные платёжные ярлыки не должны попадать в мерчанта.
  text = text.replace(/(?<!\d)\d{4}\s*[*•xX]{2,6}\s*\d{4}(?!\d)/gu, ' ')
  text = text.replace(/(?<![\d*•xX])(?:\*{1,4}|•{1,4})\s*\d{4}(?!\d)/gu, ' ')
  text = text.replace(/[*•]+/g, ' ')
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:у?спешн[а-яё]*\s+)?платеж(?![\p{L}\p{N}])/giu,
    ' ',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:у?спешн[а-яё]*\s+)?(?:у?спешн[а-яё]*\s+)?пополнение\s+сч[её]та(?![\p{L}\p{N}])/giu,
    ' ',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])у?спешн[а-яё]*\s+пополнение(?![\p{L}\p{N}])/giu,
    ' ',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:mb\s+)?qr\s+pay(?:\s+dt)?(?![\p{L}\p{N}])/giu,
    ' ',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])mb\s+mbank(?![\p{L}\p{N}])/giu,
    ' ',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:отклонен[а-я]*|отклонён[а-я]*|отказ[а-я]*|declined|denied|rejected|failed|unsuccessful)(?![\p{L}\p{N}])/giu,
    ' ',
  )

  text = text.replace(MONEY_SUFFIX_RE, ' ')
  text = text.replace(MONEY_PREFIX_RE, ' ')
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:kgs|kgz|kg|сом(?:ов|а)?)(?![\p{L}\p{N}])/giu,
    ' ',
  )
  text = text.replace(
    /(?<![\p{L}\p{N}])(?:card|карта|карты|карте|счет|счёт|счета|счёта)(?![\p{L}\p{N}])\s*[*•xX№:\d -]{0,24}/giu,
    ' ',
  )
  text = text.replace(/(?:\*|•{2,}|x{2,}|X{2,}|№)\s*\d{3,4}(?!\d)/gu, ' ')
  text = text.replace(/\b\d{4,}\b/g, ' ')
  text = text.replace(
    /(?<!\d)\d{1,2}[./-]\d{1,2}[./-]\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?(?!\d)/gu,
    ' ',
  )
  text = text.replace(/(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)/gu, ' ')
  text = text.replace(/\+?\d[\d\s()-]{7,}\d/g, ' ')
  text = text.replace(
    /(?:mbank|bakai(?:\s*bank)?|optima(?:\s*bank)?|sim\s*bank|simba|м\s*-?\s*банк|бакай(?:\s*банк)?|оптима(?:\s*банк)?|сим\s*банк|симба)/giu,
    ' ',
  )
  text = text.replace(/(?<![\p{L}\p{N}])mb(?![\p{L}\p{N}])/giu, ' ')

  const stripLeadingNoise = (value: string): string => {
    let next = value
    for (let pass = 0; pass < 3; pass += 1) {
      const before = next
      next = next.replace(/^[\s:;,.!?—–\-–—«»"'/]+/u, '')
      next = next.replace(/^(?:в|во|на|у|для|от|из|через|по|к|ко|to|from|at|for|by)\s+/iu, '')
      next = next.replace(
        /^(?:магазин(?:е|а|у)?|мерчант|торговая\s+точка|торговой\s+точке|место\s+покупки|получател[ья]|получателю|отправител[ья]|отправителю|пользовател[ья]|пользователю|контрагент|фио|merchant|shop|store|payee|recipient|sender)\s*[:—–-]?\s*/iu,
        '',
      )
      next = next.replace(
        /^(?:успешн[а-я]*\s+)?(?:операция|операции|плат[её]ж|платежи|пополнение|пополнения|зачисление|оплата|оплачено|покупка|списание|перевод|снятие|поступление|purchase|payment|transfer|top[-\s]?up|topup|cash[-\s]?in|cashin|deposit|withdrawal|paid)(?![\p{L}\p{N}])[\s:.,\-–—]*/iu,
        '',
      )
      if (next === before) {
        break
      }
    }
    return next
  }

  text = stripLeadingNoise(text)

  if (options.stripAction !== false) {
    text = text.replace(
      /^(?:успешн[а-я]*\s+)?(?:оплата|оплачено|оплатили|покупка|купили|плат[её]ж|списание|списали|перевод|перевели|зачисление|зачислили|пополнение|пополнили|снятие|сняли|поступление|получили|отправили|purchase|payment|transfer|top[-\s]?up|topup|cash[-\s]?in|cashin|deposit|withdrawal|paid)(?![\p{L}\p{N}])[\s:.,\-–—]*/iu,
      '',
    )
    text = text.replace(
      /\s+(?:оплат[а-я]*|покупк[а-я]*|списан[а-я]*|перевод[а-я]*|плат[её]ж[а-я]*|зачислен[а-я]*|пополнен[а-я]*|purchase|payment|transfer|top[-\s]?up|topup|cash[-\s]?in|cashin)\s*$/iu,
      '',
    )
    text = stripLeadingNoise(text)
  }

  text = text.replace(/\s*,\s*/g, ', ')
  text = text.replace(/(?:,\s*)+/g, ', ')
  text = text.replace(/^[\s:;,.!?—–\-–—«»"']+/u, '')
  text = text.replace(/[\s:;,.!?—–\-–—«»"']+$/u, '')
  text = text.replace(/(?:^|\s),+(\s|$)/g, ' ')
  text = text.replace(/\s+/g, ' ').trim()

  if (text.length < 2 || !/\p{L}{2}/u.test(text)) {
    return null
  }
  if (MERCHANT_REJECT_RE.test(text)) {
    return null
  }
  if (isTechOnly(text)) {
    return null
  }

  return text.length > MAX_MERCHANT_LENGTH
    ? text.slice(0, MAX_MERCHANT_LENGTH).trim()
    : text
}

function extractMerchantFromContext(
  text: string,
  amount: MoneyMatch,
  balance: BalanceMatch | null,
): string[] {
  const prefixStart = Math.max(0, amount.index - 160)
  let prefix = text.slice(prefixStart, amount.index)
  if (balance && balance.end <= amount.index && balance.end > prefixStart) {
    prefix = text.slice(balance.end, amount.index)
  }

  const suffixEnd = Math.min(text.length, amount.end + 160)
  let suffix = text.slice(amount.end, suffixEnd)
  if (balance && balance.index >= amount.end && balance.index < suffixEnd) {
    suffix = text.slice(amount.end, balance.index)
  }

  return [prefix, suffix]
}

function extractMerchantName(
  text: string,
  amount: MoneyMatch,
  balance: BalanceMatch | null,
  bank: BankId | null,
): string | null {
  const bankPatterns = bank ? BANK_MERCHANT_PATTERNS[bank] : []

  for (const pattern of [...bankPatterns, ...MERCHANT_LABEL_PATTERNS]) {
    const match = pattern.exec(text)
    if (!match?.[1]) {
      continue
    }

    const cleaned = cleanMerchantCandidate(match[1], { stripAction: false })
    if (cleaned) {
      return cleaned
    }
  }

  for (const pattern of MERCHANT_ACTION_PATTERNS) {
    const match = pattern.exec(text)
    if (!match?.[1]) {
      continue
    }

    const cleaned = cleanMerchantCandidate(match[1], { stripAction: true })
    if (cleaned) {
      return cleaned
    }
  }

  for (const candidate of extractMerchantFromContext(text, amount, balance)) {
    const cleaned = cleanMerchantCandidate(candidate, { stripAction: true })
    if (cleaned) {
      return cleaned
    }
  }

  return null
}

/**
 * Разбирает текст уведомления банка.
 * Возвращает null, если не удалось найти сумму операции.
 */
export function parseBankNotification(
  rawText: string,
  bank: BankId | null = null,
): ParsedBankNotification | null {
  const text = rawText.replace(/\r\n?/g, '\n').trim()
  if (!text) {
    return null
  }

  const detectedBank = bank ?? detectBank(text)
  const balance = extractBalance(text)
  const amount = pickTransactionAmount(text, balance)
  if (!amount) {
    return null
  }

  const declined = isDeclinedBankNotification(text)
  const type = detectTransactionType(text, amount)
  const cardMask = extractCardMask(text)

  return {
    bank: detectedBank,
    type,
    status: declined ? 'declined' : 'posted',
    declined,
    amount: Math.abs(amount.value),
    merchantName: declined ? null : extractMerchantName(text, amount, balance, detectedBank),
    balance: balance?.value ?? null,
    cardMask,
    occurredAt: extractPushOccurredAt(text),
  }
}
