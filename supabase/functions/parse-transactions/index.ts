// deno-lint-ignore-file no-import-prefix

/**
 * parse-transactions — распознаёт свободную фразу («такси 250, кофе 180»)
 * в массив операций через Gemini 2.5 Flash.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const GEMINI_MODEL = 'gemini-3.1-flash-lite'
const MAX_BODY_BYTES = 64 * 1024
const MAX_TEXT_LENGTH = 2000
const MAX_CATEGORIES = 200
const MAX_OPERATIONS = 20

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

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Тело запроса слишком большое')
  }

  const text = await req.text()
  if (text.length > MAX_BODY_BYTES) {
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

  return parsed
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
    const text = parseText(body.text)
    const categories = parseCategories(body.categories)
    const currentDate = parseCurrentDate(body.currentDate)

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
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
        }),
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

    let parsed: unknown
    try {
      parsed = JSON.parse(rawJson)
    } catch {
      console.error('Gemini returned non-JSON', rawJson.slice(0, 500))
      throw new HttpError(502, 'Gemini вернул некорректный JSON')
    }

    return json(sanitizeOperations(parsed, categories, currentDate))
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status)
    }

    console.error('parse-transactions error', error)
    return json({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
