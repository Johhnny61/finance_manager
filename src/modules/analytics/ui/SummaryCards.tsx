import { ChevronRight } from 'lucide-react'
import type { MoneyKind } from '@/shared/model/database'
import { Amount } from '@/shared/ui/Amount'
import type { MonthlySummary } from '../model/types'

interface SummaryCardsProps {
  summary: MonthlySummary
  onSelectType?: (kind: MoneyKind) => void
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
