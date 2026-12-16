/**
 * Карта файла:
 * - ReceiptSummary — карточка распознанного чека: заведение, позиции,
 *   сервисный сбор, итог и кнопка загрузки другого чека
 */

import { Receipt as ReceiptIcon, RotateCcw } from 'lucide-react'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { Receipt } from '../model/types'
import { equalSplitTotal } from '../lib/calc'
import { formatPercent, formatQty } from '../lib/format'

interface ReceiptSummaryProps {
  receipt: Receipt
  previewUrl?: string | null
  onChangeReceipt: () => void
}

export function ReceiptSummary({
  receipt,
  previewUrl,
  onChangeReceipt,
}: ReceiptSummaryProps) {
  const total = equalSplitTotal(receipt)
  const showFee = receipt.service_fee_amount > 0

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
        {showFee ? (
          <div className="flex items-center justify-between gap-3 text-zinc-400">
            <span>
              Сервисный сбор
              {receipt.service_fee_percent > 0
                ? ` (${formatPercent(receipt.service_fee_percent)}%)`
                : ''}
            </span>
            <span className="shrink-0 tabular-nums text-zinc-300">
              {formatKgsPlain(receipt.service_fee_amount)}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold text-white">Итого по чеку</span>
          <span className="shrink-0 text-[19px] font-bold tabular-nums text-white">
            {formatKgsPlain(total)}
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
