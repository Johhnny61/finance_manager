/**
 * Карта файла:
 * - BalanceSheet — приветственная шторка первого баланса и его редактирование в профиле
 */

import { Loader2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import type { DbProfile } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'

interface BalanceSheetProps {
  open: boolean
  mode: 'welcome' | 'edit'
  initialBalance?: number
  onClose: () => void
  onSaved?: (profile: DbProfile) => void
}

function parseBalance(raw: string): number | null {
  const normalized = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace('−', '-')

  if (!normalized) {
    return null
  }
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    return null
  }

  const value = Number(normalized)
  if (!Number.isFinite(value)) {
    return null
  }
  return Math.round(value * 100) / 100
}

export function BalanceSheet({
  open,
  mode,
  initialBalance = 0,
  onClose,
  onSaved,
}: BalanceSheetProps) {
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [prevOpen, setPrevOpen] = useState(false)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setAmount(mode === 'edit' ? String(initialBalance) : '')
      setSaving(false)
      setError('')
    }
  }

  const submitValue = async (value: number) => {
    if (saving) {
      return
    }

    setSaving(true)
    setError('')
    try {
      const next = await getFinanceAdapter().updateProfile({
        initial_balance: value,
        initial_balance_set: true,
      })
      onSaved?.(next)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось сохранить баланс')
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseBalance(amount)

    if (parsed === null) {
      setError(amount.trim() ? 'Введите корректную сумму' : 'Введите сумму')
      return
    }

    void submitValue(parsed)
  }

  const title = mode === 'welcome' ? 'Укажите текущий баланс' : 'Начальный баланс'

  return (
    <BottomSheet open={open} title={title} onClose={() => (saving ? undefined : onClose())}>
      <form onSubmit={handleSubmit}>
        <p className="mb-4 text-center text-[13px] leading-relaxed text-zinc-400">
          {mode === 'welcome'
            ? 'Сколько денег сейчас на счетах и в кошельке? Эта сумма станет начальной точкой вашего баланса.'
            : 'Баланс на начало учёта. Итоговый баланс считается как начальный баланс + приходы − расходы.'}
        </p>

        <label className="block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Сумма, сом</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0"
            className="h-16 w-full rounded-2xl bg-zinc-800 px-4 text-[32px] font-bold tabular-nums text-white outline-none placeholder:text-zinc-700"
          />
        </label>

        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
          >
            {error}
          </p>
        ) : null}

        <Button type="submit" className="mt-5" disabled={saving}>
          {saving ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 size={17} className="animate-spin" />
              Сохраняем…
            </span>
          ) : (
            'Сохранить'
          )}
        </Button>

        {mode === 'welcome' ? (
          <Button
            variant="secondary"
            className="mt-2"
            disabled={saving}
            onClick={() => void submitValue(0)}
          >
            Начать с 0 сом
          </Button>
        ) : (
          <Button variant="secondary" className="mt-2" disabled={saving} onClick={onClose}>
            Отмена
          </Button>
        )}
      </form>
    </BottomSheet>
  )
}
