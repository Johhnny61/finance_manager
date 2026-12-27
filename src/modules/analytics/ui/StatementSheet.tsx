/**
 * Карта файла:
 * - StatementSheet — выписка за выбранный период с iOS-барабаном дат, итогами и фильтрами
 */

import { useEffect, useMemo, useState } from 'react'
import type { Category } from '@/modules/categories'
import { TransactionList, transactionService, type Transaction } from '@/modules/transactions'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { categoryIdentityKey } from '@/shared/lib/categoryIdentity'
import { cn } from '@/shared/lib/cn'
import { formatKgs, toDateKey } from '@/shared/lib/formatters'
import { countsInExpense, countsInIncome, isDeclinedTransaction } from '@/shared/lib/transactionRules'
import { usePresence } from '@/shared/lib/usePresence'
import type { MoneyKind } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { WheelDatePicker } from './WheelDatePicker'
import {
  datePartsFromDate,
  datePartsToKey,
  daysInMonth,
  type DateParts,
} from './wheelDateUtils'

type StatementTypeFilter = 'all' | MoneyKind
type DateField = 'from' | 'to'
type PresetId = '7' | '30' | 'month'

interface StatementSheetProps {
  open: boolean
  initialYear: number
  initialMonth: number
  categories: Category[]
  onClose: () => void
  onSelectTransaction?: (transaction: Transaction) => void
}

interface CategoryChip {
  key: string
  name: string
  color: string
}

interface RangePreset {
  id: PresetId
  label: string
  from: DateParts
  to: DateParts
}

const SHORT_MONTHS = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
]

const STATEMENT_TYPE_OPTIONS: ReadonlyArray<{ value: StatementTypeFilter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'income', label: 'Приход' },
  { value: 'expense', label: 'Расход' },
]

function formatDateLabel(parts: DateParts): string {
  return `${parts.day} ${SHORT_MONTHS[parts.month - 1] ?? ''} ${parts.year}`
}

function statementCategoryKey(
  transaction: Transaction,
  categoryById: ReadonlyMap<string, Category>,
  categoryByName: ReadonlyMap<string, Category>,
): string {
  const rawName = transaction.category_name?.trim() ?? ''
  const resolved =
    (transaction.category_id
      ? categoryById.get(transaction.category_id)
      : undefined) ??
    (rawName ? categoryByName.get(rawName.toLowerCase()) : undefined)
  return categoryIdentityKey(
    resolved?.id ?? transaction.category_id,
    resolved?.name ?? transaction.category_name,
  )
}

export function StatementSheet(props: StatementSheetProps) {
  const present = usePresence(props.open)

  if (!present) {
    return null
  }

  return <StatementSheetContent {...props} />
}

function StatementSheetContent({
  open,
  initialYear,
  initialMonth,
  categories,
  onClose,
  onSelectTransaction,
}: StatementSheetProps) {
  const [today] = useState(() => datePartsFromDate(new Date()))
  const [from, setFrom] = useState<DateParts>(() => ({
    year: initialYear,
    month: initialMonth,
    day: 1,
  }))
  const [to, setTo] = useState<DateParts>(() => ({
    year: initialYear,
    month: initialMonth,
    day: daysInMonth(initialYear, initialMonth),
  }))
  const [activeField, setActiveField] = useState<DateField | null>(null)
  const [typeFilter, setTypeFilter] = useState<StatementTypeFilter>('all')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true

    const load = () => {
      void transactionService
        .list()
        .then((rows) => {
          if (active) {
            setTransactions(rows)
            setLoading(false)
          }
        })
        .catch(() => {
          if (active) {
            setLoading(false)
          }
        })
    }

    void load()
    const unsubscribe = subscribeFinanceChanges(load)

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const presets = useMemo<RangePreset[]>(() => {
    const lastDays = (count: number) => {
      const fromDate = new Date(today.year, today.month - 1, today.day - (count - 1))
      return { from: datePartsFromDate(fromDate), to: today }
    }

    return [
      { id: '7', label: '7 дней', ...lastDays(7) },
      { id: '30', label: '30 дней', ...lastDays(30) },
      {
        id: 'month',
        label: 'Весь месяц',
        from: { year: initialYear, month: initialMonth, day: 1 },
        to: {
          year: initialYear,
          month: initialMonth,
          day: daysInMonth(initialYear, initialMonth),
        },
      },
    ]
  }, [initialMonth, initialYear, today])

  const fromKey = datePartsToKey(from)
  const toKey = datePartsToKey(to)

  const rangeTransactions = useMemo(
    () =>
      transactions.filter((transaction) => {
        if (isDeclinedTransaction(transaction)) {
          return false
        }
        const key = toDateKey(transaction.occurred_at)
        return key >= fromKey && key <= toKey
      }),
    [fromKey, toKey, transactions],
  )

  const typeTransactions = useMemo(
    () =>
      typeFilter === 'all'
        ? rangeTransactions
        : rangeTransactions.filter((transaction) => transaction.kind === typeFilter),
    [rangeTransactions, typeFilter],
  )

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const categoryByName = useMemo(
    () =>
      new Map(
        categories.map((category) => [
          category.name.trim().toLowerCase(),
          category,
        ]),
      ),
    [categories],
  )

  const categoryChips = useMemo<CategoryChip[]>(() => {
    const chips = new Map<string, CategoryChip>()

    for (const transaction of typeTransactions) {
      const key = statementCategoryKey(transaction, categoryById, categoryByName)
      if (chips.has(key)) {
        continue
      }

      const rawName = transaction.category_name?.trim() ?? ''
      const category =
        (transaction.category_id
          ? categoryById.get(transaction.category_id)
          : undefined) ??
        (rawName ? categoryByName.get(rawName.toLowerCase()) : undefined)
      const fallbackName = rawName || 'Без категории'
      chips.set(key, {
        key,
        name: category?.name ?? fallbackName,
        color: category?.color ?? '#71717a',
      })
    }

    return [...chips.values()].toSorted((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [categoryById, categoryByName, typeTransactions])

  useEffect(() => {
    if (selectedCategory && !categoryChips.some((chip) => chip.key === selectedCategory)) {
      setSelectedCategory(null)
    }
  }, [categoryChips, selectedCategory])

  const visibleTransactions = useMemo(
    () =>
      selectedCategory
        ? typeTransactions.filter(
            (transaction) =>
              statementCategoryKey(transaction, categoryById, categoryByName) ===
              selectedCategory,
          )
        : typeTransactions,
    [categoryById, categoryByName, selectedCategory, typeTransactions],
  )

  const totals = useMemo(() => {
    let income = 0
    let expense = 0

    for (const transaction of visibleTransactions) {
      if (countsInIncome(transaction)) {
        income += transaction.amount
      } else if (countsInExpense(transaction)) {
        expense += transaction.amount
      }
    }

    return { income, expense, difference: income - expense }
  }, [visibleTransactions])

  const handleWheelChange = (next: DateParts) => {
    const nextKey = datePartsToKey(next)

    if (activeField === 'to') {
      setTo(next)
      setFrom((current) =>
        nextKey < datePartsToKey(current) ? next : current,
      )
      return
    }

    setFrom(next)
    setTo((current) =>
      nextKey > datePartsToKey(current) ? next : current,
    )
  }

  const wheelValue = activeField === 'to' ? to : from
  const differenceText =
    totals.difference > 0
      ? `+${formatKgs(totals.difference)}`
      : totals.difference < 0
        ? `−${formatKgs(Math.abs(totals.difference))}`
        : formatKgs(0)

  return (
    <BottomSheet open={open} title="Выписка за период" onClose={onClose} fullHeight>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-expanded={activeField === 'from'}
          onClick={() => setActiveField((current) => (current === 'from' ? null : 'from'))}
          className={cn(
            'rounded-2xl px-4 py-3 text-left transition-transform duration-150 active:scale-[0.97]',
            activeField === 'from' ? 'bg-zinc-800 ring-1 ring-white/15' : 'bg-black/25',
          )}
        >
          <span className="block text-[11px] font-medium text-zinc-500">Дата от</span>
          <span className="mt-0.5 block text-[15px] font-semibold tabular-nums text-zinc-100">
            {formatDateLabel(from)}
          </span>
        </button>
        <button
          type="button"
          aria-expanded={activeField === 'to'}
          onClick={() => setActiveField((current) => (current === 'to' ? null : 'to'))}
          className={cn(
            'rounded-2xl px-4 py-3 text-left transition-transform duration-150 active:scale-[0.97]',
            activeField === 'to' ? 'bg-zinc-800 ring-1 ring-white/15' : 'bg-black/25',
          )}
        >
          <span className="block text-[11px] font-medium text-zinc-500">Дата до</span>
          <span className="mt-0.5 block text-[15px] font-semibold tabular-nums text-zinc-100">
            {formatDateLabel(to)}
          </span>
        </button>
      </div>

      <div
        className={cn(
          'grid transition-[grid-template-rows] duration-300',
          activeField ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
        style={{ transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)' }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-3">
            <WheelDatePicker value={wheelValue} onChange={handleWheelChange} />
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {presets.map((preset) => {
          const active =
            datePartsToKey(preset.from) === fromKey && datePartsToKey(preset.to) === toKey
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setFrom(preset.from)
                setTo(preset.to)
              }}
              className={cn(
                'h-8 rounded-full px-3.5 text-[12px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                active ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300',
              )}
            >
              {preset.label}
            </button>
          )
        })}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="min-w-0 rounded-2xl bg-black/25 px-3 py-3">
          <p className="text-[11px] font-medium text-zinc-500">Приход</p>
          <p className="mt-1 truncate text-[13px] font-semibold tabular-nums text-emerald-400 min-[390px]:text-[15px]">
            {formatKgs(totals.income)}
          </p>
        </div>
        <div className="min-w-0 rounded-2xl bg-black/25 px-3 py-3">
          <p className="text-[11px] font-medium text-zinc-500">Расход</p>
          <p className="mt-1 truncate text-[13px] font-semibold tabular-nums text-red-400 min-[390px]:text-[15px]">
            {formatKgs(totals.expense)}
          </p>
        </div>
        <div className="min-w-0 rounded-2xl bg-black/25 px-3 py-3">
          <p className="text-[11px] font-medium text-zinc-500">Разница</p>
          <p
            className={cn(
              'mt-1 truncate text-[13px] font-semibold tabular-nums min-[390px]:text-[15px]',
              totals.difference > 0 && 'text-emerald-400',
              totals.difference < 0 && 'text-red-400',
              totals.difference === 0 && 'text-zinc-200',
            )}
          >
            {differenceText}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <SegmentedControl
          value={typeFilter}
          options={STATEMENT_TYPE_OPTIONS}
          onChange={(next) => {
            setTypeFilter(next)
            setSelectedCategory(null)
          }}
        />
      </div>

      <div className="no-scrollbar -mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory(null)}
          className={cn(
            'h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
            selectedCategory === null ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300',
          )}
        >
          Все категории
        </button>
        {categoryChips.map((chip) => {
          const selected = selectedCategory === chip.key
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() =>
                setSelectedCategory((current) => (current === chip.key ? null : chip.key))
              }
              className={cn(
                'flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                selected ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300',
              )}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: chip.color }}
              />
              {chip.name}
            </button>
          )
        })}
      </div>

      <div className="mb-3 mt-5 flex items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-semibold">Операции</h3>
        <span className="text-[12px] text-zinc-500">
          {loading ? 'Загрузка…' : `${visibleTransactions.length} шт.`}
        </span>
      </div>

      {loading ? (
        <div className="h-40 rounded-3xl bg-zinc-900" />
      ) : (
        <div className="rounded-3xl bg-black/25 p-1.5">
          <TransactionList
            transactions={visibleTransactions}
            categories={categories}
            onSelect={(transaction) => onSelectTransaction?.(transaction)}
            emptyMessage="За выбранный период операций нет"
          />
        </div>
      )}
    </BottomSheet>
  )
}
