/**
 * Карта файла:
 * - SavingsWithdrawSheet — снятие с копилки (атомарный RPC withdraw)
 */

import { useState } from 'react'
import type { DbSavingsGoal } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { savingsService } from '../api/savingsService'

function parseAmountText(value: string): number {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0
}

interface SavingsWithdrawSheetProps {
  goal: DbSavingsGoal | null
  onClose: () => void
  onUpdated?: (goal: DbSavingsGoal) => void
}

export function SavingsWithdrawSheet({
  goal,
  onClose,
  onUpdated,
}: SavingsWithdrawSheetProps) {
  const [shownGoal, setShownGoal] = useState<DbSavingsGoal | null>(goal)
  const [amountText, setAmountText] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [prevGoalId, setPrevGoalId] = useState<string | null>(goal?.id ?? null)
  const goalId = goal?.id ?? null
  if (goalId !== prevGoalId) {
    setPrevGoalId(goalId)
    if (goal) {
      setShownGoal(goal)
      setAmountText('')
      setNote('')
      setError('')
      setSaving(false)
    }
  }

  const active = goal ?? shownGoal
  if (!active) {
    return null
  }
  const amount = parseAmountText(amountText)

  const withdraw = async () => {
    if (amount <= 0 || saving) {
      return
    }
    setSaving(true)
    setError('')
    try {
      const result = await savingsService.applyTransaction(
        active.id,
        'withdraw',
        amount,
        note.trim(),
      )
      onUpdated?.(result.goal)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось снять средства')
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet
      open={Boolean(goal)}
      title="Снять с копилки"
      onClose={onClose}
      zIndexClassName="z-[60]"
    >
      <p className="rounded-2xl bg-zinc-800/60 px-4 py-3 text-[12px] leading-relaxed text-zinc-400">
        {active.title} · сейчас в копилке{' '}
        <span className="font-semibold text-zinc-200 tabular-nums">
          {active.current_amount.toLocaleString('ru-RU')} сом
        </span>
      </p>

      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">Сумма, сом</span>
        <input
          inputMode="decimal"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          placeholder="0"
          className="h-14 w-full rounded-2xl bg-zinc-800 px-4 text-[28px] font-bold tabular-nums text-white outline-none placeholder:text-zinc-700"
        />
      </label>

      <label className="mt-3 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">
          Комментарий
        </span>
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Необязательно"
          maxLength={120}
          className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
        />
      </label>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
        >
          {error}
        </p>
      ) : null}

      <Button className="mt-5" disabled={amount <= 0 || saving} onClick={() => void withdraw()}>
        {saving ? 'Снимаем…' : 'Снять'}
      </Button>
    </BottomSheet>
  )
}
