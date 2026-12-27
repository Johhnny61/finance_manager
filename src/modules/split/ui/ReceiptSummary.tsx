/**
 * Карта файла:
 * - ReceiptSummary — карточка распознанного чека: заведение, позиции,
 *   сервисный сбор, скидка, чаевые, итог и inline-редактирование
 */

import { Check, Pencil, Plus, Receipt as ReceiptIcon, RotateCcw, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { Receipt, ReceiptItem } from '../model/types'
import { resolveReceiptAdjustments, sumItemTotals } from '../lib/calc'
import { formatPercent, formatQty } from '../lib/format'
import { createLocalId } from '../lib/ids'
import { roundMoney, roundQty, toFiniteNumber } from '../lib/values'

interface ReceiptSummaryProps {
  receipt: Receipt
  previewUrl?: string | null
  onChangeReceipt: () => void
  onUpdateReceipt?: (next: Receipt) => void
}

const inputClass =
  'h-10 min-w-0 rounded-xl bg-zinc-800 px-3 text-[14px] text-white outline-none placeholder:text-zinc-600'

export function ReceiptSummary({
  receipt,
  previewUrl,
  onChangeReceipt,
  onUpdateReceipt,
}: ReceiptSummaryProps) {
  const [editing, setEditing] = useState(false)
  const [draftRestaurant, setDraftRestaurant] = useState('')
  const [draftItems, setDraftItems] = useState<ReceiptItem[]>([])
  const [draftFeePercent, setDraftFeePercent] = useState('')
  const [draftDiscountPercent, setDraftDiscountPercent] = useState('')
  const [draftTipsPercent, setDraftTipsPercent] = useState('')
  const [editError, setEditError] = useState<string | null>(null)

  const adjustments = resolveReceiptAdjustments(receipt)

  const startEdit = () => {
    setDraftRestaurant(receipt.restaurant_name ?? '')
    setDraftItems(receipt.items.map((item) => ({ ...item })))
    setDraftFeePercent(
      receipt.service_fee_percent > 0 ? String(receipt.service_fee_percent) : '',
    )
    setDraftDiscountPercent(
      (receipt.discount_percent ?? 0) > 0 ? String(receipt.discount_percent) : '',
    )
    setDraftTipsPercent(
      (receipt.tips_percent ?? 0) > 0 ? String(receipt.tips_percent) : '',
    )
    setEditError(null)
    setEditing(true)
    triggerHaptic('selection')
  }

  const updateItemField = (
    itemId: string,
    patch: { name?: string; qty?: number; total_price?: number },
  ) => {
    setDraftItems((current) =>
      current.map((item) => {
        if (item.id !== itemId) {
          return item
        }
        const nextQty = Math.max(0.1, roundQty(patch.qty ?? item.qty))
        const nextTotal = Math.max(0, roundMoney(patch.total_price ?? item.total_price))
        return {
          ...item,
          name: patch.name !== undefined ? patch.name : item.name,
          qty: nextQty,
          total_price: nextTotal,
          unit_price: roundMoney(nextTotal / nextQty),
        }
      }),
    )
  }

  const addDraftItem = () => {
    setDraftItems((current) => [
      ...current,
      {
        id: createLocalId('edit'),
        name: '',
        qty: 1,
        unit_price: 0,
        total_price: 0,
      },
    ])
  }

  const removeDraftItem = (itemId: string) => {
    setDraftItems((current) => current.filter((item) => item.id !== itemId))
  }

  const saveEdit = () => {
    const validItems = draftItems
      .map((item) => ({ ...item, name: item.name.trim() }))
      .filter((item) => item.name.length > 0 && item.total_price > 0)

    if (validItems.length === 0) {
      setEditError('Оставьте хотя бы одну позицию с названием и суммой больше нуля.')
      return
    }

    const itemsTotal = sumItemTotals(validItems)
    const feePercent = Math.max(0, Math.min(100, toFiniteNumber(draftFeePercent) ?? 0))
    const discountPercent = Math.max(0, Math.min(100, toFiniteNumber(draftDiscountPercent) ?? 0))
    const tipsPercent = Math.max(0, Math.min(100, toFiniteNumber(draftTipsPercent) ?? 0))

    const feeAmount = feePercent > 0 ? roundMoney((itemsTotal * feePercent) / 100) : 0
    const discountAmount =
      discountPercent > 0 ? roundMoney((itemsTotal * discountPercent) / 100) : 0
    const tipsAmount = tipsPercent > 0 ? roundMoney((itemsTotal * tipsPercent) / 100) : 0
    const total = Math.max(0, roundMoney(itemsTotal + feeAmount + tipsAmount - discountAmount))

    const restaurantName = draftRestaurant.trim()
    onUpdateReceipt?.({
      ...(restaurantName ? { restaurant_name: restaurantName } : {}),
      items: validItems,
      service_fee_percent: feePercent,
      service_fee_amount: feeAmount,
      discount_percent: discountPercent,
      discount_amount: discountAmount,
      tips_percent: tipsPercent,
      tips_amount: tipsAmount,
      total,
    })
    setEditing(false)
    setEditError(null)
    triggerHaptic('success')
  }

  if (editing) {
    return (
      <section className="rounded-3xl bg-zinc-900 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[18px] font-bold tracking-tight">Правка чека</h2>
          <button
            type="button"
            onClick={() => setEditing(false)}
            aria-label="Отменить правку"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-800 text-zinc-400"
          >
            <X size={16} />
          </button>
        </div>

        <input
          value={draftRestaurant}
          onChange={(event) => setDraftRestaurant(event.target.value)}
          placeholder="Название заведения"
          maxLength={80}
          className={`${inputClass} mt-3 w-full`}
        />

        <div className="mt-3 space-y-2">
          {draftItems.map((item) => (
            <div key={item.id} className="rounded-2xl bg-zinc-800/50 p-2.5 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  value={item.name}
                  onChange={(event) => updateItemField(item.id, { name: event.target.value })}
                  placeholder="Название блюда"
                  maxLength={120}
                  className={`${inputClass} flex-1`}
                />
                <button
                  type="button"
                  onClick={() => removeDraftItem(item.id)}
                  aria-label="Удалить позицию"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-500 active:text-red-400"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] text-zinc-500">
                  Кол-во
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    value={item.qty}
                    onChange={(event) =>
                      updateItemField(item.id, { qty: toFiniteNumber(event.target.value) ?? 1 })
                    }
                    className={`${inputClass} mt-1 w-full tabular-nums`}
                  />
                </label>
                <label className="text-[11px] text-zinc-500">
                  Сумма, сом
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={item.total_price || ''}
                    onChange={(event) =>
                      updateItemField(item.id, {
                        total_price: toFiniteNumber(event.target.value) ?? 0,
                      })
                    }
                    className={`${inputClass} mt-1 w-full tabular-nums`}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addDraftItem}
          className="mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 text-[13px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.98]"
        >
          <Plus size={15} />
          Добавить позицию
        </button>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <label className="text-[11px] text-zinc-500">
            Сервис, %
            <input
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={draftFeePercent}
              onChange={(event) => setDraftFeePercent(event.target.value)}
              className={`${inputClass} mt-1 w-full tabular-nums`}
            />
          </label>
          <label className="text-[11px] text-zinc-500">
            Скидка, %
            <input
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={draftDiscountPercent}
              onChange={(event) => setDraftDiscountPercent(event.target.value)}
              className={`${inputClass} mt-1 w-full tabular-nums`}
            />
          </label>
          <label className="text-[11px] text-zinc-500">
            Чаевые, %
            <input
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={draftTipsPercent}
              onChange={(event) => setDraftTipsPercent(event.target.value)}
              className={`${inputClass} mt-1 w-full tabular-nums`}
            />
          </label>
        </div>

        {editError ? (
          <p className="mt-2 rounded-xl bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
            {editError}
          </p>
        ) : null}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="flex h-11 flex-1 items-center justify-center rounded-2xl bg-zinc-800 text-[13px] font-semibold text-zinc-300"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={saveEdit}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-white text-[13px] font-semibold text-black"
          >
            <Check size={15} />
            Сохранить
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="rounded-3xl bg-zinc-900 p-4">
      <div className="flex items-start gap-3">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Фото чека"
            className="h-16 w-16 shrink-0 rounded-2xl object-cover"
          />
        ) : (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-zinc-500">
            <ReceiptIcon size={26} />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Распознанный чек
          </p>
          <h2 className="break-words text-[20px] font-bold leading-tight tracking-tight">
            {receipt.restaurant_name?.trim() || 'Чек'}
          </h2>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            {receipt.items.length} поз. · проверьте данные
          </p>
        </div>

        {onUpdateReceipt ? (
          <button
            type="button"
            onClick={startEdit}
            aria-label="Править чек"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-zinc-300 transition-transform duration-150 active:scale-[0.95]"
          >
            <Pencil size={16} />
          </button>
        ) : null}
      </div>

      <ul className="mt-4 divide-y divide-zinc-800/80">
        {receipt.items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="break-words text-[14px] leading-snug text-zinc-100">
                {item.name}
              </p>
              <p className="mt-0.5 text-[12px] tabular-nums text-zinc-500">
                {formatQty(item.qty)} × {formatKgsPlain(item.unit_price)}
              </p>
            </div>
            <span className="shrink-0 text-[14px] font-medium tabular-nums text-zinc-200">
              {formatKgsPlain(item.total_price)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-2 space-y-1.5 border-t border-zinc-800 pt-3 text-[13px]">
        {adjustments.fee > 0 ? (
          <div className="flex items-center justify-between gap-3 text-zinc-400">
            <span>
              Сервисный сбор
              {receipt.service_fee_percent > 0
                ? ` (${formatPercent(receipt.service_fee_percent)}%)`
                : ''}
            </span>
            <span className="shrink-0 tabular-nums text-zinc-300">
              +{formatKgsPlain(adjustments.fee)}
            </span>
          </div>
        ) : null}
        {adjustments.tips > 0 ? (
          <div className="flex items-center justify-between gap-3 text-zinc-400">
            <span>
              Чаевые
              {(receipt.tips_percent ?? 0) > 0
                ? ` (${formatPercent(receipt.tips_percent ?? 0)}%)`
                : ''}
            </span>
            <span className="shrink-0 tabular-nums text-zinc-300">
              +{formatKgsPlain(adjustments.tips)}
            </span>
          </div>
        ) : null}
        {adjustments.discount > 0 ? (
          <div className="flex items-center justify-between gap-3 text-emerald-400/90">
            <span>
              Скидка
              {(receipt.discount_percent ?? 0) > 0
                ? ` (${formatPercent(receipt.discount_percent ?? 0)}%)`
                : ''}
            </span>
            <span className="shrink-0 tabular-nums">
              −{formatKgsPlain(adjustments.discount)}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold text-white">Итого по чеку</span>
          <span className="shrink-0 text-[19px] font-bold tabular-nums text-white">
            {formatKgsPlain(adjustments.total)}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onChangeReceipt}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 text-[13px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.98]"
      >
        <RotateCcw size={15} />
        Загрузить другой чек
      </button>
    </section>
  )
}
