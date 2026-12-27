// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  detectCategoryByKeywords,
  findCategoryByName,
  findRuleCategory,
} from './categories.ts'
import {
  GEMINI_MODEL,
  GEMINI_TIMEOUT_MS,
  isRecord,
  isUnsortedCategoryName,
  type CategoryResolution,
  type TransactionPayload,
  type TransactionType,
  type UserCategory,
} from './types.ts'

// --- AI-категоризация Apple Wallet по названию фирмы (Gemini) ---

function extractGeminiText(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.candidates) || payload.candidates.length === 0) {
    return null
  }

  const first = payload.candidates[0]
  if (!isRecord(first) || !isRecord(first.content) || !Array.isArray(first.content.parts)) {
    return null
  }

  const text = first.content.parts
    .filter((part) => !(isRecord(part) && part.thought === true))
    .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim()

  if (!text) {
    return null
  }

  return text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}

export async function suggestCategoryWithGemini(
  merchant: string,
  amount: number,
  type: TransactionType,
  categories: UserCategory[],
): Promise<UserCategory | null> {
  const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
  if (!apiKey) {
    return null
  }

  const candidates = categories.filter(
    (category) =>
      (category.type === type || category.type === 'both') &&
      !isUnsortedCategoryName(category.name),
  )
  if (candidates.length === 0) {
    return null
  }

  const prompt = [
    'Ты помогаешь категоризировать личные траты по названию магазина или фирмы из Apple Pay.',
    'Верни ТОЛЬКО JSON-объект без markdown и пояснений: {"category_id":"...","category_name":"..."}',
    'Выбери наиболее вероятную категорию из списка категорий пользователя по названию фирмы.',
    'Примеры: GLOBUS → Продукты, YANDEX GO → Такси, BUBLIK → Кафе, APTEKA → Здоровье.',
    'Если название непонятно, верни пустые строки: {"category_id":"","category_name":""}.',
    '',
    `Название фирмы (merchant): ${merchant}`,
    `Сумма: ${amount} KGS`,
    `Тип операции: ${type === 'income' ? 'доход' : 'расход'}`,
    `Категории пользователя (JSON): ${JSON.stringify(candidates.map((c) => ({ id: c.id, name: c.name })))}`,
  ].join('\n')

  try {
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
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 256,
            responseMimeType: 'application/json',
            thinkingConfig: {
              thinkingBudget: 0,
            },
            responseSchema: {
              type: 'OBJECT',
              properties: {
                category_id: { type: 'STRING' },
                category_name: { type: 'STRING' },
              },
              required: ['category_id', 'category_name'],
              propertyOrdering: ['category_id', 'category_name'],
            },
          },
        }),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      },
    )

    if (!response.ok) {
      const details = await response.text().catch(() => '')
      console.error('Gemini category error', response.status, details.slice(0, 300))
      return null
    }

    const payload: unknown = await response.json()
    const text = extractGeminiText(payload)
    if (!text) {
      return null
    }

    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) {
      return null
    }

    const requestedId = typeof parsed.category_id === 'string' ? parsed.category_id.trim() : ''
    const requestedName = typeof parsed.category_name === 'string' ? parsed.category_name.trim() : ''

    if (requestedId) {
      const byId = candidates.find((category) => category.id === requestedId)
      if (byId) {
        return byId
      }
    }

    if (requestedName && !isUnsortedCategoryName(requestedName)) {
      const byName = candidates.find(
        (category) => category.name.toLowerCase() === requestedName.toLowerCase(),
      )
      if (byName) {
        return byName
      }
    }

    return null
  } catch (error) {
    console.error(
      'Gemini category request failed',
      error instanceof Error ? error.message : error,
    )
    return null
  }
}

export async function resolveAppleWalletCategory(
  admin: SupabaseClient,
  userId: string,
  payload: TransactionPayload,
  explicitCategoryName: string | undefined,
  categories: UserCategory[],
  allCategories: UserCategory[],
  skipAiForMerchant: string | null = null,
): Promise<CategoryResolution> {
  const byName = (name: string) => findCategoryByName(categories, allCategories, name)

  // 1. Явно переданная категория из тела запроса.
  if (explicitCategoryName) {
    const matched = byName(explicitCategoryName)
    if (matched) {
      return {
        categoryId: matched.id,
        categoryName: matched.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  const merchant = (payload.merchant_name ?? '').trim()
  const comment = payload.comment.trim()

  // 2. Правила «Умной памяти» по мерчанту, затем по комментарию.
  if (merchant) {
    const merchantRule = await findRuleCategory(admin, userId, payload.type, merchant)
    if (merchantRule && !isUnsortedCategoryName(merchantRule.name)) {
      return {
        categoryId: merchantRule.id,
        categoryName: merchantRule.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  if (comment && comment.toLowerCase() !== merchant.toLowerCase()) {
    const commentRule = await findRuleCategory(admin, userId, payload.type, comment)
    if (commentRule && !isUnsortedCategoryName(commentRule.name)) {
      return {
        categoryId: commentRule.id,
        categoryName: commentRule.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  // 3. Ключевые слова по мерчанту/комментарию.
  const keywordText = `${merchant} ${comment}`.toLowerCase()
  const keywordCategory = detectCategoryByKeywords(keywordText, payload.type)
  if (keywordCategory) {
    const matched = byName(keywordCategory)
    if (matched && !isUnsortedCategoryName(matched.name)) {
      return {
        categoryId: matched.id,
        categoryName: matched.name,
        aiSuggested: false,
        resolved: true,
        aiAttempted: false,
      }
    }
  }

  // 4. Gemini по названию фирмы.
  const canTryAi =
    Boolean(merchant) &&
    (!skipAiForMerchant ||
      skipAiForMerchant.trim().toLowerCase() !== merchant.toLowerCase())

  if (canTryAi) {
    const aiCategory = await suggestCategoryWithGemini(
      merchant,
      payload.amount,
      payload.type,
      categories,
    )
    if (aiCategory) {
      return {
        categoryId: aiCategory.id,
        categoryName: aiCategory.name,
        aiSuggested: true,
        resolved: true,
        aiAttempted: true,
      }
    }
  }

  const fallback = byName('Не разобрано') ?? byName('Прочее')
  return {
    categoryId: fallback?.id ?? null,
    categoryName: fallback?.name ?? 'Не разобрано',
    aiSuggested: false,
    resolved: false,
    aiAttempted: canTryAi,
  }
}
