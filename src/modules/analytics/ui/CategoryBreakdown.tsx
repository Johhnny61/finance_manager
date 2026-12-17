/**
 * Карта файла:
 * - CategoryBreakdown — интерактивный дашборд расходов: компактный донат + категории с прогресс-барами
 * - CategoryBreakdownSkeleton — скелетон на время загрузки периода
 */

import { ChevronRight, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { CategoryIcon } from '@/modules/categories'
import { categoryIdentityKey } from '@/shared/lib/categoryIdentity'
import { cn } from '@/shared/lib/cn'
import { formatDateLabel, formatKgsPlain } from '@/shared/lib/formatters'
import { SkeletonBlock, SkeletonText } from '@/shared/ui/Skeleton'
import type { CategoryBudgetHint, CategoryShare } from '../model/types'

const DONUT_SIZE = 144
const DONUT_STROKE = 14
const DONUT_RADIUS = 54
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

interface CategoryBreakdownProps {
  items: CategoryShare[]
  total: number
  onSelectCategory?: (item: CategoryShare) => void
  onManage?: () => void
  title?: string
  periodLabel?: string
  emptyMessage?: string
  /** Подсказки по месячным лимитам категорий (ключ — categoryIdentityKey). */
  budgetHints?: ReadonlyMap<string, CategoryBudgetHint>
}

function shareCategoryKey(item: CategoryShare): string {
  return categoryIdentityKey(item.category_id, item.category_name)
}

export function CategoryBreakdownSkeleton() {
  return (
    <section
      className="rounded-3xl bg-zinc-900 p-4"
      role="status"
      aria-label="Загрузка расходов по категориям"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold">
          <SkeletonText sample="Расходы по категориям" />
        </h3>
        <span className="text-[12px] text-zinc-500">
          <SkeletonText sample="1–16 дек" />
        </span>
      </div>
      <div className="mt-4 flex justify-center">
        <SkeletonBlock className="h-[144px] w-[144px] rounded-full" />
      </div>
      <div className="mt-5 space-y-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex items-center gap-3">
            <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <SkeletonBlock className="h-4 w-1/3" />
                <SkeletonBlock className="h-4 w-16 shrink-0" />
              </div>
              <SkeletonBlock className="h-1.5 w-full rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function CategoryBreakdown({
  items,
  total,
  onSelectCategory,
  onManage,
  title = 'Расходы по категориям',
  periodLabel,
  emptyMessage = 'Расходов за выбранный период нет',
  budgetHints,
}: CategoryBreakdownProps) {
  const positiveItems = useMemo(() => items.filter((item) => item.amount > 0), [items])

  return (
    <section className="rounded-3xl bg-zinc-900 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h3>
        <div className="flex shrink-0 items-center gap-2">
          {periodLabel ? (
            <span className="text-[12px] text-zinc-500">{periodLabel}</span>
          ) : null}
          {onManage ? (
            <button
              type="button"
              aria-label="Настроить категории"
              onClick={onManage}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800/70 text-zinc-300 transition-transform duration-150 active:scale-95"
            >
              <Settings2 size={15} />
            </button>
          ) : null}
        </div>
      </div>

      {positiveItems.length === 0 ? (
        <div className="px-4 py-8 text-center text-[14px] text-zinc-500">{emptyMessage}</div>
      ) : (
        <>
          <div className="relative mx-auto mt-4 flex h-[144px] w-[144px] items-center justify-center">
            <CategoryDonut items={positiveItems} total={total} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4">
              <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">
                Расходы
              </span>
              <span className="mt-0.5 flex max-w-[92px] items-center justify-center text-center text-[14px] font-bold leading-tight text-white">
                <RollingNumber
                  value={total}
                  decimals={2}
                  trimZeroDecimals
                  className="text-[14px] font-bold text-white"
                />
              </span>
              <span className="text-[10px] font-medium text-zinc-500">сом</span>
            </div>
          </div>

          <div className="mt-4 space-y-1">
            {positiveItems.map((item) => {
              const interactive = Boolean(onSelectCategory) && item.amount > 0
              const budgetHint = budgetHints?.get(shareCategoryKey(item))
              return (
                <button
                  key={shareCategoryKey(item)}
                  type="button"
                  disabled={!interactive}
                  onClick={() => onSelectCategory?.(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left',
                    interactive && 'transition-transform duration-150 active:scale-[0.97]',
                    budgetHint?.willExhaust &&
                      (budgetHint.level === 'danger'
                        ? 'bg-red-500/8 ring-1 ring-red-500/25'
                        : 'bg-amber-400/8 ring-1 ring-amber-400/25'),
                  )}
                >
                  <CategoryIcon
                    name={item.icon ?? 'circle-ellipsis'}
                    color={item.color}
                    size={16}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[14px] font-medium text-zinc-100">
                        {item.category_name}
                      </span>
                      <span className="shrink-0 text-[14px] font-semibold text-zinc-100">
                        <RollingNumber
                          value={item.amount}
                          decimals={2}
                          trimZeroDecimals
                          suffix=" сом"
                          className="text-[14px] font-semibold text-zinc-100"
                        />
                      </span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-800">
                        <span
                          className="block h-full rounded-full transition-[width] duration-500 ease-out"
                          style={{
                            width: `${Math.min(Math.max(item.share * 100, 4), 100)}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </span>
                      <span className="flex w-9 shrink-0 items-center justify-end text-[11px] text-zinc-500">
                        <RollingNumber
                          value={Math.round(item.share * 100)}
                          suffix="%"
                          durationMs={420}
                          staggerMs={16}
                          className="text-[11px] text-zinc-500"
                        />
                      </span>
                    </span>
                    {budgetHint ? (
                      <span className="mt-1.5 block text-[11px] leading-snug text-zinc-500">
                        Лимит {formatKgsPlain(budgetHint.monthly_limit)} · потрачено{' '}
                        {formatKgsPlain(budgetHint.spent)}
                        {budgetHint.willExhaust ? (
                          <span
                            className={cn(
                              'mt-0.5 block font-medium',
                              budgetHint.level === 'danger'
                                ? 'text-red-400'
                                : 'text-amber-300',
                            )}
                          >
                            {budgetHint.exhaustionDate
                              ? `Бюджет кончится ~${formatDateLabel(budgetHint.exhaustionDate)}`
                              : 'Бюджет уже исчерпан'}
                            {budgetHint.shortfallDays > 0
                              ? ` — не хватит ${budgetHint.shortfallDays} дн. до конца месяца`
                              : ''}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  {interactive ? <ChevronRight size={15} className="shrink-0 text-zinc-600" /> : null}
                </button>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}

interface CategoryDonutProps {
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

function CategoryDonut({ items, total }: CategoryDonutProps) {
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

  const segments = useMemo(() => {
    const sum = total > 0 ? total : items.reduce((acc, item) => acc + item.amount, 0)
    const visualGap = 3
    const reservedGap = items.length > 1 ? DONUT_STROKE + visualGap : 0

    return items.reduce<{ list: DonutSegment[]; cumulative: number }>(
      (acc, item, index) => {
        const rawLength = sum > 0 ? (item.amount / sum) * DONUT_CIRCUMFERENCE : 0
        const length =
          items.length > 1 ? Math.max(rawLength - reservedGap, 0.5) : Math.max(rawLength, 0)
        const start = acc.cumulative + (items.length > 1 ? reservedGap / 2 : 0)
        acc.cumulative += rawLength
        acc.list.push({
          key: `${shareCategoryKey(item)}-${index}`,
          color: item.color,
          length,
          angle: (start / DONUT_CIRCUMFERENCE) * 360,
          delay: Math.min(index, 8) * 60,
        })
        return acc
      },
      { list: [], cumulative: 0 },
    ).list
  }, [items, total])

  return (
    <svg
      width={DONUT_SIZE}
      height={DONUT_SIZE}
      viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
      className="h-[144px] w-[144px] -rotate-90"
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
            transition: `stroke-dashoffset 650ms cubic-bezier(0.32, 0.72, 0, 1) ${segment.delay}ms`,
          }}
        />
      ))}
    </svg>
  )
}
