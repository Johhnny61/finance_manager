/**
 * Карта файла:
 * - sumItemTotals — сумма всех позиций
 * - resolveServiceFee — сервисный сбор: сумма, процент или разница с итогом
 * - splitEqually — деление суммы поровну с раздачей остатка в копейках
 * - computeItemizedTotals — доли каждого человека и пропорциональный сервисный сбор
 */

import type {
  ItemShare,
  Receipt,
  ReceiptItem,
  RoundingMode,
  SplitPerson,
} from '../model/types'
import { roundMoney } from './values'

export function sumItemTotals(items: ReceiptItem[]): number {
  return roundMoney(items.reduce((sum, item) => sum + item.total_price, 0))
}

export function resolveServiceFee(receipt: Receipt, itemsTotal: number): number {
  if (receipt.service_fee_amount > 0) {
    return roundMoney(receipt.service_fee_amount)
  }
  if (receipt.service_fee_percent > 0) {
    return roundMoney((itemsTotal * receipt.service_fee_percent) / 100)
  }
  const hasExplicitAdjustments =
    (receipt.discount_amount ?? 0) > 0 ||
    (receipt.discount_percent ?? 0) > 0 ||
    (receipt.tips_amount ?? 0) > 0 ||
    (receipt.tips_percent ?? 0) > 0
  if (hasExplicitAdjustments) {
    return 0
  }
  return Math.max(0, roundMoney(receipt.total - itemsTotal))
}

export function resolveDiscount(receipt: Receipt, itemsTotal: number): number {
  if ((receipt.discount_amount ?? 0) > 0) {
    return roundMoney(receipt.discount_amount ?? 0)
  }
  if ((receipt.discount_percent ?? 0) > 0) {
    return roundMoney((itemsTotal * (receipt.discount_percent ?? 0)) / 100)
  }
  return 0
}

export function resolveTips(receipt: Receipt, itemsTotal: number): number {
  if ((receipt.tips_amount ?? 0) > 0) {
    return roundMoney(receipt.tips_amount ?? 0)
  }
  if ((receipt.tips_percent ?? 0) > 0) {
    return roundMoney((itemsTotal * (receipt.tips_percent ?? 0)) / 100)
  }
  return 0
}

export interface ReceiptAdjustments {
  itemsTotal: number
  fee: number
  discount: number
  tips: number
  total: number
}

export function resolveReceiptAdjustments(receipt: Receipt): ReceiptAdjustments {
  const itemsTotal = sumItemTotals(receipt.items)
  const fee = resolveServiceFee(receipt, itemsTotal)
  const discount = Math.min(itemsTotal + fee, resolveDiscount(receipt, itemsTotal))
  const tips = resolveTips(receipt, itemsTotal)
  const hasExplicitAdjustments =
    (receipt.discount_amount ?? 0) > 0 ||
    (receipt.discount_percent ?? 0) > 0 ||
    (receipt.tips_amount ?? 0) > 0 ||
    (receipt.tips_percent ?? 0) > 0
  const computed = Math.max(0, roundMoney(itemsTotal + fee + tips - discount))
  const total = hasExplicitAdjustments || receipt.total <= 0 ? computed : roundMoney(receipt.total)

  return { itemsTotal, fee, discount, tips, total }
}

export function roundShareAmount(amount: number, mode: RoundingMode): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0
  }
  if (mode === 'unit') {
    return Math.round(amount)
  }
  if (mode === 'ten') {
    return Math.round(amount / 10) * 10
  }
  return roundMoney(amount)
}

/** Итог чека для режима «Поровну на всех». */
export function equalSplitTotal(receipt: Receipt): number {
  return resolveReceiptAdjustments(receipt).total
}

/**
 * Делит сумму на count частей так, чтобы сумма частей точно совпадала с итогом.
 * Остаток в копейках раздаётся первым участникам.
 */
export function splitEqually(total: number, count: number): number[] {
  const parts = Math.max(1, Math.round(count))
  const cents = Math.round(Math.max(0, total) * 100)
  const base = Math.floor(cents / parts)
  const remainder = cents - base * parts

  return Array.from({ length: parts }, (_, index) => {
    const extra = index < remainder ? 1 : 0
    return (base + extra) / 100
  })
}

export interface PersonDue {
  person: SplitPerson
  subtotal: number
  due: number
}

export interface ItemizedTotals {
  itemsTotal: number
  fee: number
  discount: number
  tips: number
  total: number
  dues: PersonDue[]
}

export function computeItemizedTotals(
  people: SplitPerson[],
  items: ReceiptItem[],
  assignments: Record<string, ItemShare[]>,
  receipt: Receipt,
): ItemizedTotals {
  const { itemsTotal, fee, discount, tips, total } = resolveReceiptAdjustments(receipt)
  const subtotals = new Map<string, number>()
  const personIds = new Set(people.map((person) => person.id))

  for (const item of items) {
    const shares = (assignments[item.id] ?? []).filter(
      (share) => share.weight > 0 && personIds.has(share.personId),
    )
    const weightSum = shares.reduce((sum, share) => sum + share.weight, 0)
    if (weightSum <= 0) {
      continue
    }

    for (const share of shares) {
      const current = subtotals.get(share.personId) ?? 0
      subtotals.set(
        share.personId,
        current + (item.total_price * share.weight) / weightSum,
      )
    }
  }

  const netAdjustment = fee + tips - discount
  const dues = people.map((person) => {
    const subtotal = roundMoney(subtotals.get(person.id) ?? 0)
    const adjustmentShare = itemsTotal > 0 ? (netAdjustment * subtotal) / itemsTotal : 0
    return {
      person,
      subtotal,
      due: Math.max(0, roundMoney(subtotal + adjustmentShare)),
    }
  })

  return {
    itemsTotal,
    fee,
    discount,
    tips,
    total,
    dues,
  }
}
