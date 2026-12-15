import { Amount } from '@/shared/ui/Amount'
import type { MonthlySummary } from '../model/types'

interface SummaryCardsProps {
  summary: MonthlySummary
}

export function SummaryCards({ summary }: SummaryCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <article className="rounded-3xl bg-zinc-900 p-4 transition-transform duration-150 active:scale-[0.97]">
        <p className="text-[13px] font-medium text-zinc-500">Приход</p>
        <Amount className="mt-2 block" value={summary.income} kind="income" size="md" />
      </article>
      <article className="rounded-3xl bg-zinc-900 p-4 transition-transform duration-150 active:scale-[0.97]">
        <p className="text-[13px] font-medium text-zinc-500">Расход</p>
        <Amount className="mt-2 block" value={summary.expense} kind="expense" size="md" />
      </article>
      <article className="col-span-2 rounded-3xl bg-zinc-900 p-4 transition-transform duration-150 active:scale-[0.97]">
        <p className="text-[13px] font-medium text-zinc-500">Баланс</p>
        <Amount
          className="mt-2 block"
          value={Math.abs(summary.balance)}
          kind={summary.balance >= 0 ? 'income' : 'expense'}
          size="xl"
        />
      </article>
    </div>
  )
}
