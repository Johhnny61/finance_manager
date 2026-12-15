import type { Category } from '@/modules/categories'
import { formatDayHeading, formatWeekday, toDateKey } from '@/shared/lib/formatters'
import type { Transaction } from '../model/types'
import { TransactionRow } from './TransactionRow'

interface TransactionListProps {
  transactions: Transaction[]
  categories: Category[]
  onSelect: (transaction: Transaction) => void
  emptyMessage?: string
}

function groupByDay(transactions: Transaction[]): Array<{ key: string; items: Transaction[] }> {
  const groups = new Map<string, Transaction[]>()

  for (const transaction of transactions) {
    const key = toDateKey(transaction.occurred_at)
    const current = groups.get(key) ?? []
    current.push(transaction)
    groups.set(key, current)
  }

  return [...groups.entries()].map(([key, items]) => ({ key, items }))
}

export function TransactionList({
  transactions,
  categories,
  onSelect,
  emptyMessage,
}: TransactionListProps) {
  const categoryMap = new Map(categories.map((category) => [category.id, category]))
  const groups = groupByDay(transactions)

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
            <div className="mb-1 flex items-baseline justify-between px-1">
              <h3 className="text-[13px] font-semibold uppercase tracking-wide text-zinc-500">
                {formatDayHeading(first.occurred_at)}
              </h3>
              <span className="text-[12px] text-zinc-600">{formatWeekday(first.occurred_at)}</span>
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
