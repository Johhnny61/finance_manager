import { useEffect, useState } from 'react'
import { CategoryPicker, NewCategorySheet, type Category } from '@/modules/categories'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { Amount } from '@/shared/ui/Amount'
import type { Transaction } from '../model/types'
import { saveCategoryRule } from '../api/categoryRules'
import { transactionService } from '../api/transactionService'

interface TransactionEditSheetProps {
  transaction: Transaction | null
  categories: Category[]
  nextUnreviewedCount?: number
  onClose: () => void
  onNext?: () => void
  onCategoryCreated?: (category: Category) => void
}

export function TransactionEditSheet({
  transaction,
  categories,
  nextUnreviewedCount = 0,
  onClose,
  onNext,
  onCategoryCreated,
}: TransactionEditSheetProps) {
  const [shown, setShown] = useState<Transaction | null>(transaction)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)

  useEffect(() => {
    setNewCategoryOpen(false)
    if (!transaction) {
      return
    }
    setShown(transaction)
    setCategoryId(transaction.category_id ?? null)
    setComment(transaction.comment ?? '')
  }, [transaction])

  useEffect(() => {
    if (categoryId !== null && !categories.some((category) => category.id === categoryId)) {
      setCategoryId(null)
    }
  }, [categories, categoryId])

  const active = transaction ?? shown
  if (!active) {
    return null
  }

  const save = async (goNext = false) => {
    if (!transaction) {
      return
    }
    setSaving(true)
    try {
      const selectedCategory = categoryId
        ? categories.find((item) => item.id === categoryId)
        : undefined
      const nextCategoryId = selectedCategory?.id ?? null
      await transactionService.update(transaction.id, {
        category_id: nextCategoryId,
        category_name: selectedCategory?.name ?? transaction.category_name ?? 'Прочее',
        comment,
        is_reviewed: true,
      })

      const categoryChanged = nextCategoryId !== (transaction.category_id ?? null)
      const commentChanged = comment.trim() !== (transaction.comment ?? '').trim()
      const shouldLearn =
        nextCategoryId &&
        comment.trim() &&
        (categoryChanged || commentChanged || !transaction.is_reviewed)
      if (shouldLearn) {
        await saveCategoryRule({
          kind: transaction.kind,
          comment,
          categoryId: nextCategoryId,
        }).catch(() => undefined)
      }

      if (goNext) {
        onNext?.()
      } else {
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!transaction) {
      return
    }
    setSaving(true)
    try {
      await transactionService.remove(transaction.id)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <BottomSheet open={Boolean(transaction)} title="Операция" onClose={onClose}>
        <div className="mb-5 text-center">
          <Amount value={active.amount} kind={active.kind} signed size="xl" />
        </div>
        <p className="mb-2 text-[13px] font-medium text-zinc-500">Категория</p>
        <CategoryPicker
          categories={categories}
          kind={active.kind}
          value={categoryId}
          onChange={setCategoryId}
          onCreate={() => setNewCategoryOpen(true)}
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
          <Button onClick={() => void save(false)} disabled={saving}>
            Сохранить
          </Button>
          {!active.is_reviewed && nextUnreviewedCount > 0 ? (
            <Button variant="secondary" onClick={() => void save(true)} disabled={saving}>
              Сохранить и к следующей ({nextUnreviewedCount})
            </Button>
          ) : null}
          <Button variant="danger" onClick={() => void remove()} disabled={saving}>
            Удалить
          </Button>
        </div>
      </BottomSheet>
      <NewCategorySheet
        open={newCategoryOpen && Boolean(transaction)}
        kind={active.kind}
        onClose={() => setNewCategoryOpen(false)}
        onCreated={(category) => {
          setCategoryId(category.id)
          onCategoryCreated?.(category)
        }}
      />
    </>
  )
}

export { TransactionEditSheet as TransactionSheet }
