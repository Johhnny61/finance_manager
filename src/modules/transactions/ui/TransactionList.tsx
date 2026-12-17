import { useMemo } from 'react'
import { RollingNumber } from '@/components/ui/RollingNumber'
import type { Category } from '@/modules/categories'
import { formatDayHeading, formatWeekday, toDateKey } from '@/shared/lib/formatters'
import { countsInExpense } from '@/shared/lib/transactionRules'
import { SkeletonBlock, SkeletonText } from '@/shared/ui/Skeleton'
import type { Transaction } from '../model/types'
import { TransactionRow } from './TransactionRow'

interface TransactionListProps {
  transactions: Transaction[]
  categories: Category[]
  onSelect: (transaction: Transaction) => void
  onSelectCategory?: (transaction: Transaction) => void
  emptyMessage?: string
}

interface TransactionDayGroup {
  key: string
  items: Transaction[]
  expense: number
}

export function TransactionListSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Загрузка операций">
      {[0, 1].map((group) => (
        <section key={group}>
          <div className="mb-1 flex items-baseline justify-between gap-3 px-1">
            <div className="flex min-w-0 items-baseline gap-2">
              <h3 className="text-[13px] font-semibold text-zinc-500">
                <SkeletonText sample="Сегодня" />
              </h3>
              <span className="text-[12px] text-zinc-600">
                <SkeletonText sample="пн" />
              </span>
            </div>
            <span className="text-[12px] text-zinc-600">
              <SkeletonText sample="−2 500 сом" />
            </span>
          </div>
          <div className="rounded-3xl bg-zinc-900 px-3">
            {[0, 1].map((row) => (
              <div key={row} className={row === 0 ? '' : 'border-t border-zinc-800'}>
                <div className="flex w-full items-center gap-3 px-1 py-3">
                  <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <SkeletonBlock className="h-5 w-1/2" />
                    <SkeletonBlock className="h-4 w-1/3" />
                  </span>
                  <SkeletonBlock className="h-4 w-16 shrink-0" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function groupByDay(transactions: Transaction[]): TransactionDayGroup[] {
  const sorted = transactions.toSorted(
    (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
  )
  const groups = new Map<string, Transaction[]>()

  for (const transaction of sorted) {
    const key = toDateKey(transaction.occurred_at)
    const current = groups.get(key) ?? []
    current.push(transaction)
    groups.set(key, current)
  }

  return [...groups.entries()]
    .map(([key, items]) => ({
      key,
      items,
      expense: items.reduce(
        (sum, transaction) =>
          sum + (countsInExpense(transaction) ? transaction.amount : 0),
        0,
      ),
    }))
    .toSorted((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0))
}

export function TransactionList({
  transactions,
  categories,
  onSelect,
  onSelectCategory,
  emptyMessage,
}: TransactionListProps) {
  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const groups = useMemo(() => groupByDay(transactions), [transactions])

  if (transactions.length === 0) {
    return (
      <div className="rounded-3xl bg-zinc-900 px-5 py-10 text-center text-[15px] text-zinc-500">
        {emptyMessage ?? 'Операций за этот месяц нет'}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {groups.map((group) => {
        const first = group.items[0]
        if (!first) {
          return null
        }

        return (
          <section key={group.key}>
            <div className="mb-1 flex items-baseline justify-between gap-3 px-1">
              <div className="flex min-w-0 items-baseline gap-2">
                <h3 className="min-w-0 truncate text-[13px] font-semibold text-zinc-500">
                  {formatDayHeading(first.occurred_at)}
                </h3>
                <span className="shrink-0 text-[12px] text-zinc-600">
                  {formatWeekday(first.occurred_at)}
                </span>
              </div>
              {group.expense > 0 ? (
                <RollingNumber
                  value={-group.expense}
                  decimals={2}
                  trimZeroDecimals
                  suffix=" сом"
                  className="shrink-0 self-center text-[12px] font-medium text-zinc-500"
                />
              ) : null}
            </div>
            <div className="rounded-3xl bg-zinc-900 px-3">
              {group.items.map((transaction, index) => (
                <div
                  key={transaction.id}
                  className={index === 0 ? '' : 'border-t border-zinc-800'}
                >
                  <TransactionRow
                    transaction={transaction}
                    category={
                      transaction.category_id
                        ? categoryMap.get(transaction.category_id)
                        : undefined
                    }
                    onClick={() => onSelect(transaction)}
                    onSelectCategory={
                      onSelectCategory ? () => onSelectCategory(transaction) : undefined
                    }
                  />
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
