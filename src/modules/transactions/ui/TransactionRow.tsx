import { CategoryIcon } from '@/modules/categories'
import type { Category } from '@/modules/categories'
import { Amount } from '@/shared/ui/Amount'
import type { Transaction } from '../model/types'

interface TransactionRowProps {
  transaction: Transaction
  category: Category | undefined
  onClick: () => void
}

export function TransactionRow({ transaction, category, onClick }: TransactionRowProps) {
  const fallbackName = transaction.category_name?.trim()
  const title =
    category?.name ??
    (fallbackName ? fallbackName : undefined) ??
    (transaction.is_reviewed ? 'Без категории' : 'Не разобрано')
  const time = new Date(transaction.occurred_at).toLocaleTimeString('ru-KG', {
    hour: '2-digit',
    minute: '2-digit',
  })

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-1 py-3 text-left transition-transform duration-150 active:scale-[0.97]"
    >
      <CategoryIcon
        name={category?.icon ?? 'circle-ellipsis'}
        color={category?.color ?? '#71717a'}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[16px] font-medium">{title}</span>
          {!transaction.is_reviewed ? (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
              new
            </span>
          ) : null}
        </span>
        <span className="block truncate text-[13px] text-zinc-500">
          {transaction.comment || time}
        </span>
      </span>
      <Amount value={transaction.amount} kind={transaction.kind} signed size="sm" />
    </button>
  )
}
