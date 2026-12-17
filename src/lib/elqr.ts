/**
 * Карта файла:
 * - DEFAULT_ELQR_URL — эталонный QR-шаблон mbank (ELQR)
 * - parseTlv / parseElqrPayload — разбор EMVCo TLV, где Length считается в символах decoded-значения
 * - buildElqrPayload / buildElqrLink — сборка payload с суммой, примечанием, телефоном и SHA-256 suffix
 * - buildSavingsTopupPayload / parseSavingsQrLink — сборка и разбор диплинков пополнения копилки
 */

export const DEFAULT_ELQR_URL =
  'https://pay.payqr.kg/qr/#00020101021132500012c2c.mbank.kg01020210129965509977091202111302115204999953034175405100005911Zhediger%20Zh630478d3'

export const DEFAULT_ELQR_PAYLOAD = DEFAULT_ELQR_URL.slice(DEFAULT_ELQR_URL.indexOf('#') + 1)

/** Генератор QR по умолчанию: по ТЗ ссылка строится от корня pay.payqr.kg. */
export const DEFAULT_ELQR_BASE_URL = 'https://pay.payqr.kg'

/** Ограничение комментария, чтобы блок 62 гарантированно уложился в 99 символов. */
export const ELQR_COMMENT_MAX_LENGTH = 64

export interface ElqrTlvNode {
  tag: string
  /** Сырое значение: percent-encoding сохраняется как в исходном payload. */
  rawValue: string
  /** Дочерние TLV для шаблонов 26–51, 62, 64, 80–99; null — значение не является TLV. */
  children: ElqrTlvNode[] | null
}

export interface ElqrOptions {
  /**
   * undefined — не трогать сумму из шаблона (нужно для контрольного теста дефолта).
   * <= 0 — статичный QR: тег 54 удаляется, тег 01 = "11".
   * > 0 — сумма в тыйынах в теге 54, тег 01 = "12".
   */
  amount?: number
  comment?: string
  merchantPhone?: string
  stripMerchantName?: boolean
}

export interface ElqrLinkOptions extends ElqrOptions {
  baseUrl?: string
}

function elqrError(message: string): Error {
  return new Error(`ELQR: ${message}`)
}

function tryDecodeUri(raw: string): string | null {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

/** Перевод суммы из сомов в тыйыны (целое число). */
function toTyiyn(amount: number | undefined): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return 0
  }
  return Math.round(amount * 100)
}

/**
 * Длина decoded-значения в JS-символах (UTF-16 code units).
 * Если percent-encoding битый — best-effort fallback на длину сырой строки.
 */
export function decodedLength(raw: string): number {
  const decoded = tryDecodeUri(raw)
  return decoded === null ? raw.length : decoded.length
}

function isTemplateTag(tag: string): boolean {
  if (!/^\d{2}$/.test(tag)) {
    return false
  }
  const value = Number(tag)
  return (value >= 26 && value <= 51) || value === 62 || value === 64 || (value >= 80 && value <= 99)
}

/**
 * Разбирает TLV-строку. Length в EMVCo ELQR считает символы уже декодированного значения,
 * поэтому сырое значение тега 59 (`Zhediger%20Zh`, 13 символов) при Length=11
 * должно оборваться ровно на decoded-строке `Zhediger Zh` (11 символов).
 */
export function parseTlv(raw: string): ElqrTlvNode[] {
  if (!raw) {
    throw elqrError('пустой payload')
  }

  const nodes: ElqrTlvNode[] = []
  let position = 0

  while (position < raw.length) {
    if (raw.length - position < 4) {
      throw elqrError('обрыв TLV: не хватает Tag/Length')
    }

    const tag = raw.slice(position, position + 2)
    const lengthText = raw.slice(position + 2, position + 4)
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText)) {
      throw elqrError(`некорректный Tag/Length в позиции ${position}`)
    }

    const expectedLength = Number(lengthText)
    const valueStart = position + 4
    let cursor = valueStart
    let rawValue = ''
    let matched = expectedLength === 0

    while (!matched && cursor < raw.length) {
      rawValue += raw.charAt(cursor)
      cursor += 1

      const decoded = tryDecodeUri(rawValue)
      if (decoded === null) {
        // Возможно, мы остановились посреди percent-encoded UTF-8 последовательности.
        continue
      }
      if (decoded.length === expectedLength) {
        matched = true
        break
      }
      if (decoded.length > expectedLength) {
        throw elqrError(`длина тега ${tag} больше заявленной (${expectedLength})`)
      }
    }

    if (!matched) {
      // Битый percent-encoding внутри значения: трактуем Length как длину сырой строки.
      const fallbackEnd = valueStart + expectedLength
      if (fallbackEnd > raw.length) {
        throw elqrError(`тег ${tag}: недостаточно данных для Length=${expectedLength}`)
      }
      rawValue = raw.slice(valueStart, fallbackEnd)
      cursor = fallbackEnd
    }

    nodes.push({ tag, rawValue, children: null })
    position = cursor
  }

  return nodes
}

/** Разбирает верхний уровень и вложенные шаблоны (получатель, additional data, language). */
export function parseElqrPayload(payload: string): ElqrTlvNode[] {
  const nodes = parseTlv(payload)
  for (const node of nodes) {
    if (!isTemplateTag(node.tag)) {
      continue
    }
    try {
      node.children = parseTlv(node.rawValue)
    } catch {
      // Неизвестный/нестандартный шаблон оставляем как сырое значение.
      node.children = null
    }
  }
  return nodes
}

function serializeTlv(nodes: readonly ElqrTlvNode[]): string {
  return nodes.map(serializeNode).join('')
}

function serializeNode(node: ElqrTlvNode): string {
  const value = node.children === null ? node.rawValue : serializeTlv(node.children)
  const length = decodedLength(value)
  if (length > 99) {
    throw elqrError(`значение тега ${node.tag} длиннее 99 символов`)
  }
  return `${node.tag}${String(length).padStart(2, '0')}${value}`
}

function sortByTag(nodes: ElqrTlvNode[]): void {
  nodes.sort((left, right) => {
    const diff = Number(left.tag) - Number(right.tag)
    return diff !== 0 ? diff : left.tag.localeCompare(right.tag)
  })
}

function findNode(nodes: readonly ElqrTlvNode[], tag: string): ElqrTlvNode | undefined {
  return nodes.find((node) => node.tag === tag)
}

function removeNode(nodes: ElqrTlvNode[], tag: string): void {
  const index = nodes.findIndex((node) => node.tag === tag)
  if (index >= 0) {
    nodes.splice(index, 1)
  }
}

function setNodeValue(nodes: ElqrTlvNode[], tag: string, rawValue: string): void {
  const existing = findNode(nodes, tag)
  if (existing) {
    existing.rawValue = rawValue
    existing.children = null
    return
  }
  nodes.push({ tag, rawValue, children: null })
}

function ensureChildren(node: ElqrTlvNode): ElqrTlvNode[] {
  if (node.children !== null) {
    return node.children
  }
  node.children = parseTlv(node.rawValue)
  return node.children
}

function applyAmount(nodes: ElqrTlvNode[], amount: number | undefined): void {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return
  }

  const tyiyn = toTyiyn(amount)
  if (tyiyn > 0) {
    setNodeValue(nodes, '54', String(tyiyn))
    setNodeValue(nodes, '01', '12')
    return
  }

  removeNode(nodes, '54')
  setNodeValue(nodes, '01', '11')
}

function clampComment(comment: string): string {
  if (comment.length <= ELQR_COMMENT_MAX_LENGTH) {
    return comment
  }
  let end = ELQR_COMMENT_MAX_LENGTH
  const lastCode = comment.charCodeAt(end - 1)
  // Не разрезаем суррогатную пару emoji пополам.
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1
  }
  return comment.slice(0, end)
}

function toWellFormedComment(value: string): string {
  return value.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
}

function normalizeComment(comment: string | undefined): string {
  if (!comment) {
    return ''
  }
  return clampComment(toWellFormedComment(comment).trim())
}

function applyComment(nodes: ElqrTlvNode[], comment: string | undefined): void {
  const normalized = normalizeComment(comment)
  const existingBlock = findNode(nodes, '62')

  if (!normalized) {
    if (!existingBlock || existingBlock.children === null) {
      return
    }
    const filtered = existingBlock.children.filter((child) => child.tag !== '08' && child.tag !== '05')
    if (filtered.length === 0) {
      removeNode(nodes, '62')
    } else {
      existingBlock.children = filtered
    }
    return
  }

  let block = existingBlock
  if (!block) {
    block = { tag: '62', rawValue: '', children: [] }
    nodes.push(block)
  }

  const children = ensureChildren(block).filter((child) => child.tag !== '08' && child.tag !== '05')
  children.push({ tag: '08', rawValue: encodeURIComponent(normalized), children: null })
  sortByTag(children)
  block.children = children
}

function normalizePhone(phone: string | undefined): string {
  if (!phone) {
    return ''
  }
  return phone.replace(/\D/g, '')
}

function applyMerchantPhone(nodes: ElqrTlvNode[], phone: string | undefined): void {
  const normalized = normalizePhone(phone)
  if (!normalized) {
    return
  }

  const merchantBlocks = nodes.filter((node) => {
    const value = Number(node.tag)
    return value >= 26 && value <= 51
  })

  for (const block of merchantBlocks) {
    if (block.children === null) {
      continue
    }
    const phoneNode = block.children.find((child) => child.tag === '10')
    if (phoneNode) {
      phoneNode.rawValue = normalized
      phoneNode.children = null
      return
    }
  }

  const firstBlock = merchantBlocks[0]
  if (firstBlock) {
    const children = ensureChildren(firstBlock)
    children.push({ tag: '10', rawValue: normalized, children: null })
    sortByTag(children)
  }
}

/** Применяет опции к дереву TLV. Возвращает изменённое дерево (исходное не мутируется). */
export function applyElqrOptions(source: string, options: ElqrOptions = {}): ElqrTlvNode[] {
  const nodes = parseElqrPayload(source)
  applyAmount(nodes, options.amount)
  applyComment(nodes, options.comment)
  applyMerchantPhone(nodes, options.merchantPhone)
  if (options.stripMerchantName) {
    removeNode(nodes, '59')
  }
  sortByTag(nodes)
  return nodes
}

export async function computeElqrChecksum(payloadWithoutChecksum: string): Promise<string> {
  const decoded = tryDecodeUri(payloadWithoutChecksum)
  if (decoded === null) {
    throw elqrError('не удалось декодировать payload для checksum')
  }

  const cryptoApi = globalThis.crypto
  if (!cryptoApi || !cryptoApi.subtle) {
    throw elqrError('Web Crypto недоступен')
  }

  const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(decoded))
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.slice(-4)
}

/**
 * Собирает payload из произвольного шаблона: пересчитывает теги суммы/примечания,
 * убирает старый тег 63 и добавляет `6304` + последние 4 hex-символа SHA-256.
 */
export async function assembleElqrPayload(source: string, options: ElqrOptions = {}): Promise<string> {
  const nodes = applyElqrOptions(source, options).filter((node) => node.tag !== '63')
  const payloadWithoutChecksum = serializeTlv(nodes)
  const suffix = await computeElqrChecksum(payloadWithoutChecksum)
  return `${payloadWithoutChecksum}6304${suffix}`
}

/** Сборка payload из дефолтного шаблона mbank. */
export async function buildElqrPayload(options: ElqrOptions = {}): Promise<string> {
  return assembleElqrPayload(DEFAULT_ELQR_PAYLOAD, options)
}

/** Сборка ссылки для QR: `https://pay.payqr.kg/#<payload>`. */
export async function buildElqrLink(options: ElqrLinkOptions = {}): Promise<string> {
  const payload = await buildElqrPayload(options)
  const baseUrl =
    options.baseUrl && options.baseUrl.trim() ? options.baseUrl.trim() : DEFAULT_ELQR_BASE_URL
  return `${baseUrl.replace(/\/+$/, '')}/#${payload}`
}

/** Банки, для которых умеем собирать QR-ссылку пополнения копилки. */
export type SavingsQrBankId = 'mbank' | 'bakai'

export interface SavingsTopupPayloadInput {
  storageBank: string
  topupBank: string
  accountNumber: string
  recipientName: string
  amount?: number
}

export interface ParsedSavingsQrLink {
  bank: SavingsQrBankId
  accountNumber: string
  recipientName: string
  payload: string
}

interface SavingsBankTlvConfig {
  domain: string
  merchantSubtags: (accountNumber: string) => string[]
  extraTags?: string[]
}

const SAVINGS_BANK_CONFIG: Record<SavingsQrBankId, SavingsBankTlvConfig> = {
  bakai: {
    domain: 'qr.bakai.kg',
    merchantSubtags: (accountNumber) => [
      tlvField('01', '3'),
      tlvField('10', accountNumber),
      tlvField('13', '12'),
    ],
    extraTags: [tlvField('33', '0008BAKAIAPP'), tlvField('52', '6538')],
  },
  mbank: {
    domain: 'c2c.mbank.kg',
    merchantSubtags: (accountNumber) => [
      tlvField('01', '02'),
      tlvField('10', accountNumber),
      tlvField('12', '11'),
      tlvField('13', '11'),
    ],
  },
}

/** TLV-поле с длиной в символах decoded-значения (как в EMVCo ELQR). */
function tlvField(tag: string, value: string, length: number = value.length): string {
  if (length > 99) {
    throw elqrError(`значение тега ${tag} длиннее 99 символов`)
  }
  return `${tag}${String(length).padStart(2, '0')}${value}`
}

function decodeRawValue(raw: string): string {
  return tryDecodeUri(raw) ?? raw
}

function normalizeSavingsAccountNumber(value: string): string {
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 16) {
    throw new Error('Номер счёта должен состоять из 16 цифр')
  }
  return digits
}

/** SHA-256 по decoded payload, последние 4 hex в UPPERCASE + тег 63. */
async function appendSavingsChecksum(payload: string): Promise<string> {
  const cryptoApi = globalThis.crypto
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto недоступен')
  }
  const digest = await cryptoApi.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(decodeRawValue(payload)),
  )
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  return `${payload}6304${hex.slice(-4).toUpperCase()}`
}

/** Префикс диплинка выбирается по банку, с которого пополняют (его приложение откроется). */
function topupDeeplinkPrefix(topupBank: string): string {
  if (topupBank === 'mbank') {
    return 'https://app.mbank.kg/qr/#'
  }
  if (topupBank === 'bakai') {
    return 'https://bakai.app#'
  }
  return 'https://pay.payqr.kg/#'
}

/**
 * Сборка ссылки-диплинка для пополнения копилки с другого банка.
 * TLV-пейлоад строится по счёту копилки (storageBank), а URL-префикс — по банку-источнику
 * (topupBank), потому что открывается приложение именно банка-источника.
 * Сумма во всех банках кодируется в тыйынах (тег 54, идёт перед тегом 59).
 * Переводы по QR между своими счетами внутри одного банка не работают,
 * поэтому storageBank и topupBank обязаны различаться.
 */
export async function buildSavingsTopupPayload(
  input: SavingsTopupPayloadInput,
): Promise<string> {
  const { storageBank, topupBank } = input
  if (storageBank === topupBank) {
    throw new Error(
      'Нельзя пополнять копилку из того же банка: переводы между своими счетами внутри одного банка не работают',
    )
  }

  if (!Object.prototype.hasOwnProperty.call(SAVINGS_BANK_CONFIG, storageBank)) {
    throw new Error('QR-пополнение копилки доступно для Bakai и MBANK')
  }
  const config = SAVINGS_BANK_CONFIG[storageBank as SavingsQrBankId]

  const accountNumber = normalizeSavingsAccountNumber(input.accountNumber)
  const recipientName = input.recipientName.trim()
  if (!recipientName) {
    throw new Error('Укажите имя получателя')
  }

  const tyiyn = toTyiyn(input.amount)
  const encodedName = encodeURIComponent(recipientName)
  const prefix = topupDeeplinkPrefix(topupBank)

  const fields: string[] = [
    tlvField('00', '01'),
    tlvField('01', tyiyn > 0 ? '12' : '11'),
    tlvField(
      '32',
      [tlvField('00', config.domain), ...config.merchantSubtags(accountNumber)].join(''),
    ),
    ...(config.extraTags ?? []),
    tlvField('53', '417'),
  ]

  if (tyiyn > 0) {
    fields.push(tlvField('54', String(tyiyn)))
  }

  fields.push(tlvField('59', encodedName, recipientName.length))

  const payload = await appendSavingsChecksum(fields.join(''))
  return `${prefix}${payload}`
}

/** Достаёт банк, 16-значный счёт и имя получателя из ссылки bakai.app / app.mbank.kg / pay.payqr.kg. */
export function parseSavingsQrLink(rawLink: string): ParsedSavingsQrLink | null {
  const raw = rawLink.trim()
  if (!raw) {
    return null
  }

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }

  const host = url.hostname.toLowerCase()
  const isBakaiHost = host === 'bakai.app' || host.endsWith('.bakai.app')
  const isMbankHost =
    host === 'app.mbank.kg' || host === 'mbank.kg' || host.endsWith('.mbank.kg')
  const isPayQrHost = host === 'pay.payqr.kg' || host.endsWith('.pay.payqr.kg')
  if (!isBakaiHost && !isMbankHost && !isPayQrHost) {
    return null
  }

  const payload = url.hash ? url.hash.slice(1) : (url.searchParams.get('payload') ?? '')
  if (!payload) {
    return null
  }

  try {
    const nodes = parseElqrPayload(payload)
    const merchant = nodes.find((node) => node.tag === '32')
    const merchantDomainNode = merchant?.children?.find((node) => node.tag === '00')
    const merchantDomain = merchantDomainNode
      ? decodeRawValue(merchantDomainNode.rawValue).trim().toLowerCase()
      : ''
    let bank: SavingsQrBankId | null = isBakaiHost ? 'bakai' : isMbankHost ? 'mbank' : null
    if (merchantDomain === 'qr.bakai.kg') {
      bank = 'bakai'
    } else if (merchantDomain === 'c2c.mbank.kg') {
      bank = 'mbank'
    }
    if (!bank) {
      return null
    }

    const accountNode = merchant?.children?.find((node) => node.tag === '10')
    const recipientNode = nodes.find((node) => node.tag === '59')
    const accountNumber = (accountNode?.rawValue ?? '').replace(/\D/g, '')
    if (accountNumber.length !== 16) {
      return null
    }
    const recipientName = recipientNode ? decodeRawValue(recipientNode.rawValue).trim() : ''
    return { bank, accountNumber, recipientName, payload }
  } catch {
    return null
  }
}