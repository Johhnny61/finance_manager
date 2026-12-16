/**
 * Карта файла:
 * - analyzeReceiptImage — Gemini Vision через Edge Function parse-transactions
 * - voiceAssignItems — AI-распределение позиций по голосовой/текстовой команде
 * - санитизация ответов и понятные тексты ошибок для UI
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import type {
  PersonShare,
  Receipt,
  ReceiptItem,
  VoiceAssignResult,
  VoiceAssignment,
} from '../model/types'
import {
  isRecord,
  nameKey,
  normalizeDisplayName,
  roundMoney,
  roundQty,
  roundWeight,
  toFiniteNumber,
} from '../lib/values'

export interface AnalyzeReceiptInput {
  base64: string
  mimeType?: string
}

export interface VoiceAssignInput {
  items: ReceiptItem[]
  people: string[]
  command: string
}

const DEMO_RECEIPT_MESSAGE =
  'AI-распознавание чека доступно после подключения Supabase. Пока добавьте позиции вручную.'
const DEMO_VOICE_MESSAGE =
  'AI-распределение доступно после подключения Supabase. Распределите позиции вручную.'

function messageFromPayload(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null
  }
  if (typeof payload.error === 'string' && payload.error.trim()) {
    return payload.error.trim()
  }
  if (typeof payload.message === 'string' && payload.message.trim()) {
    return payload.message.trim()
  }
  return null
}

async function extractInvokeError(error: unknown, data: unknown): Promise<string> {
  const fromData = messageFromPayload(data)
  if (fromData) {
    return fromData
  }

  if (isRecord(error)) {
    const context = error.context
    if (context instanceof Response) {
      try {
        const text = await context.clone().text()
        const trimmed = text.trim()
        if (trimmed) {
          try {
            const parsed: unknown = JSON.parse(trimmed)
            const message = messageFromPayload(parsed)
            if (message) {
              return message
            }
          } catch {
            // Не JSON — ниже покажем текст, если он короткий и не HTML.
          }
          if (trimmed.length <= 300 && !trimmed.startsWith('<')) {
            return trimmed
          }
        }
      } catch {
        // Тело ответа уже прочитано или недоступно — используем error.message.
      }
    }

    if (typeof error.message === 'string' && error.message.trim()) {
      const message = error.message.trim()
      if (/failed to send|failed to fetch|networkerror|load failed/i.test(message)) {
        return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.'
      }
      if (/non-2xx|edge function returned/i.test(message)) {
        return 'Сервис AI временно недоступен. Попробуйте ещё раз.'
      }
      return message
    }
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }

  return 'Не удалось выполнить AI-запрос. Попробуйте ещё раз.'
}

function sanitizeReceiptItems(value: unknown): ReceiptItem[] {
  if (!Array.isArray(value)) {
    return []
  }

  const items: ReceiptItem[] = []
  const usedIds = new Set<string>()
  let index = 0

  for (const row of value) {
    if (!isRecord(row)) {
      continue
    }
    index += 1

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

  return items
}

export function sanitizeReceiptResponse(payload: unknown): Receipt {
  const source =
    isRecord(payload) && isRecord(payload.receipt) ? payload.receipt : payload
  if (!isRecord(source)) {
    throw new Error('Сервис вернул некорректный ответ. Попробуйте ещё раз.')
  }

  const items = sanitizeReceiptItems(source.items)
  if (items.length === 0) {
    throw new Error(
      'Не удалось распознать позиции чека. Попробуйте сфотографировать чек ровнее или добавьте позиции вручную.',
    )
  }

  const itemsSum = roundMoney(items.reduce((sum, item) => sum + item.total_price, 0))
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

function sanitizeShares(
  value: unknown,
  existingByKey: Map<string, string>,
): PersonShare[] {
  if (!Array.isArray(value)) {
    return []
  }

  const merged = new Map<string, PersonShare>()
  for (const row of value) {
    if (!isRecord(row)) {
      continue
    }
    const rawPerson = typeof row.person === 'string' ? row.person : ''
    const weight = toFiniteNumber(row.weight)
    if (!rawPerson.trim() || weight === null || weight <= 0) {
      continue
    }

    const person =
      existingByKey.get(nameKey(rawPerson)) ?? normalizeDisplayName(rawPerson)
    if (!person) {
      continue
    }

    const key = nameKey(person)
    const current = merged.get(key)
    if (current) {
      current.weight = roundWeight(current.weight + weight)
    } else {
      merged.set(key, { person, weight: roundWeight(weight) })
    }
  }

  return [...merged.values()].filter((share) => share.weight > 0)
}

export function sanitizeVoiceResponse(
  payload: unknown,
  items: ReceiptItem[],
  people: string[],
): VoiceAssignResult {
  const source = isRecord(payload) ? payload : {}
  const itemIds = new Set(items.map((item) => item.id))
  const existingByKey = new Map<string, string>()
  for (const person of people) {
    const name = normalizeDisplayName(person)
    const key = nameKey(name)
    if (key && !existingByKey.has(key)) {
      existingByKey.set(key, name)
    }
  }

  const assignmentMap = new Map<string, PersonShare[]>()
  const rows = Array.isArray(source.assignments) ? source.assignments : []
  for (const row of rows) {
    if (!isRecord(row)) {
      continue
    }
    const itemId = typeof row.item_id === 'string' ? row.item_id.trim() : ''
    if (!itemId || !itemIds.has(itemId)) {
      continue
    }

    const shares = sanitizeShares(row.shares, existingByKey)
    if (shares.length === 0) {
      continue
    }

    const merged = assignmentMap.get(itemId) ?? []
    for (const share of shares) {
      const key = nameKey(share.person)
      const existing = merged.find((entry) => nameKey(entry.person) === key)
      if (existing) {
        existing.weight = roundWeight(existing.weight + share.weight)
      } else {
        merged.push({ ...share })
      }
    }
    assignmentMap.set(itemId, merged)
  }

  const assignments: VoiceAssignment[] = [...assignmentMap].map(
    ([item_id, shares]) => ({ item_id, shares }),
  )

  const newPeople: string[] = []
  const seenNew = new Set<string>()
  const rawNewPeople = Array.isArray(source.new_people) ? source.new_people : []
  for (const raw of rawNewPeople) {
    if (typeof raw !== 'string') {
      continue
    }
    const name = normalizeDisplayName(raw)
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

export async function analyzeReceiptImage({
  base64,
  mimeType,
}: AnalyzeReceiptInput): Promise<Receipt> {
  if (!isSupabaseConfigured()) {
    throw new Error(DEMO_RECEIPT_MESSAGE)
  }

  const image = base64.trim()
  if (!image) {
    throw new Error('Фото чека пустое. Выберите другое изображение.')
  }

  const { data, error } = await getSupabaseClient().functions.invoke(
    'parse-transactions',
    {
      body: {
        action: 'analyze_receipt_image',
        image,
        mimeType: mimeType ?? 'image/jpeg',
      },
    },
  )

  if (error) {
    throw new Error(await extractInvokeError(error, data))
  }

  return sanitizeReceiptResponse(data)
}

export async function voiceAssignItems({
  items,
  people,
  command,
}: VoiceAssignInput): Promise<VoiceAssignResult> {
  if (!isSupabaseConfigured()) {
    throw new Error(DEMO_VOICE_MESSAGE)
  }

  const trimmed = command.trim()
  if (!trimmed) {
    throw new Error('Скажите или напишите, кто что взял.')
  }
  if (items.length === 0) {
    throw new Error('В чеке нет позиций для распределения.')
  }

  const { data, error } = await getSupabaseClient().functions.invoke(
    'parse-transactions',
    {
      body: {
        action: 'voice_assign_items',
        items: items.map((item) => ({
          id: item.id,
          name: item.name,
          qty: item.qty,
          unit_price: item.unit_price,
          total_price: item.total_price,
        })),
        people,
        command: trimmed,
      },
    },
  )

  if (error) {
    throw new Error(await extractInvokeError(error, data))
  }

  return sanitizeVoiceResponse(data, items, people)
}
