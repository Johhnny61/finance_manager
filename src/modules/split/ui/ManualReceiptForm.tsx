/**
 * Карта файла:
 * - ManualReceiptForm — ручной ввод позиций чека, когда AI недоступен
 *   или не смог распознать фото. Работает и в demo-режиме без Supabase.
 */

import { Plus, Receipt as ReceiptIcon, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { formatKgsPlain } from '@/shared/lib/formatters'
import { Button } from '@/shared/ui/Button'
import type { Receipt, ReceiptItem } from '../model/types'
import { createLocalId } from '../lib/ids'
import { formatQty } from '../lib/format'
import { roundMoney, roundQty, toFiniteNumber } from '../lib/values'

interface ManualReceiptFormProps {
  onCancel: () => void
  onCreate: (receipt: Receipt) => void
}

const inputClass =
  'h-12 w-full min-w-0 rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600'

export function ManualReceiptForm({ onCancel, onCreate }: ManualReceiptFormProps) {
  const [restaurant, setRestaurant] = useState('')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [qty, setQty] = useState('1')
  const [items, setItems] = useState<ReceiptItem[]>([])
  const [error, setError] = useState<string | null>(null)

  const total = roundMoney(items.reduce((sum, item) => sum + item.total_price, 0))

  const addItem = () => {
    const trimmedName = name.trim()
    const parsedAmount = toFiniteNumber(amount)
    let parsedQty = toFiniteNumber(qty) ?? 1

    if (!trimmedName) {
      setError('Введите название позиции')
      return
    }
    if (parsedAmount === null || parsedAmount <= 0) {
      setError('Укажите сумму позиции больше нуля')
      return
    }
    if (parsedQty < 1) {
      parsedQty = 1
    }
    parsedQty = roundQty(parsedQty)

    const totalPrice = roundMoney(parsedAmount)
    setItems((current) => [
      ...current,
      {
        id: createLocalId('manual'),
        name: trimmedName,
        qty: parsedQty,
        unit_price: roundMoney(totalPrice / parsedQty),
        total_price: totalPrice,
      },
    ])
    setName('')
    setAmount('')
    setQty('1')
    setError(null)
    triggerHaptic('light')
  }

  const removeItem = (itemId: string) => {
    setItems((current) => current.filter((item) => item.id !== itemId))
    triggerHaptic('light')
  }

  const createReceipt = () => {
    if (items.length === 0) {
      setError('Добавьте хотя бы одну позицию')
      return
    }

    const restaurantName = restaurant.trim()
    onCreate({
      ...(restaurantName ? { restaurant_name: restaurantName } : {}),
      items,
      service_fee_percent: 0,
      service_fee_amount: 0,
      total,
    })
    triggerHaptic('success')
  }

  return (
    <section className="rounded-3xl bg-zinc-900 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Без AI
          </p>
          <h2 className="text-[19px] font-bold tracking-tight">Позиции вручную</h2>
          <p className="mt-1 text-[12px] leading-snug text-zinc-500">
            Добавьте название, итоговую сумму и количество. Потом разделите чек.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Закрыть ручной ввод"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-zinc-400 transition-transform duration-150 active:scale-[0.95]"
        >
          <X size={18} />
        </button>
      </div>

      <input
        value={restaurant}
        onChange={(event) => setRestaurant(event.target.value)}
        placeholder="Название заведения (необязательно)"
        maxLength={80}
        className={`${inputClass} mt-4`}
      />

      <form
        onSubmit={(event) => {
          event.preventDefault()
          addItem()
        }}
        className="mt-3 space-y-2"
      >
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Название позиции"
          maxLength={120}
          className={inputClass}
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="Сумма, сом"
            inputMode="decimal"
            className={inputClass}
          />
          <input
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            placeholder="Кол-во"
            inputMode="decimal"
            className={inputClass}
          />
        </div>
        <button
          type="submit"
          className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 text-[14px] font-semibold text-white transition-transform duration-150 active:scale-[0.98]"
        >
          <Plus size={17} />
          Добавить позицию
        </button>
      </form>

      {error ? (
        <p className="mt-3 rounded-2xl bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
          {error}
        </p>
      ) : null}

      {items.length > 0 ? (
        <ul className="mt-4 divide-y divide-zinc-800/80">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-[14px] leading-snug">{item.name}</p>
                <p className="text-[12px] tabular-nums text-zinc-500">
                  {formatQty(item.qty)} × {formatKgsPlain(item.unit_price)}
                </p>
              </div>
              <span className="shrink-0 text-[14px] font-medium tabular-nums">
                {formatKgsPlain(item.total_price)}
              </span>
              <button
                type="button"
                onClick={() => removeItem(item.id)}
                aria-label={`Удалить ${item.name}`}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-500 transition-colors active:text-red-400"
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-black/25 p-3 text-[12px] text-zinc-500">
          <ReceiptIcon size={20} className="shrink-0" />
          Пока нет позиций. Добавьте первую — например, «Плов» на 450 сом.
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-zinc-800 pt-3">
        <span className="text-[13px] text-zinc-400">Итого</span>
        <span className="text-[20px] font-bold tabular-nums">{formatKgsPlain(total)}</span>
      </div>

      <Button
        onClick={createReceipt}
        disabled={items.length === 0}
        className="mt-3"
      >
        Перейти к делению
      </Button>
    </section>
  )
}
