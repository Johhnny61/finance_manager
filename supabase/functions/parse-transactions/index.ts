// deno-lint-ignore-file no-import-prefix

/**
 * parse-transactions — распознаёт свободную фразу («такси 250, кофе 180»)
 * в массив операций через Gemini 3.1 Flash Lite.
 *
 * Режимы (поле action):
 * - без action — разбор свободного текста (используется быстрым вводом);
 * - analyze_receipt_image — OCR/парсинг фото чека ресторана;
 * - voice_assign_items — распределение позиций чека по людям по голосовой команде.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const GEMINI_MODEL = 'gemini-3.1-flash-lite'
const MAX_BODY_BYTES = 64 * 1024
const MAX_IMAGE_BODY_BYTES = 8 * 1024 * 1024
const MAX_IMAGE_BYTES = 6 * 1024 * 1024
const MAX_TEXT_LENGTH = 2000
const MAX_CATEGORIES = 200
const MAX_OPERATIONS = 20
const MAX_RECEIPT_ITEMS = 100
const MAX_PEOPLE = 50
const MAX_VOICE_COMMAND_LENGTH = 2000

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

type TransactionType = 'income' | 'expense'

interface RequestCategory {
  id: string
  name: string
  type: TransactionType | 'both'
}

interface ParsedOperation {
  type: TransactionType
  amount: number
  category_id: string
  comment: string
  occurred_at: string
}

interface ReceiptItem {
  id: string
  name: string
  qty: number
  unit_price: number
  total_price: number
}

interface Receipt {
  restaurant_name?: string
  items: ReceiptItem[]
  service_fee_percent: number
  service_fee_amount: number
  total: number
}

interface VoiceItem {
  id: string
  name: string
  qty: number
  unit_price: number
  total_price: number
}

interface VoiceShare {
  person: string
  weight: number
}

interface VoiceAssignment {
  item_id: string
  shares: VoiceShare[]
}

interface VoiceResult {
  assignments: VoiceAssignment[]
  new_people: string[]
}

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim()) {
    const normalized = value
      .replace(/\s/g, '')
      .replace(/[^\d.,-]/g, '')
      .replace(',', '.')
    if (!normalized) {
      return null
    }
    const parsed = Number(normalized)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function roundQty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000
}

function roundWeight(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000
}

function nameKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

function normalizePersonName(value: string): string {
  const collapsed = value.trim().replace(/\s+/g, ' ')
  if (!collapsed) {
    return ''
  }
  return collapsed.charAt(0).toUpperCase() + collapsed.slice(1)
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BODY_BYTES) {
    throw new HttpError(413, 'Тело запроса слишком большое')
  }

  const text = await req.text()
  if (text.length > MAX_IMAGE_BODY_BYTES) {
    throw new HttpError(413, 'Тело запроса слишком большое')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Некорректный JSON')
  }

  if (!isRecord(parsed)) {
    throw new HttpError(400, 'Тело запроса должно быть JSON-объектом')
  }

  // Старый текстовый режим остаётся строгим (64KB), а фото чека — до 8MB.
  const action = typeof parsed.action === 'string' ? parsed.action.trim() : ''
  const maxBytes = action === 'analyze_receipt_image' ? MAX_IMAGE_BODY_BYTES : MAX_BODY_BYTES
  if (text.length > maxBytes) {
    throw new HttpError(413, 'Тело запроса слишком большое')
  }

  return parsed
}

function parseAction(body: Record<string, unknown>): string {
  if (body.action === undefined || body.action === null) {
    return ''
  }
  if (typeof body.action !== 'string') {
    throw new HttpError(400, 'Поле action должно быть строкой')
  }
  return body.action.trim()
}

function parseCategories(value: unknown): RequestCategory[] {
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'Поле categories должно быть массивом')
  }

  const categories: RequestCategory[] = []
  for (const row of value.slice(0, MAX_CATEGORIES)) {
    if (!isRecord(row)) {
      continue
    }
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (!id || !name) {
      continue
    }

    const rawType = typeof row.type === 'string' ? row.type.trim().toLowerCase() : ''
    const type: RequestCategory['type'] =
      rawType === 'income' ? 'income' : rawType === 'both' ? 'both' : 'expense'
    categories.push({ id, name, type })
  }

  if (categories.length === 0) {
    throw new HttpError(400, 'Список категорий пуст')
  }

  return categories
}

function parseText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Поле text обязательно')
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new HttpError(400, 'Поле text не может быть пустым')
  }
  return trimmed.slice(0, MAX_TEXT_LENGTH)
}

function parseCurrentDate(value: unknown): Date {
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value.trim())
    if (!Number.isNaN(parsed.getTime())) {
      return parsed
    }
  }
  return new Date()
}

function buildPrompt(
  text: string,
  categories: RequestCategory[],
  currentDate: Date,
): string {
  const localDate = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Asia/Bishkek',
  }).format(currentDate)

  return [
    'Ты — парсер личных финансов. Разбери свободную фразу пользователя на отдельные операции.',
    `Сейчас: ${localDate} (${currentDate.toISOString()}), часовой пояс пользователя — UTC+6 (Кыргызстан).`,
    'Правила:',
    '1. Верни ТОЛЬКО JSON-массив объектов. Без markdown, пояснений и лишнего текста.',
    '2. Каждый объект: {"type":"expense"|"income","amount":number,"category_id":string,"comment":string,"occurred_at":string}.',
    '3. amount — положительное число в сомах. «50к» = 50000, «1 500» = 1500, «1,5 тыс» = 1500.',
    '4. category_id — строго id из списка категорий ниже, максимально подходящий по смыслу. Для type=income выбирай категорию с type=income или both, для expense — expense или both.',
    '5. comment — короткое описание операции без суммы (например, «такси», «кофе», «Бахе»).',
    '6. occurred_at — ISO 8601 с часовым поясом. Если дата не указана — текущее время. «вчера» — предыдущий день, «позавчера» — два дня назад.',
    '7. Если в одной фразе несколько трат — верни несколько объектов. Не придумывай операции без суммы.',
    '8. Если непонятно, доход это или расход, считай расходом. Зарплата, зачисление, «получил», «вернули долг» — доход.',
    '',
    `Категории пользователя (JSON): ${JSON.stringify(categories)}`,
    '',
    `Фраза: ${text}`,
  ].join('\n')
}

function extractJsonText(payload: unknown): string {
  if (!isRecord(payload)) {
    throw new HttpError(502, 'Некорректный ответ Gemini')
  }

  const candidates = payload.candidates
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new HttpError(502, 'Gemini не вернул вариантов ответа')
  }

  const first = candidates[0]
  if (!isRecord(first)) {
    throw new HttpError(502, 'Некорректный ответ Gemini')
  }

  const content = first.content
  if (!isRecord(content) || !Array.isArray(content.parts)) {
    throw new HttpError(502, 'Пустой ответ Gemini')
  }

  const text = content.parts
    .filter((part) => !(isRecord(part) && part.thought === true))
    .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim()

  if (!text) {
    throw new HttpError(502, 'Пустой ответ Gemini')
  }

  return text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}

async function callGemini(apiKey: string, body: unknown): Promise<unknown> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    },
  )

  if (!response.ok) {
    const details = await response.text().catch(() => '')
    console.error('Gemini API error', response.status, details.slice(0, 500))
    throw new HttpError(
      502,
      response.status === 429
        ? 'Gemini временно ограничил запросы, попробуйте позже'
        : 'Сервис распознавания недоступен',
    )
  }

  const geminiPayload: unknown = await response.json()
  const rawJson = extractJsonText(geminiPayload)

  try {
    return JSON.parse(rawJson)
  } catch {
    console.error('Gemini returned non-JSON', rawJson.slice(0, 500))
    throw new HttpError(502, 'Gemini вернул некорректный JSON')
  }
}

function pickCategory(
  type: TransactionType,
  requestedId: string,
  categories: RequestCategory[],
): RequestCategory | undefined {
  const allowed = categories.filter(
    (category) => category.type === type || category.type === 'both',
  )
  const requested = allowed.find((category) => category.id === requestedId)
  if (requested) {
    return requested
  }

  const generic = allowed.find((category) =>
    /^(прочее|другое|не разобрано|other)$/i.test(category.name.trim()),
  )
  return generic ?? allowed[0] ?? categories[0]
}

function sanitizeOperations(
  value: unknown,
  categories: RequestCategory[],
  currentDate: Date,
): ParsedOperation[] {
  const rows = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.operations)
      ? value.operations
      : isRecord(value) && value.amount !== undefined
        ? [value]
        : []

  const operations: ParsedOperation[] = []

  for (const row of rows.slice(0, MAX_OPERATIONS)) {
    if (!isRecord(row)) {
      continue
    }

    const type: TransactionType = row.type === 'income' ? 'income' : 'expense'
    const amountRaw = typeof row.amount === 'number' ? row.amount : Number(row.amount)
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      continue
    }

    const requestedId = typeof row.category_id === 'string' ? row.category_id : ''
    const category = pickCategory(type, requestedId, categories)
    if (!category) {
      continue
    }

    const comment =
      typeof row.comment === 'string' && row.comment.trim()
        ? row.comment.trim().slice(0, 200)
        : category.name

    const parsedDate =
      typeof row.occurred_at === 'string' ? new Date(row.occurred_at) : currentDate
    const occurredAt = Number.isNaN(parsedDate.getTime()) ? currentDate : parsedDate

    operations.push({
      type,
      amount: Math.round(amountRaw * 100) / 100,
      category_id: category.id,
      comment,
      occurred_at: occurredAt.toISOString(),
    })
  }

  return operations
}

interface ImagePayload {
  mimeType: string
  data: string
}

function parseImagePayload(body: Record<string, unknown>): ImagePayload {
  const raw = body.image
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new HttpError(400, 'Поле image обязательно')
  }

  let data = raw.trim()
  let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : ''

  const dataUrlMatch = /^data:([^;,]+)?(?:;[^,]*)?;base64,(.*)$/is.exec(data)
  if (dataUrlMatch) {
    const urlMime = (dataUrlMatch[1] ?? '').trim().toLowerCase()
    if (urlMime) {
      mimeType = urlMime
    }
    data = (dataUrlMatch[2] ?? '').replace(/\s+/g, '')
  } else {
    data = data.replace(/\s+/g, '')
  }

  if (!mimeType) {
    mimeType = 'image/jpeg'
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new HttpError(400, 'Поддерживаются только изображения JPEG, PNG и WebP')
  }
  if (!data) {
    throw new HttpError(400, 'Изображение пустое')
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new HttpError(400, 'Некорректный base64 изображения')
  }

  const remainder = data.length % 4
  if (remainder === 1) {
    throw new HttpError(400, 'Некорректный base64 изображения')
  }
  if (remainder === 2) {
    data += '=='
  } else if (remainder === 3) {
    data += '='
  }

  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
  const byteLength = Math.floor((data.length * 3) / 4) - padding
  if (byteLength > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'Изображение слишком большое — сожмите фото и попробуйте снова')
  }

  return { mimeType, data }
}

const RECEIPT_PROMPT = [
  'Ты — OCR и парсер чеков ресторанов и кафе. По фотографии чека извлеки данные.',
  'Верни ТОЛЬКО JSON-объект без markdown и пояснений:',
  '{"restaurant_name":"Название","items":[{"id":"item-1","name":"Плов","qty":1,"unit_price":450,"total_price":450}],"service_fee_percent":0,"service_fee_amount":0,"total":450}',
  'Правила:',
  '1. restaurant_name — название заведения как на чеке, если видно. Если не видно — пустая строка.',
  '2. items — все позиции чека: название как в чеке, количество (qty), цена за единицу (unit_price) и итоговая цена позиции (total_price) в сомах KGS.',
  '3. service_fee_percent и service_fee_amount — сервисный сбор/обслуживание: процент и сумма. Если в чеке нет — 0.',
  '4. total — общая итоговая сумма чека.',
  '5. Числа — без валюты, пробелов и разделителей тысяч; дробная часть через точку (например, 450.5).',
  '6. Если qty не указано — 1. Если total_price не указан — qty * unit_price. Если total не указан — сумма позиций + сервисный сбор.',
  '7. Не придумывай позиции. Нечитаемые строки пропускай.',
  '8. id — короткий уникальный идентификатор позиции: item-1, item-2, ...',
].join('\n')

function sanitizeReceipt(value: unknown): Receipt {
  const source = isRecord(value) ? value : {}
  const rows = Array.isArray(source.items) ? source.items : []
  const items: ReceiptItem[] = []
  const usedIds = new Set<string>()
  let index = 0

  for (const row of rows.slice(0, MAX_RECEIPT_ITEMS)) {
    index += 1
    if (!isRecord(row)) {
      continue
    }

    const rawName = typeof row.name === 'string' ? row.name.trim() : ''
    const name = rawName || `Позиция ${index}`

    let qty = toFiniteNumber(row.qty) ?? 1
    if (qty < 1) {
      qty = 1
    }
    qty = roundQty(qty)

    let unitPrice = Math.max(0, toFiniteNumber(row.unit_price) ?? 0)
    let totalPrice = Math.max(0, toFiniteNumber(row.total_price) ?? 0)
    if (totalPrice <= 0 && unitPrice > 0) {
      totalPrice = unitPrice * qty
    }
    if (unitPrice <= 0 && totalPrice > 0) {
      unitPrice = totalPrice / qty
    }

    let id = typeof row.id === 'string' ? row.id.trim() : ''
    if (!id || usedIds.has(id)) {
      id = `item-${index}`
    }
    while (usedIds.has(id)) {
      id = `${id}-${index}`
    }
    usedIds.add(id)

    items.push({
      id,
      name,
      qty,
      unit_price: roundMoney(unitPrice),
      total_price: roundMoney(totalPrice),
    })
  }

  if (items.length === 0) {
    throw new HttpError(422, 'Не удалось распознать позиции чека')
  }

  const itemsSum = roundMoney(
    items.reduce((sum, item) => sum + item.total_price, 0),
  )

  const serviceFeePercent = roundMoney(
    Math.max(0, toFiniteNumber(source.service_fee_percent) ?? 0),
  )
  let serviceFeeAmount = roundMoney(
    Math.max(0, toFiniteNumber(source.service_fee_amount) ?? 0),
  )
  if (serviceFeeAmount <= 0 && serviceFeePercent > 0) {
    serviceFeeAmount = roundMoney((itemsSum * serviceFeePercent) / 100)
  }

  let total = roundMoney(Math.max(0, toFiniteNumber(source.total) ?? 0))
  if (total <= 0) {
    total = roundMoney(itemsSum + serviceFeeAmount)
  }

  const restaurantName =
    typeof source.restaurant_name === 'string'
      ? source.restaurant_name.trim().slice(0, 200)
      : ''

  return {
    ...(restaurantName ? { restaurant_name: restaurantName } : {}),
    items,
    service_fee_percent: serviceFeePercent,
    service_fee_amount: serviceFeeAmount,
    total,
  }
}

function parseVoiceItems(value: unknown): VoiceItem[] {
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'Поле items должно быть массивом')
  }

  const items: VoiceItem[] = []
  const usedIds = new Set<string>()
  let index = 0

  for (const row of value.slice(0, MAX_RECEIPT_ITEMS)) {
    index += 1
    if (!isRecord(row)) {
      continue
    }

    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (!name) {
      continue
    }

    let id = typeof row.id === 'string' ? row.id.trim() : ''
    if (!id || usedIds.has(id)) {
      id = `item-${index}`
    }
    while (usedIds.has(id)) {
      id = `${id}-${index}`
    }
    usedIds.add(id)

    let qty = toFiniteNumber(row.qty) ?? 1
    if (qty < 1) {
      qty = 1
    }
    qty = roundQty(qty)

    let unitPrice = Math.max(0, toFiniteNumber(row.unit_price) ?? 0)
    let totalPrice = Math.max(0, toFiniteNumber(row.total_price) ?? 0)
    if (totalPrice <= 0 && unitPrice > 0) {
      totalPrice = unitPrice * qty
    }
    if (unitPrice <= 0 && totalPrice > 0) {
      unitPrice = totalPrice / qty
    }

    items.push({
      id,
      name,
      qty,
      unit_price: roundMoney(unitPrice),
      total_price: roundMoney(totalPrice),
    })
  }

  if (items.length === 0) {
    throw new HttpError(400, 'Список позиций пуст')
  }

  return items
}

function parsePeople(value: unknown): string[] {
  if (value === undefined || value === null) {
    return []
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'Поле people должно быть массивом')
  }

  const people: string[] = []
  const seen = new Set<string>()
  for (const row of value.slice(0, MAX_PEOPLE)) {
    const raw =
      typeof row === 'string'
        ? row
        : isRecord(row) && typeof row.name === 'string'
          ? row.name
          : ''
    const name = normalizePersonName(raw)
    if (!name) {
      continue
    }
    const key = nameKey(name)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    people.push(name)
  }

  return people
}

function parseCommand(value: unknown): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Поле command обязательно')
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new HttpError(400, 'Поле command не может быть пустым')
  }
  return trimmed.slice(0, MAX_VOICE_COMMAND_LENGTH)
}

function buildVoicePrompt(
  items: VoiceItem[],
  people: string[],
  command: string,
): string {
  return [
    'Ты — помощник по разделению счёта в ресторане. Тебе дан список позиций чека и список людей.',
    'Распредели позиции по людям согласно команде пользователя на русском или кыргызском языке.',
    'Верни ТОЛЬКО JSON-объект без markdown и пояснений:',
    '{"assignments":[{"item_id":"item-1","shares":[{"person":"Азамат","weight":1}]}],"new_people":["Азамат"]}',
    'Правила:',
    '1. item_id — строго id из списка позиций. Не придумывай новые позиции.',
    '2. Если человек уже есть в списке людей — используй его имя ровно как в списке (учитывай регистр, падежи и опечатки).',
    '3. Если человек новый — добавь каноническое имя (Имя с заглавной буквы) в new_people и используй то же имя в assignments.',
    '4. «Подели на всех», «пополам», «раздели на всех» — распредели указанную позицию (или все позиции, если фраза про весь счёт) между всеми существующими и упомянутыми людьми с weight 1.',
    '5. Если указаны доли или половины — задай weight (например, 1 и 1, или 2 и 1).',
    '6. Не назначай позиции, которые не упомянуты в команде — оставляй их без assignment. Но если фраза явно про всё/«остальное на всех» — распредели.',
    '7. Имена — без лишних слов (не «Азамат взял», а «Азамат»).',
    '8. shares — только для позиций, которые команда относит к людям; weight > 0.',
    '',
    `Позиции чека (JSON): ${JSON.stringify(items)}`,
    `Люди (JSON): ${JSON.stringify(people)}`,
    `Команда: ${command}`,
  ].join('\n')
}

function sanitizeVoiceResult(
  value: unknown,
  itemIds: Set<string>,
  people: string[],
): VoiceResult {
  const source = isRecord(value) ? value : {}
  const existingByKey = new Map<string, string>()
  for (const person of people) {
    const key = nameKey(person)
    if (key && !existingByKey.has(key)) {
      existingByKey.set(key, person)
    }
  }

  const assignmentRows = Array.isArray(source.assignments) ? source.assignments : []
  const merged = new Map<string, Map<string, VoiceShare>>()

  for (const row of assignmentRows.slice(0, MAX_RECEIPT_ITEMS)) {
    if (!isRecord(row)) {
      continue
    }
    const itemId = typeof row.item_id === 'string' ? row.item_id.trim() : ''
    if (!itemId || !itemIds.has(itemId)) {
      continue
    }

    const shareRows = Array.isArray(row.shares) ? row.shares : []
    let shares = merged.get(itemId)
    if (!shares) {
      shares = new Map<string, VoiceShare>()
      merged.set(itemId, shares)
    }

    for (const shareRow of shareRows.slice(0, MAX_PEOPLE)) {
      if (!isRecord(shareRow)) {
        continue
      }
      const rawPerson = typeof shareRow.person === 'string' ? shareRow.person : ''
      const weight = toFiniteNumber(shareRow.weight)
      if (!rawPerson.trim() || weight === null || weight <= 0) {
        continue
      }

      const person =
        existingByKey.get(nameKey(rawPerson)) ?? normalizePersonName(rawPerson)
      if (!person) {
        continue
      }

      const key = nameKey(person)
      const current = shares.get(key)
      if (current) {
        current.weight = roundWeight(current.weight + weight)
      } else {
        shares.set(key, { person, weight: roundWeight(weight) })
      }
    }
  }

  const assignments: VoiceAssignment[] = []
  for (const [itemId, shares] of merged) {
    const list = [...shares.values()].filter((share) => share.weight > 0)
    if (list.length > 0) {
      assignments.push({ item_id: itemId, shares: list })
    }
  }

  const newPeople: string[] = []
  const seenNew = new Set<string>()
  const rawNewPeople = Array.isArray(source.new_people) ? source.new_people : []
  for (const raw of rawNewPeople) {
    if (typeof raw !== 'string') {
      continue
    }
    const name = normalizePersonName(raw)
    if (!name) {
      continue
    }
    const key = nameKey(name)
    if (existingByKey.has(key) || seenNew.has(key)) {
      continue
    }
    seenNew.add(key)
    newPeople.push(name)
  }

  // Если модель забыла new_people, но использовала новое имя в assignments — добавляем его.
  for (const assignment of assignments) {
    for (const share of assignment.shares) {
      const key = nameKey(share.person)
      if (existingByKey.has(key) || seenNew.has(key)) {
        continue
      }
      seenNew.add(key)
      newPeople.push(share.person)
    }
  }

  return { assignments, new_people: newPeople }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается' }, 405)
  }

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
    if (!apiKey) {
      throw new HttpError(500, 'Не настроена переменная окружения GEMINI_API_KEY')
    }

    const body = await readJson(req)
    const action = parseAction(body)

    if (!action) {
      const text = parseText(body.text)
      const categories = parseCategories(body.categories)
      const currentDate = parseCurrentDate(body.currentDate)

      const parsed = await callGemini(apiKey, {
        contents: [
          {
            role: 'user',
            parts: [{ text: buildPrompt(text, categories, currentDate) }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 2048,
          responseMimeType: 'application/json',
          thinkingConfig: {
            thinkingBudget: 0,
          },
          responseSchema: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                type: {
                  type: 'STRING',
                  enum: ['expense', 'income'],
                },
                amount: { type: 'NUMBER' },
                category_id: { type: 'STRING' },
                comment: { type: 'STRING' },
                occurred_at: { type: 'STRING' },
              },
              required: ['type', 'amount', 'category_id', 'comment', 'occurred_at'],
              propertyOrdering: [
                'type',
                'amount',
                'category_id',
                'comment',
                'occurred_at',
              ],
            },
          },
        },
      })

      return json(sanitizeOperations(parsed, categories, currentDate))
    }

    if (action === 'analyze_receipt_image') {
      const image = parseImagePayload(body)
      const parsed = await callGemini(apiKey, {
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: image.mimeType,
                  data: image.data,
                },
              },
              { text: RECEIPT_PROMPT },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 4096,
          responseMimeType: 'application/json',
          thinkingConfig: {
            thinkingBudget: 0,
          },
          responseSchema: {
            type: 'OBJECT',
            properties: {
              restaurant_name: { type: 'STRING' },
              items: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    id: { type: 'STRING' },
                    name: { type: 'STRING' },
                    qty: { type: 'NUMBER' },
                    unit_price: { type: 'NUMBER' },
                    total_price: { type: 'NUMBER' },
                  },
                  required: ['id', 'name', 'qty', 'unit_price', 'total_price'],
                  propertyOrdering: ['id', 'name', 'qty', 'unit_price', 'total_price'],
                },
              },
              service_fee_percent: { type: 'NUMBER' },
              service_fee_amount: { type: 'NUMBER' },
              total: { type: 'NUMBER' },
            },
            required: ['items', 'service_fee_percent', 'service_fee_amount', 'total'],
            propertyOrdering: [
              'restaurant_name',
              'items',
              'service_fee_percent',
              'service_fee_amount',
              'total',
            ],
          },
        },
      })

      return json(sanitizeReceipt(parsed))
    }

    if (action === 'voice_assign_items') {
      const items = parseVoiceItems(body.items)
      const people = parsePeople(body.people)
      const command = parseCommand(body.command)
      const itemIds = new Set(items.map((item) => item.id))

      const parsed = await callGemini(apiKey, {
        contents: [
          {
            role: 'user',
            parts: [{ text: buildVoicePrompt(items, people, command) }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 2048,
          responseMimeType: 'application/json',
          thinkingConfig: {
            thinkingBudget: 0,
          },
          responseSchema: {
            type: 'OBJECT',
            properties: {
              assignments: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    item_id: { type: 'STRING' },
                    shares: {
                      type: 'ARRAY',
                      items: {
                        type: 'OBJECT',
                        properties: {
                          person: { type: 'STRING' },
                          weight: { type: 'NUMBER' },
                        },
                        required: ['person', 'weight'],
                        propertyOrdering: ['person', 'weight'],
                      },
                    },
                  },
                  required: ['item_id', 'shares'],
                  propertyOrdering: ['item_id', 'shares'],
                },
              },
              new_people: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
            },
            required: ['assignments', 'new_people'],
            propertyOrdering: ['assignments', 'new_people'],
          },
        },
      })

      return json(sanitizeVoiceResult(parsed, itemIds, people))
    }

    throw new HttpError(400, 'Неизвестное действие')
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status)
    }

    console.error('parse-transactions error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
