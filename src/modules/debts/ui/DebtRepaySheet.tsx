/**
 * Карта файла:
 * - DebtRepaySheet — частичное или полное погашение долга
 */

import { useState } from 'react'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { DbDebt } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { debtService } from '../api/debtService'

function parseAmount(value: string): number {
  const parsed = Number(value.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : 0
}

interface DebtRepaySheetProps {
  debt: DbDebt | null
  onClose: () => void
  onRepaid?: (debt: DbDebt) => void
}

export function DebtRepaySheet({ debt, onClose, onRepaid }: DebtRepaySheetProps) {
  const [amountText, setAmountText] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [prevDebtId, setPrevDebtId] = useState<string | null>(null)
  const debtId = debt?.id ?? null
  if (debtId !== prevDebtId) {
    setPrevDebtId(debtId)
    if (debt) {
      setAmountText(String(debt.remaining_amount))
      setError('')
      setSaving(false)
    }
  }

  const amount = parseAmount(amountText)

  const repay = async (value: number) => {
    if (!debt || saving || value <= 0) {
      return
    }
    setSaving(true)
    setError('')
    try {
      const updated = await debtService.repay(debt.id, value)
      onRepaid?.(updated)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось погасить долг')
    } finally {
      setSaving(false)
    }
  }

  if (!debt) {
    return null
  }

  const fullyRepaid = amount >= debt.remaining_amount - 0.001

  return (
    <BottomSheet
      open={Boolean(debt)}
      title="Погашение долга"
      onClose={onClose}
      compact
      zIndexClassName="z-[70]"
    >
      <div className="rounded-2xl bg-zinc-800/60 px-4 py-3 text-[13px] leading-relaxed text-zinc-400">
        <p className="font-semibold text-zinc-100">{debt.person_name}</p>
        <p className="mt-0.5">
          {debt.direction === 'owed_to_me' ? 'Должен мне' : 'Я должен'} · остаток{' '}
          <span className="font-semibold text-zinc-200">
            {formatKgsPlain(debt.remaining_amount)}
          </span>{' '}
          из {formatKgsPlain(debt.amount)}
        </p>
      </div>

      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">
          Сумма погашения, сом
        </span>
        <input
          inputMode="decimal"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          placeholder="0"
          className="h-14 w-full rounded-2xl bg-zinc-800 px-4 text-[28px] font-bold tabular-nums text-white outline-none placeholder:text-zinc-700"
        />
        <span className="mt-1.5 block px-1 text-[11px] leading-snug text-zinc-500">
          {fullyRepaid
            ? 'Долг закроется полностью'
            : `Останется ${formatKgsPlain(Math.max(0, debt.remaining_amount - amount))}`}
        </span>
      </label>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-5 space-y-2">
        <Button disabled={amount <= 0 || saving} onClick={() => void repay(amount)}>
          {saving
            ? 'Погашаем…'
            : fullyRepaid
              ? 'Закрыть долг'
              : `Погасить ${formatKgsPlain(amount)}`}
        </Button>
        {!fullyRepaid ? (
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() => void repay(debt.remaining_amount)}
          >
            Закрыть полностью ({formatKgsPlain(debt.remaining_amount)})
          </Button>
        ) : null}
      </div>
    </BottomSheet>
  )
}
