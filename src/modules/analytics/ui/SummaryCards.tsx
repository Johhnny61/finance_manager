import { ChevronRight } from 'lucide-react'
import type { MoneyKind } from '@/shared/model/database'
import { Amount } from '@/shared/ui/Amount'
import { SkeletonText } from '@/shared/ui/Skeleton'
import type { MonthlySummary } from '../model/types'

interface SummaryCardsProps {
  summary: MonthlySummary
  onSelectType?: (kind: MoneyKind) => void
}

/** Скелетон карточек на время загрузки/смены месяца: совпадает по высоте с контентом. */
export function SummaryCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3" role="status" aria-label="Загрузка сводки за месяц">
      <div className="rounded-3xl bg-zinc-900 p-4">
        <p className="text-[13px] font-medium text-zinc-500">
          <SkeletonText sample="Приход" />
        </p>
        <span className="mt-2 block text-[22px] font-semibold text-zinc-100">
          <SkeletonText sample="99 999 сом" />
        </span>
      </div>
      <div className="rounded-3xl bg-zinc-900 p-4">
        <p className="text-[13px] font-medium text-zinc-500">
          <SkeletonText sample="Расход" />
        </p>
        <span className="mt-2 block text-[22px] font-semibold text-zinc-100">
          <SkeletonText sample="99 999 сом" />
        </span>
      </div>
      <div className="col-span-2 rounded-3xl bg-zinc-900 p-4">
        <p className="text-[13px] font-medium text-zinc-500">
          <SkeletonText sample="Баланс" />
        </p>
        <span className="mt-2 block text-[34px] font-bold leading-none text-zinc-100">
          <SkeletonText sample="999 999 сом" />
        </span>
      </div>
    </div>
  )
}

export function SummaryCards({ summary, onSelectType }: SummaryCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button
        type="button"
        onClick={() => onSelectType?.('income')}
        className="relative rounded-3xl bg-zinc-900 p-4 text-left transition-transform duration-150 active:scale-[0.97]"
      >
        <p className="text-[13px] font-medium text-zinc-500">Приход</p>
        <Amount className="mt-2 block" value={summary.income} kind="income" size="md" />
        <ChevronRight size={16} className="absolute right-3 top-3 text-zinc-600" />
      </button>
      <button
        type="button"
        onClick={() => onSelectType?.('expense')}
        className="relative rounded-3xl bg-zinc-900 p-4 text-left transition-transform duration-150 active:scale-[0.97]"
      >
        <p className="text-[13px] font-medium text-zinc-500">Расход</p>
        <Amount className="mt-2 block" value={summary.expense} kind="expense" size="md" />
        <ChevronRight size={16} className="absolute right-3 top-3 text-zinc-600" />
      </button>
      <article className="col-span-2 rounded-3xl bg-zinc-900 p-4">
        <p className="text-[13px] font-medium text-zinc-500">Баланс</p>
        <Amount
          className="mt-2 block"
          value={summary.balance}
          kind={summary.balance >= 0 ? 'income' : 'expense'}
          size="xl"
        />
      </article>
    </div>
  )
}
