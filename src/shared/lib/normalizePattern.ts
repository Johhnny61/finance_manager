/**
 * Карта файла:
 * - normalizePattern — очищает описание операции до ключевой сути для «Умной памяти»
 * - patternMatches — сравнивает сохранённое правило с новым комментарием
 */

const TECH_PREFIX_RE = new RegExp(
  '^(?:' +
    '(?:перевод|перечисление|платеж|платёж|оплата|покупка|списание|зачисление|поступление|пополнение|снятие|операция|транзакция|чек)' +
    '(?:\\s+(?:по|через|с|со|на|за|в|во|от|из|для)(?![\\p{L}]))?' +
    '(?:\\s+(?:qr|куар)(?:\\s+код[а-я]*)?)?' +
    '(?:\\s+(?:карты|карте|счета|счёта))?' +
    '\\s*)+',
)

const QR_PREFIX_RE = /^(?:(?:qr|куар)(?:\s+код[а-я]*)?|(?:по|через)\s+(?:qr|куар)(?:\s+код[а-я]*)?)\s+/

const LEADING_PREPOSITION_RE = /^(?:в|во|на|за|из|от|до|по|с|со|для|у|к|ко|о|об)\s+/

const TRAILING_TECH_RE =
  /(?:\s+(?:перевод|перечисление|платеж|платёж|оплата|покупка|списание|операция|транзакция|чек))+$/

const DATE_WORD_RE =
  /(?<![\p{L}])(?:январ[а-я]*|феврал[а-я]*|март[а-я]*|апрел[а-я]*|ма[йя]|июн[а-я]*|июл[а-я]*|август[а-я]*|сентябр[а-я]*|октябр[а-я]*|ноябр[а-я]*|декабр[а-я]*|сегодня|вчера|позавчера|завтра)(?![\p{L}])/gu

const CURRENCY_RE =
  /(?<![\p{L}])(?:сом(?:ов|а)?|kgs|руб(?:лей|ля)?|доллар(?:ов|а)?|usd|eur)(?![\p{L}])/gu

/** Ключевая суть комментария: «Оплата по QR в Макси, чек №123» → «макси». */
export function normalizePattern(raw: string): string {
  if (!raw) {
    return ''
  }

  let text = raw.toLowerCase().replace(/ё/g, 'е')

  // Убираем пунктуацию, даты, время, номера карт и чеков одним проходом:
  // всё, что не буква и не цифра, становится пробелом.
  text = text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  text = text.replace(DATE_WORD_RE, ' ').trim()
  text = text.replace(CURRENCY_RE, ' ').trim()

  // Отдельные числа (суммы, даты, номера) не помогают узнавать операцию.
  text = text.replace(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?(?:к|k|тыс[а-я]*)?(?![\p{L}\p{N}])/gu, ' ').trim()

  text = text.replace(TECH_PREFIX_RE, ' ').trim().replace(TECH_PREFIX_RE, ' ').trim()
  text = text.replace(QR_PREFIX_RE, ' ').trim()
  text = text.replace(LEADING_PREPOSITION_RE, ' ').trim()
  text = text.replace(TRAILING_TECH_RE, ' ').trim()

  return text
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim()
}

/** Совпадение правила с комментарием: точное, вхождение фразы или все слова. */
export function patternMatches(rulePattern: string, normalizedComment: string): boolean {
  if (!rulePattern || !normalizedComment) {
    return false
  }
  if (rulePattern === normalizedComment) {
    return true
  }
  if (rulePattern.length < 3 || normalizedComment.length < 3) {
    return false
  }

  if (` ${normalizedComment} `.includes(` ${rulePattern} `)) {
    return true
  }
  if (` ${rulePattern} `.includes(` ${normalizedComment} `)) {
    return true
  }

  const ruleTokens = rulePattern.split(' ').filter((token) => token.length >= 2)
  if (ruleTokens.length < 2) {
    return false
  }

  return ruleTokens.every((token) => normalizedComment.includes(token))
}
