import { useEffect, useState } from 'react'
import { CategoryPicker, type Category } from '@/modules/categories'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { Amount } from '@/shared/ui/Amount'
import type { Transaction } from '../model/types'
import { transactionService } from '../api/transactionService'

interface TransactionSheetProps {
  transaction: Transaction | null
  categories: Category[]
  onClose: () => void
}

export function TransactionSheet({ transaction, categories, onClose }: TransactionSheetProps) {
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setCategoryId(transaction?.category_id ?? null)
    setComment(transaction?.comment ?? '')
  }, [transaction])

  if (!transaction) {
    return null
  }

  const save = async () => {
    setSaving(true)
    try {
      const selectedCategory = categories.find((item) => item.id === categoryId)
      await transactionService.update(transaction.id, {
        category_id: categoryId,
        category_name: selectedCategory?.name ?? transaction.category_name ?? 'Прочее',
        comment,
        is_reviewed: true,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    setSaving(true)
    try {
      await transactionService.remove(transaction.id)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet open={Boolean(transaction)} title="Операция" onClose={onClose}>
      <div className="mb-5 text-center">
        <Amount value={transaction.amount} kind={transaction.kind} signed size="xl" />
      </div>
      <p className="mb-2 text-[13px] font-medium text-zinc-500">Категория</p>
      <CategoryPicker
        categories={categories}
        kind={transaction.kind}
        value={categoryId}
        onChange={setCategoryId}
      />
      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">Комментарий</span>
        <input
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Например, Глобус"
          className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
        />
      </label>
      <div className="mt-5 space-y-2">
        <Button onClick={() => void save()} disabled={saving}>
          Сохранить
        </Button>
        <Button variant="danger" onClick={() => void remove()} disabled={saving}>
          Удалить
        </Button>
      </div>
    </BottomSheet>
  )
}
