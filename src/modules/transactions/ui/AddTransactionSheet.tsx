import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CategoryPicker, NewCategorySheet, type Category } from '@/modules/categories'
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '@/shared/lib/formatters'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { FadeIn } from '@/shared/ui/FadeIn'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import type { TransactionKind } from '../model/types'
import {
  findMatchingRule,
  listCategoryRules,
  saveCategoryRule,
  type CategoryRule,
} from '../api/categoryRules'
import { transactionService } from '../api/transactionService'
import { QuickInputPanel } from './QuickInputPanel'

interface AddTransactionSheetProps {
  open: boolean
  categories: Category[]
  onClose: () => void
  onCategoryCreated?: (category: Category) => void
  /** Вкладка, с которой открывается шторка. */
  initialMode?: EntryMode
  /** Сразу запустить диктовку (или фокус в поле) на вкладке быстрого ввода. */
  autoStartDictation?: boolean
}

type EntryMode = 'manual' | 'quick'

const ENTRY_MODE_OPTIONS: ReadonlyArray<{ value: EntryMode; label: string }> = [
  { value: 'manual', label: 'Вручную' },
  { value: 'quick', label: 'Быстро текстом / голосом' },
]

export function AddTransactionSheet({
  open,
  categories,
  onClose,
  onCategoryCreated,
  initialMode = 'manual',
  autoStartDictation = false,
}: AddTransactionSheetProps) {
  const [mode, setMode] = useState<EntryMode>(initialMode)
  const [kind, setKind] = useState<TransactionKind>('expense')
  const [amount, setAmount] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [occurredAt, setOccurredAt] = useState(() => toDatetimeLocalValue(new Date().toISOString()))
  const [saving, setSaving] = useState(false)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [rules, setRules] = useState<CategoryRule[]>([])
  const [autoCategoryId, setAutoCategoryId] = useState<string | null>(null)
  const [autoDictation, setAutoDictation] = useState(autoStartDictation)
  const manualCategoryRef = useRef(false)

  useEffect(() => {
    if (!open) {
      return
    }
    setMode(initialMode)
    setKind('expense')
    setAmount('')
    setCategoryId(null)
    setComment('')
    setOccurredAt(toDatetimeLocalValue(new Date().toISOString()))
    setNewCategoryOpen(false)
    setAutoCategoryId(null)
    setAutoDictation(autoStartDictation)
    manualCategoryRef.current = false
  }, [autoStartDictation, initialMode, open])

  useEffect(() => {
    if (!open) {
      return
    }

    let active = true
    void listCategoryRules()
      .then((rows) => {
        if (active) {
          setRules(rows)
        }
      })
      .catch(() => {
        if (active) {
          setRules([])
        }
      })

    return () => {
      active = false
    }
  }, [open])

  useEffect(() => {
    if (categoryId !== null && !categories.some((category) => category.id === categoryId)) {
      setCategoryId(null)
    }
  }, [categories, categoryId])

  // «Умная память»: как только в комментарии появляется знакомая фраза,
  // подставляем категорию, пока пользователь не выбрал её вручную.
  useEffect(() => {
    if (!open || mode !== 'manual' || manualCategoryRef.current) {
      return
    }

    const match = findMatchingRule(rules, kind, comment)
    if (!match) {
      if (autoCategoryId !== null) {
        setAutoCategoryId(null)
        setCategoryId(null)
      }
      return
    }

    const category = categories.find(
      (item) =>
        item.id === match.category_id && (item.kind === kind || item.kind === 'both'),
    )
    if (!category) {
      return
    }

    if (categoryId !== category.id) {
      setCategoryId(category.id)
    }
    if (autoCategoryId !== category.id) {
      setAutoCategoryId(category.id)
    }
  }, [autoCategoryId, categories, categoryId, comment, kind, mode, open, rules])

  const changeKind = (next: TransactionKind) => {
    setKind(next)
    setCategoryId(null)
    setAutoCategoryId(null)
    manualCategoryRef.current = false
  }

  const changeCategory = (next: string | null) => {
    manualCategoryRef.current = true
    setAutoCategoryId(null)
    setCategoryId(next)
  }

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

      // Запоминаем связку комментарий → категория для будущего автоподбора.
      await saveCategoryRule({
        kind,
        comment,
        categoryId: nextCategoryId,
      }).catch(() => undefined)

      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <BottomSheet open={open} title="Новая операция" onClose={onClose} fullHeight>
        <SegmentedControl
          value={mode}
          onChange={setMode}
          options={ENTRY_MODE_OPTIONS}
          compact
        />

        {mode === 'quick' ? (
          <QuickInputPanel
            categories={categories}
            onDone={onClose}
            autoStart={autoDictation}
            onAutoStart={() => setAutoDictation(false)}
          />
        ) : (
          <>
            <div className="mt-4">
              <SegmentedControl
                value={kind}
                onChange={changeKind}
                options={[
                  { value: 'expense', label: 'Расход' },
                  { value: 'income', label: 'Приход' },
                ]}
              />
            </div>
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
            <FadeIn key={kind}>
              <CategoryPicker
                categories={categories}
                kind={kind}
                value={categoryId}
                onChange={changeCategory}
                onCreate={() => setNewCategoryOpen(true)}
              />
            </FadeIn>
            {autoCategoryId ? (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-emerald-400">
                <Sparkles size={13} />
                Подобрано автоматически
              </p>
            ) : null}
            <label className="mt-4 block">
              <span className="mb-2 block text-[13px] font-medium text-zinc-500">Дата</span>
              <span className="block min-w-0 overflow-hidden rounded-2xl">
                <input
                  type="datetime-local"
                  value={occurredAt}
                  onChange={(event) => setOccurredAt(event.target.value)}
                  className="box-border h-12 w-full min-w-0 max-w-full appearance-none rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none"
                />
              </span>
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
            <Button
              className="mt-5"
              onClick={() => void save()}
              disabled={saving || amount.trim().length === 0}
            >
              Добавить
            </Button>
          </>
        )}
      </BottomSheet>
      <NewCategorySheet
        open={newCategoryOpen}
        kind={kind}
        onClose={() => setNewCategoryOpen(false)}
        onCreated={(category) => {
          manualCategoryRef.current = true
          setAutoCategoryId(null)
          setCategoryId(category.id)
          onCategoryCreated?.(category)
        }}
      />
    </>
  )
}
