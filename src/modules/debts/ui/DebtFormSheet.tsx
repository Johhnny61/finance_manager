/**
 * Карта файла:
 * - DebtFormSheet — ручное добавление долга: имя, сумма, направление, заметка
 */

import { useState } from 'react'
import type { DebtDirection } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { debtService } from '../api/debtService'

function parseAmount(value: string): number {
  const parsed = Number(value.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : 0
}

interface DebtFormSheetProps {
  open: boolean
  onClose: () => void
  onCreated?: () => void
}

export function DebtFormSheet({ open, onClose, onCreated }: DebtFormSheetProps) {
  const [personName, setPersonName] = useState('')
  const [amountText, setAmountText] = useState('')
  const [direction, setDirection] = useState<DebtDirection>('owed_to_me')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [prevOpen, setPrevOpen] = useState(false)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setPersonName('')
      setAmountText('')
      setDirection('owed_to_me')
      setNote('')
      setError('')
      setSaving(false)
    }
  }

  const amount = parseAmount(amountText)

  const save = async () => {
    if (saving) {
      return
    }
    if (!personName.trim()) {
      setError('Укажите имя человека')
      return
    }
    if (amount <= 0) {
      setError('Сумма должна быть больше 0')
      return
    }
    setSaving(true)
    setError('')
    try {
      await debtService.create({
        person_name: personName.trim(),
        amount,
        direction,
        note: note.trim(),
      })
      onCreated?.()
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось добавить долг')
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet
      open={open}
      title="Новый долг"
      onClose={onClose}
      compact
      zIndexClassName="z-[60]"
    >
      <label className="block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">Имя человека</span>
        <input
          value={personName}
          onChange={(event) => setPersonName(event.target.value)}
          placeholder="Например, Азамат"
          maxLength={60}
          className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
        />
      </label>

      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">Сумма, сом</span>
        <input
          inputMode="decimal"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          placeholder="0"
          className="h-14 w-full rounded-2xl bg-zinc-800 px-4 text-[26px] font-bold tabular-nums text-white outline-none placeholder:text-zinc-700"
        />
      </label>

      <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Направление</p>
      <SegmentedControl
        compact
        value={direction}
        options={[
          { value: 'owed_to_me', label: 'Мне должны' },
          { value: 'i_owe', label: 'Я должен' },
        ]}
        onChange={setDirection}
      />

      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">
          Заметка
        </span>
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Необязательно"
          maxLength={160}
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

      <Button className="mt-5" disabled={saving} onClick={() => void save()}>
        {saving ? 'Сохраняем…' : 'Добавить долг'}
      </Button>
    </BottomSheet>
  )
}
