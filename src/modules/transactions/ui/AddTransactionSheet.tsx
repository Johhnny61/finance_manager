import { useEffect, useState } from 'react'
import { CategoryPicker, NewCategorySheet, type Category } from '@/modules/categories'
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '@/shared/lib/formatters'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import type { TransactionKind } from '../model/types'
import { transactionService } from '../api/transactionService'

interface AddTransactionSheetProps {
  open: boolean
  categories: Category[]
  onClose: () => void
  onCategoryCreated?: (category: Category) => void
}

export function AddTransactionSheet({
  open,
  categories,
  onClose,
  onCategoryCreated,
}: AddTransactionSheetProps) {
  const [kind, setKind] = useState<TransactionKind>('expense')
  const [amount, setAmount] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [occurredAt, setOccurredAt] = useState(() => toDatetimeLocalValue(new Date().toISOString()))
  const [saving, setSaving] = useState(false)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }
    setKind('expense')
    setAmount('')
    setCategoryId(null)
    setComment('')
    setOccurredAt(toDatetimeLocalValue(new Date().toISOString()))
    setNewCategoryOpen(false)
  }, [open])

  useEffect(() => {
    if (categoryId !== null && !categories.some((category) => category.id === categoryId)) {
      setCategoryId(null)
    }
  }, [categories, categoryId])

  const save = async () => {
    const parsed = Number(amount.replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return
    }

    setSaving(true)
    try {
      const selectedCategory = categoryId
        ? categories.find((item) => item.id === categoryId)
        : undefined
      const nextCategoryId = selectedCategory?.id ?? null
      await transactionService.create({
        amount: parsed,
        kind,
        category_id: nextCategoryId,
        category_name: selectedCategory?.name ?? 'Прочее',
        comment,
        occurred_at: fromDatetimeLocalValue(occurredAt),
        is_reviewed: nextCategoryId !== null,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <BottomSheet open={open} title="Новая операция" onClose={onClose}>
        <SegmentedControl
          value={kind}
          onChange={(next) => {
            setKind(next)
            setCategoryId(null)
          }}
          options={[
            { value: 'expense', label: 'Расход' },
            { value: 'income', label: 'Приход' },
          ]}
        />
        <label className="mt-4 block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Сумма, сом</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0"
            className="h-16 w-full rounded-2xl bg-zinc-800 px-4 text-[32px] font-bold tabular-nums text-white outline-none placeholder:text-zinc-700"
          />
        </label>
        <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Категория</p>
        <CategoryPicker
          categories={categories}
          kind={kind}
          value={categoryId}
          onChange={setCategoryId}
          onCreate={() => setNewCategoryOpen(true)}
        />
        <label className="mt-4 block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Дата</span>
          <input
            type="datetime-local"
            value={occurredAt}
            onChange={(event) => setOccurredAt(event.target.value)}
            className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none"
          />
        </label>
        <label className="mt-4 block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Комментарий</span>
          <input
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Необязательно"
            className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
          />
        </label>
        <Button className="mt-5" onClick={() => void save()} disabled={saving || amount.trim().length === 0}>
          Добавить
        </Button>
      </BottomSheet>
      <NewCategorySheet
        open={newCategoryOpen}
        kind={kind}
        onClose={() => setNewCategoryOpen(false)}
        onCreated={(category) => {
          setCategoryId(category.id)
          onCategoryCreated?.(category)
        }}
      />
    </>
  )
}
