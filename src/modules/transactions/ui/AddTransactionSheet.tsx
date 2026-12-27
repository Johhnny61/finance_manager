import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CategoryPicker, NewCategorySheet, type Category } from '@/modules/categories'
import { isUncategorizedCategoryName } from '@/shared/lib/categoryIdentity'
import { debtService, suggestDebtPersonName } from '@/modules/debts'
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '@/shared/lib/formatters'
import { usePresence } from '@/shared/lib/usePresence'
import type { DebtDirection } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { FadeIn } from '@/shared/ui/FadeIn'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { Toggle } from '@/shared/ui/Toggle'
import type { TransactionKind } from '../model/types'
import {
  findMatchingRule,
  listCategoryRules,
  saveCategoryRule,
  type CategoryRule,
} from '../api/categoryRules'
import { transactionService } from '../api/transactionService'

interface AddTransactionSheetProps {
  open: boolean
  categories: Category[]
  onClose: () => void
  onCategoryCreated?: (category: Category) => void
}

export function AddTransactionSheet(props: AddTransactionSheetProps) {
  const present = usePresence(props.open)

  if (!present) {
    return null
  }

  return <AddTransactionSheetContent {...props} />
}

function AddTransactionSheetContent({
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
  const [rules, setRules] = useState<CategoryRule[]>([])
  const [autoCategoryId, setAutoCategoryId] = useState<string | null>(null)
  const [debtEnabled, setDebtEnabled] = useState(false)
  const [debtDirection, setDebtDirection] = useState<DebtDirection>('owed_to_me')
  const [debtPersonName, setDebtPersonName] = useState('')
  const [error, setError] = useState('')
  const [manualCategory, setManualCategory] = useState(false)

  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setKind('expense')
      setAmount('')
      setCategoryId(null)
      setComment('')
      setNewCategoryOpen(false)
      setAutoCategoryId(null)
      setDebtEnabled(false)
      setDebtDirection('owed_to_me')
      setDebtPersonName('')
      setError('')
      setManualCategory(false)
    }
  }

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

  const matchedRuleCategory =
    !manualCategory && open
      ? (() => {
          const match = findMatchingRule(rules, kind, comment)
          if (!match) {
            return null
          }
          return (
            categories.find(
              (item) =>
                item.id === match.category_id && (item.kind === kind || item.kind === 'both'),
            ) ?? null
          )
        })()
      : null

  const validCategoryId =
    categoryId !== null && categories.some((category) => category.id === categoryId)
      ? categoryId
      : null
  const effectiveCategoryId = manualCategory
    ? validCategoryId
    : (matchedRuleCategory?.id ?? validCategoryId)
  const effectiveAutoCategoryId = manualCategory
    ? null
    : (matchedRuleCategory?.id ?? autoCategoryId)

  const changeKind = (next: TransactionKind) => {
    setKind(next)
    setCategoryId(null)
    setAutoCategoryId(null)
    setManualCategory(false)
  }

  const changeCategory = (next: string | null) => {
    setManualCategory(true)
    setAutoCategoryId(null)
    setCategoryId(next)
  }

  const save = async () => {
    const parsed = Number(amount.replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return
    }
    if (debtEnabled && !debtPersonName.trim()) {
      setError('Укажите имя человека, с которым расчёт')
      return
    }

    setSaving(true)
    setError('')
    try {
      const selectedCategory = effectiveCategoryId
        ? categories.find((item) => item.id === effectiveCategoryId)
        : undefined
      const nextCategoryId = selectedCategory?.id ?? null
      const hasRealCategory =
        Boolean(selectedCategory) &&
        !isUncategorizedCategoryName(selectedCategory!.name)
      const created = await transactionService.create({
        amount: parsed,
        kind,
        category_id: nextCategoryId,
        category_name: selectedCategory?.name ?? 'Прочее',
        comment,
        occurred_at: fromDatetimeLocalValue(occurredAt),
        is_reviewed: hasRealCategory,
      })

      if (debtEnabled) {
        const suggestion = suggestDebtPersonName(comment)
        await debtService.create({
          person_name: debtPersonName.trim() || suggestion,
          amount: parsed,
          direction: debtDirection,
          transaction_id: created.id,
          note: comment.trim(),
        })
      }

      // Запоминаем связку комментарий → категория для будущего автоподбора.
      if (hasRealCategory) {
        await saveCategoryRule({
          kind,
          comment,
          categoryId: nextCategoryId,
        }).catch(() => undefined)
      }

      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось сохранить операцию')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <BottomSheet open={open} title="Новая операция" onClose={onClose} fullHeight>
        <SegmentedControl
          value={kind}
          onChange={changeKind}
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
        <FadeIn key={kind}>
          <CategoryPicker
            categories={categories}
            kind={kind}
            value={effectiveCategoryId}
            onChange={changeCategory}
            onCreate={() => setNewCategoryOpen(true)}
          />
        </FadeIn>
        {effectiveAutoCategoryId ? (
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
        <div className="mt-4 rounded-2xl bg-zinc-900/80 p-3.5 ring-1 ring-white/5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-zinc-300">
                Это в долг / скинулись
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
                Учтём в «Долгах и расчётах»
              </p>
            </div>
            <Toggle
              checked={debtEnabled}
              onChange={setDebtEnabled}
              ariaLabel="Это в долг / скинулись"
            />
          </div>
          {debtEnabled ? (
            <div className="mt-3">
              <SegmentedControl
                compact
                value={debtDirection}
                options={[
                  { value: 'owed_to_me', label: 'Мне должны' },
                  { value: 'i_owe', label: 'Я должен' },
                ]}
                onChange={setDebtDirection}
              />
              <label className="mt-3 block">
                <span className="mb-1.5 block text-[12px] font-medium text-zinc-500">
                  Имя человека
                </span>
                <input
                  value={debtPersonName}
                  onChange={(event) => setDebtPersonName(event.target.value)}
                  placeholder="Например, Азамат"
                  maxLength={60}
                  className="h-11 w-full rounded-2xl bg-zinc-800 px-3.5 text-[16px] text-white outline-none placeholder:text-zinc-600"
                />
              </label>
            </div>
          ) : null}
        </div>
        <label className="mt-4 block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Комментарий</span>
          <input
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Необязательно"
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
        <Button
          className="mt-5"
          onClick={() => void save()}
          disabled={saving || amount.trim().length === 0}
        >
          Добавить
        </Button>
      </BottomSheet>
      <NewCategorySheet
        open={newCategoryOpen}
        kind={kind}
        onClose={() => setNewCategoryOpen(false)}
        onCreated={(category) => {
          setManualCategory(true)
          setAutoCategoryId(null)
          setCategoryId(category.id)
          onCategoryCreated?.(category)
        }}
      />
    </>
  )
}
