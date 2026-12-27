/**
 * Карта файла:
 * - TypeBreakdownSheet — детализация прихода/расхода за месяц с кольцевой диаграммой
 */

import { Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Category } from '@/modules/categories'
import { TransactionList, useTransactions, type Transaction } from '@/modules/transactions'
import { categoryIdentityKey } from '@/shared/lib/categoryIdentity'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain, formatMonthTitle } from '@/shared/lib/formatters'
import { usePresence } from '@/shared/lib/usePresence'
import type { MoneyKind } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { SkeletonBlock } from '@/shared/ui/Skeleton'
import type { CategoryShare, MonthlySummary } from '../model/types'

const DONUT_SIZE = 180
const DONUT_STROKE = 16
const DONUT_RADIUS = 68
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS
const CHART_CONTAINER_CLASS = 'h-[180px] w-[180px] min-h-[180px] min-w-[180px] shrink-0'
const LIST_MIN_HEIGHT_CLASS = 'min-h-[92px]'

interface TypeBreakdownSheetProps {
  type: MoneyKind | null
  year: number
  month: number
  summary: MonthlySummary | null
  categories: Category[]
  onClose: () => void
  onSelectTransaction?: (transaction: Transaction) => void
}

interface TypeBreakdownContentProps extends Omit<TypeBreakdownSheetProps, 'type'> {
  type: MoneyKind
  open: boolean
}

function transactionCategoryKey(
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

function shareCategoryKey(item: CategoryShare): string {
  return categoryIdentityKey(item.category_id, item.category_name)
}

export function TypeBreakdownSheet(props: TypeBreakdownSheetProps) {
  const { type, ...rest } = props
  const open = type !== null
  const present = usePresence(open)
  const [lastType, setLastType] = useState<MoneyKind>(type ?? 'expense')

  if (type && type !== lastType) {
    setLastType(type)
  }

  if (!present) {
    return null
  }

  return <TypeBreakdownContent {...rest} type={type ?? lastType} open={open} />
}

function TypeBreakdownContent({
  open,
  type,
  year,
  month,
  summary,
  categories,
  onClose,
  onSelectTransaction,
}: TypeBreakdownContentProps) {
  const { transactions, loading } = useTransactions({ year, month, filter: type })
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const breakdown = useMemo(
    () =>
      type === 'income' ? (summary?.byIncomeCategory ?? []) : (summary?.byCategory ?? []),
    [summary, type],
  )
  const total = type === 'income' ? summary?.income ?? 0 : summary?.expense ?? 0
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

  const effectiveSelectedCategory =
    selectedCategory && breakdown.some((item) => shareCategoryKey(item) === selectedCategory)
      ? selectedCategory
      : null

  const selectedCategoryName = useMemo(() => {
    if (!effectiveSelectedCategory) {
      return null
    }
    return breakdown.find((item) => shareCategoryKey(item) === effectiveSelectedCategory)?.category_name ?? null
  }, [breakdown, effectiveSelectedCategory])

  const filteredTransactions = useMemo(() => {
    const query = search.trim().toLowerCase()

    return transactions.filter((transaction) => {
      if (
        effectiveSelectedCategory &&
        transactionCategoryKey(transaction, categoryById, categoryByName) !==
          effectiveSelectedCategory
      ) {
        return false
      }
      if (!query) {
        return true
      }

      const categoryName =
        (transaction.category_id ? categoryById.get(transaction.category_id)?.name : undefined) ??
        transaction.category_name ??
        ''

      return (
        transaction.comment.toLowerCase().includes(query) ||
        categoryName.toLowerCase().includes(query)
      )
    })
  }, [categoryById, categoryByName, effectiveSelectedCategory, search, transactions])

  const typeLabel = type === 'income' ? 'Приход' : 'Расход'
  const monthLabel = formatMonthTitle(year, month).toLocaleLowerCase('ru-RU')

  return (
    <BottomSheet open={open} title={`${typeLabel} за ${monthLabel}`} onClose={onClose} fullHeight>
      <div className="min-h-[240px] rounded-3xl bg-black/25 px-4 pb-4 pt-5">
        <div
          className={cn(
            'relative mx-auto flex items-center justify-center',
            CHART_CONTAINER_CLASS,
          )}
        >
          <DonutChart items={breakdown} total={total} />
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4">
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
              {typeLabel}
            </span>
            <span className="mt-1 max-w-[112px] text-center text-[15px] font-bold leading-tight tabular-nums text-white">
              {formatKgsPlain(total)}
            </span>
          </div>
        </div>

        <div className={cn('mt-1', LIST_MIN_HEIGHT_CLASS)}>
          {breakdown.length === 0 ? (
            <p className="text-center text-[13px] text-zinc-500">
              Операций за этот месяц нет
            </p>
          ) : (
            <>
              <p className="text-center text-[11px] text-zinc-500">
                Нажмите на категорию, чтобы отфильтровать список
              </p>
              <div className="mt-4 space-y-1.5">
                {breakdown.map((item) => {
                  const key = shareCategoryKey(item)
                  const selected = selectedCategory === key
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedCategory((current) => (current === key ? null : key))}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-transform duration-150 active:scale-[0.97]',
                        selected ? 'bg-zinc-800' : 'bg-black/20',
                      )}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-zinc-100">
                        {item.category_name}
                      </span>
                      <span className="w-10 shrink-0 text-right text-[13px] tabular-nums text-zinc-400">
                        {Math.round(item.share * 100)}%
                      </span>
                      <span className="shrink-0 text-right text-[14px] font-semibold tabular-nums text-zinc-200">
                        {formatKgsPlain(item.amount)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-5">
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Поиск по комментарию или категории"
            className="h-11 w-full rounded-2xl bg-zinc-800 pl-10 pr-10 text-[16px] text-white outline-none placeholder:text-zinc-600"
          />
          {search ? (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-zinc-700 text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>

        {selectedCategory ? (
          <div className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl bg-zinc-800/70 px-3 py-2 text-[12px]">
            <span className="min-w-0 truncate text-zinc-300">
              Категория: {selectedCategoryName ?? 'выбрана'}
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className="shrink-0 font-semibold text-white transition-transform duration-150 active:scale-[0.97]"
            >
              Сбросить
            </button>
          </div>
        ) : null}

        <div className="mt-4 min-h-[168px]">
          {loading ? (
            <div className="space-y-3 rounded-3xl bg-zinc-900 p-3" aria-label="Загрузка операций">
              {[0, 1, 2].map((index) => (
                <div key={index} className="flex items-center gap-3">
                  <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <SkeletonBlock className="h-4 w-1/2" />
                    <SkeletonBlock className="h-3 w-1/3" />
                  </div>
                  <SkeletonBlock className="h-4 w-16 shrink-0" />
                </div>
              ))}
            </div>
          ) : (
            <TransactionList
              transactions={filteredTransactions}
              categories={categories}
              onSelect={(transaction) => onSelectTransaction?.(transaction)}
              emptyMessage={
                search.trim() || selectedCategory
                  ? 'По выбранным условиям ничего не найдено'
                  : `Операций (${type === 'income' ? 'прихода' : 'расхода'}) за этот месяц нет`
              }
            />
          )}
        </div>
      </div>
    </BottomSheet>
  )
}

interface DonutChartProps {
  items: CategoryShare[]
  total: number
}

interface DonutSegment {
  key: string
  color: string
  length: number
  angle: number
  delay: number
}

function DonutChart({ items, total }: DonutChartProps) {
  const [animated, setAnimated] = useState(false)

  useEffect(() => {
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        setAnimated(true)
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame) {
        window.cancelAnimationFrame(secondFrame)
      }
    }
  }, [])

  const positiveItems = items.filter((item) => item.amount > 0)
  const sum = total > 0 ? total : positiveItems.reduce((acc, item) => acc + item.amount, 0)
  const visualGap = 3.5
  const reservedGap = positiveItems.length > 1 ? DONUT_STROKE + visualGap : 0

  const segments = positiveItems.reduce<{ list: DonutSegment[]; cumulative: number }>(
    (acc, item, index) => {
      const rawLength = sum > 0 ? (item.amount / sum) * DONUT_CIRCUMFERENCE : 0
      const length =
        positiveItems.length > 1
          ? Math.max(rawLength - reservedGap, 0.5)
          : Math.max(rawLength, 0)
      const start = acc.cumulative + (positiveItems.length > 1 ? reservedGap / 2 : 0)
      acc.cumulative += rawLength
      acc.list.push({
        key: `${shareCategoryKey(item)}-${index}`,
        color: item.color,
        length,
        angle: (start / DONUT_CIRCUMFERENCE) * 360,
        delay: Math.min(index, 8) * 70,
      })
      return acc
    },
    { list: [], cumulative: 0 },
  ).list

  return (
    <svg
      width={DONUT_SIZE}
      height={DONUT_SIZE}
      viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
      className={cn(CHART_CONTAINER_CLASS, '-rotate-90')}
      aria-hidden="true"
    >
      <circle
        cx={DONUT_SIZE / 2}
        cy={DONUT_SIZE / 2}
        r={DONUT_RADIUS}
        fill="none"
        stroke="#27272a"
        strokeWidth={DONUT_STROKE}
      />
      {segments.map((segment) => (
        <circle
          key={segment.key}
          cx={DONUT_SIZE / 2}
          cy={DONUT_SIZE / 2}
          r={DONUT_RADIUS}
          fill="none"
          stroke={segment.color}
          strokeWidth={DONUT_STROKE}
          strokeLinecap="round"
          strokeDasharray={`${DONUT_CIRCUMFERENCE} ${DONUT_CIRCUMFERENCE}`}
          transform={`rotate(${segment.angle} ${DONUT_SIZE / 2} ${DONUT_SIZE / 2})`}
          style={{
            strokeDashoffset: animated
              ? DONUT_CIRCUMFERENCE - segment.length
              : DONUT_CIRCUMFERENCE,
            transition: `stroke-dashoffset 700ms cubic-bezier(0.32, 0.72, 0, 1) ${segment.delay}ms`,
          }}
        />
      ))}
    </svg>
  )
}
