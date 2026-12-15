import { formatKgsPlain } from '@/shared/lib/formatters'
import type { MonthlySummary } from '../model/types'

interface CategoryBarsProps {
  summary: MonthlySummary
}

export function CategoryBars({ summary }: CategoryBarsProps) {
  if (summary.byCategory.length === 0) {
    return (
      <div className="rounded-3xl bg-zinc-900 px-4 py-8 text-center text-[14px] text-zinc-500">
        Расходов по категориям пока нет
      </div>
    )
  }

  return (
    <div className="space-y-4 rounded-3xl bg-zinc-900 p-4 transition-transform duration-150 active:scale-[0.97]">
      <h3 className="text-[15px] font-semibold">Расходы по категориям</h3>
      {summary.byCategory.map((item) => (
        <div key={item.category_id ?? item.category_name}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[13px]">
            <span className="truncate text-zinc-300">{item.category_name}</span>
            <span className="shrink-0 tabular-nums text-zinc-400">{formatKgsPlain(item.amount)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full transition-[width]"
              style={{ width: `${Math.max(item.share * 100, 4)}%`, backgroundColor: item.color }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}
