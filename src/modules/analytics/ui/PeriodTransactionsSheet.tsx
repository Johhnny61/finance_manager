import type { Category } from '@/modules/categories'
import { TransactionList, type Transaction } from '@/modules/transactions'
import { formatKgsPlain } from '@/shared/lib/formatters'
import { usePresence } from '@/shared/lib/usePresence'
import { BottomSheet } from '@/shared/ui/BottomSheet'

interface PeriodTransactionsSheetProps {
  open: boolean
  title: string
  subtitle?: string
  transactions: Transaction[]
  categories: Category[]
  emptyMessage?: string
  onClose: () => void
  onSelectTransaction: (transaction: Transaction) => void
  onSelectCategory?: (transaction: Transaction) => void
}

export function PeriodTransactionsSheet(props: PeriodTransactionsSheetProps) {
  const present = usePresence(props.open)

  if (!present) {
    return null
  }

  return <PeriodTransactionsSheetContent {...props} />
}

function PeriodTransactionsSheetContent({
  open,
  title,
  subtitle,
  transactions,
  categories,
  emptyMessage,
  onClose,
  onSelectTransaction,
  onSelectCategory,
}: PeriodTransactionsSheetProps) {
  const total = transactions.reduce((sum, transaction) => sum + transaction.amount, 0)

  return (
    <BottomSheet open={open} title={title} onClose={onClose} fullHeight>
      <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-black/25 px-4 py-3">
        <div className="min-w-0">
          {subtitle ? <p className="truncate text-[12px] text-zinc-500">{subtitle}</p> : null}
          <p className="mt-0.5 text-[14px] font-semibold text-zinc-200">
            {transactions.length === 0
              ? 'Нет операций'
              : `Операций: ${transactions.length}`}
          </p>
        </div>
        {transactions.length > 0 ? (
          <p className="shrink-0 text-[15px] font-semibold tabular-nums text-zinc-100">
            {formatKgsPlain(total)}
          </p>
        ) : null}
      </div>

      <div className="rounded-3xl bg-black/25 p-1.5">
        <TransactionList
          transactions={transactions}
          categories={categories}
          onSelect={onSelectTransaction}
          onSelectCategory={onSelectCategory}
          emptyMessage={emptyMessage ?? 'За выбранный период операций нет'}
        />
      </div>
    </BottomSheet>
  )
}
