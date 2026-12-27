import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { CategoryPicker, NewCategorySheet, type Category } from '@/modules/categories'
import { debtService, suggestDebtPersonName } from '@/modules/debts'
import { notificationService } from '@/modules/notifications'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { Toggle } from '@/shared/ui/Toggle'
import type { DebtDirection } from '@/shared/model/database'
import type { Transaction, TransactionKind } from '../model/types'
import { saveCategoryRule } from '../api/categoryRules'
import { transactionService } from '../api/transactionService'

const UNREVIEWED_CATEGORY_NAMES = new Set(['не разобрано', 'без категории'])

interface TransactionEditSheetProps {
  transaction: Transaction | null
  categories: Category[]
  onClose: () => void
  onCategoryCreated?: (category: Category) => void
  focusField?: 'note' | 'category' | null
}

function formatSourceLabel(source?: string): string {
  const normalized = source?.trim()
  if (!normalized) {
    return ''
  }
  const labels: Record<string, string> = {
    notification: 'Уведомление',
    manual: 'Вручную',
    apple_wallet: 'Apple Wallet',
    bank_push: 'Банковский push',
    'apple_wallet+bank': 'Apple Wallet + банк',
    ios_shortcut: 'iOS Shortcut',
  }
  return labels[normalized.toLowerCase()] ?? normalized
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function initialComment(transaction: Transaction): string {
  const comment = transaction.comment?.trim() ?? ''
  if (!comment) {
    return ''
  }
  const rawText = transaction.raw_text?.trim() ?? ''
  if (
    rawText &&
    (comment === rawText || normalizeText(comment) === normalizeText(rawText))
  ) {
    return ''
  }
  return transaction.comment ?? ''
}

export function TransactionEditSheet({
  transaction,
  categories,
  onClose,
  onCategoryCreated,
  focusField = null,
}: TransactionEditSheetProps) {
  const [shown, setShown] = useState<Transaction | null>(transaction)
  const [kind, setKind] = useState<TransactionKind>('expense')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [debtEnabled, setDebtEnabled] = useState(false)
  const [debtDirection, setDebtDirection] = useState<DebtDirection>('owed_to_me')
  const [debtPersonName, setDebtPersonName] = useState('')
  const [existingDebtId, setExistingDebtId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const noteInputRef = useRef<HTMLInputElement | null>(null)
  const categorySectionRef = useRef<HTMLDivElement | null>(null)

  const [prevTxId, setPrevTxId] = useState<string | null>(null)
  const txKey = transaction?.id ?? null
  if (txKey !== prevTxId) {
    setPrevTxId(txKey)
    setNewCategoryOpen(false)
    setError('')
    if (transaction) {
      setShown(transaction)
      setKind(transaction.kind)
      setCategoryId(transaction.category_id ?? null)
      setComment(initialComment(transaction))
      setDebtEnabled(false)
      setDebtDirection('owed_to_me')
      setDebtPersonName(suggestDebtPersonName(transaction.merchant_name))
      setExistingDebtId(null)
    }
  }

  useEffect(() => {
    if (!transaction) {
      return
    }
    let cancelled = false
    void debtService
      .findByTransaction(transaction.id)
      .then((debt) => {
        if (cancelled || !debt) {
          return
        }
        setExistingDebtId(debt.id)
        setDebtEnabled(true)
        setDebtDirection(debt.direction)
        setDebtPersonName(
          debt.person_name || suggestDebtPersonName(transaction.merchant_name),
        )
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [transaction])

  const effectiveCategoryId =
    categoryId !== null && categories.some((category) => category.id === categoryId)
      ? categoryId
      : null

  const activeId = transaction?.id ?? null

  useEffect(() => {
    if (!activeId || !focusField) {
      return
    }

    let timer: number | null = null
    const frame = window.requestAnimationFrame(() => {
      // Ждём, пока BottomSheet смонтируется и завершит анимацию открытия.
      timer = window.setTimeout(() => {
        if (focusField === 'note') {
          const input = noteInputRef.current
          if (!input) {
            return
          }
          input.scrollIntoView({ block: 'center', behavior: 'smooth' })
          input.focus({ preventScroll: true })
          const length = input.value.length
          try {
            input.setSelectionRange(length, length)
          } catch {
            // Некоторые типы input не поддерживают выделение
          }
        } else if (focusField === 'category') {
          categorySectionRef.current?.scrollIntoView({
            block: 'center',
            behavior: 'smooth',
          })
        }
      }, 320)
    })

    return () => {
      window.cancelAnimationFrame(frame)
      if (timer !== null) {
        window.clearTimeout(timer)
      }
    }
  }, [activeId, focusField])

  const active = transaction ?? shown
  if (!active) {
    return null
  }

  const merchantLine = active.merchant_name?.trim()
    ? [active.merchant_name.trim(), formatSourceLabel(active.source)]
        .filter(Boolean)
        .join(' · ')
    : ''

  const changeKind = (next: TransactionKind) => {
    if (next === kind) {
      return
    }
    setKind(next)
    // Категории приходов и расходов различаются — при смене типа выбор сбрасываем.
    setCategoryId(null)
  }

  const save = async () => {
    if (!transaction) {
      return
    }
    const kindChanged = kind !== transaction.kind
    const selectedCategory = effectiveCategoryId
      ? categories.find((item) => item.id === effectiveCategoryId)
      : !kindChanged && active.category_name
        ? categories.find(
            (item) =>
              item.name.trim().toLowerCase() ===
              (active.category_name ?? '').trim().toLowerCase(),
          )
        : undefined
    const nextCategoryId = selectedCategory?.id ?? null
    const nextCategoryName =
      selectedCategory?.name ??
      (kindChanged ? 'Прочее' : (active.category_name ?? 'Прочее'))
    const hasRealCategory =
      Boolean(selectedCategory) &&
      !UNREVIEWED_CATEGORY_NAMES.has(selectedCategory!.name.trim().toLowerCase())

    if (debtEnabled && !debtPersonName.trim()) {
      setError('Укажите имя человека, с которым расчёт')
      return
    }

    setSaving(true)
    setError('')
    try {
      await transactionService.update(transaction.id, {
        kind,
        category_id: nextCategoryId,
        category_name: nextCategoryName,
        comment,
        is_reviewed: hasRealCategory,
        ai_suggested_category: false,
      })

      try {
        if (debtEnabled) {
          await debtService.createFromTransaction(transaction.id, {
            person_name: debtPersonName.trim(),
            amount: Math.abs(transaction.amount),
            direction: debtDirection,
            note: comment.trim(),
          })
        } else if (existingDebtId) {
          await debtService.remove(existingDebtId)
          setExistingDebtId(null)
        }
      } catch (debtError) {
        setError(
          debtError instanceof Error ? debtError.message : 'Не удалось сохранить долг',
        )
        return
      }

      if (hasRealCategory) {
        // Уведомление операции закрываем только после успешного сохранения
        // с реальной категорией.
        await notificationService
          .markReadByTransaction(transaction.id)
          .catch(() => undefined)
      }

      const categoryChanged = nextCategoryId !== (transaction.category_id ?? null)
      const commentChanged = comment.trim() !== (transaction.comment ?? '').trim()
      const shouldLearn =
        hasRealCategory &&
        comment.trim() &&
        (categoryChanged ||
          commentChanged ||
          kindChanged ||
          !transaction.is_reviewed)
      if (shouldLearn) {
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
        <div className="mb-4 text-center">
          <RollingNumber
            value={Math.abs(active.amount) * (kind === 'income' ? 1 : -1)}
            showSign
            decimals={2}
            trimZeroDecimals
            suffix=" сом"
            className={
              kind === 'income'
                ? 'text-[34px] font-bold leading-none text-emerald-400'
                : 'text-[34px] font-bold leading-none text-red-400'
            }
          />
          {merchantLine ? (
            <p className="mt-1.5 text-[13px] text-zinc-500">{merchantLine}</p>
          ) : null}
        </div>

        <SegmentedControl
          value={kind}
          onChange={changeKind}
          compact
          className="mb-4"
          options={[
            { value: 'expense', label: 'Расход' },
            { value: 'income', label: 'Доход' },
          ]}
        />

        {active.ai_suggested_category && !active.is_reviewed && kind === active.kind ? (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl bg-amber-400/10 p-3.5 ring-1 ring-amber-400/20">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-amber-300">
              <Sparkles size={14} />
            </span>
            <p className="text-[13px] leading-relaxed text-amber-100">
              {'ИИ подобрал категорию по названию точки — подтвердите или впишите, что это было'}
            </p>
          </div>
        ) : null}

        <div ref={categorySectionRef}>
          <p className="mb-2 text-[13px] font-medium text-zinc-500">Категория</p>
          <CategoryPicker
            categories={categories}
            kind={kind}
            value={effectiveCategoryId}
            onChange={setCategoryId}
            onCreate={() => setNewCategoryOpen(true)}
          />
        </div>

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
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Что это?</span>
          <input
            ref={noteInputRef}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Например: Обед, такси, продукты..."
            className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
          />
        </label>

        {active.raw_text?.trim() ? (
          <details className="mt-4 rounded-2xl bg-zinc-800/60 px-4 py-3">
            <summary className="cursor-pointer select-none text-[13px] font-medium text-zinc-300">
              Текст уведомления
            </summary>
            <p className="mt-2 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-zinc-500">
              {active.raw_text}
            </p>
          </details>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-5 space-y-2">
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? 'Сохраняем…' : 'Сохранить'}
          </Button>
          <Button variant="danger" onClick={() => void remove()} disabled={saving}>
            Удалить
          </Button>
        </div>
      </BottomSheet>
      <NewCategorySheet
        open={newCategoryOpen && Boolean(transaction)}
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

export { TransactionEditSheet as TransactionSheet }
