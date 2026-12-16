import { CategoryIcon } from '@/modules/categories'
import type { Category } from '@/modules/categories'
import { Amount } from '@/shared/ui/Amount'
import type { Transaction } from '../model/types'

interface TransactionRowProps {
  transaction: Transaction
  category: Category | undefined
  onClick: () => void
  onSelectCategory?: () => void
}

const UNSORTED_NAMES = new Set(['не разобрано', 'без категории'])

function hasCategory(transaction: Transaction, category: Category | undefined): boolean {
  if (category) {
    return true
  }
  const name = transaction.category_name?.trim()
  return Boolean(name && !UNSORTED_NAMES.has(name.toLowerCase()))
}

export function TransactionRow({
  transaction,
  category,
  onClick,
  onSelectCategory,
}: TransactionRowProps) {
  const categorized = hasCategory(transaction, category)
  const categoryName = category?.name ?? transaction.category_name?.trim()
  const comment = transaction.comment?.trim() ?? ''
  const rawText = transaction.raw_text?.trim() ?? ''
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
  const visibleComment =
    comment && (!rawText || normalize(comment) !== normalize(rawText))
      ? comment
      : ''
  const merchant = transaction.merchant_name?.trim() ?? ''
  const title =
    categorized && categoryName
      ? categoryName
      : merchant || visibleComment || 'Операция'
  const subtitle = categorized
    ? visibleComment || timeLabel(transaction.occurred_at)
    : merchant && visibleComment
      ? visibleComment
      : timeLabel(transaction.occurred_at)

  return (
    <div className="px-1 py-3">
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 text-left transition-transform duration-150 active:scale-[0.97]"
      >
        <CategoryIcon
          name={category?.icon ?? 'circle-ellipsis'}
          color={category?.color ?? '#71717a'}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium">{title}</span>
          <span className="block truncate text-[13px] text-zinc-500">{subtitle}</span>
        </span>
        <Amount value={transaction.amount} kind={transaction.kind} signed size="sm" />
      </button>
      {!categorized ? (
        <div className="mt-1.5 pl-[52px]">
          {onSelectCategory ? (
            <button
              type="button"
              onClick={onSelectCategory}
              className="rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition-transform duration-150 active:scale-[0.97]"
            >
              Без категории
            </button>
          ) : (
            <span className="inline-flex rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
              Без категории
            </span>
          )}
        </div>
      ) : null}
    </div>
  )
}

function timeLabel(occurredAt: string): string {
  return new Date(occurredAt).toLocaleTimeString('ru-KG', {
    hour: '2-digit',
    minute: '2-digit',
  })
}
