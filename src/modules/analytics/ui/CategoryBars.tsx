import { RollingNumber } from '@/components/ui/RollingNumber'
import { SkeletonBlock, SkeletonText } from '@/shared/ui/Skeleton'
import type { MonthlySummary } from '../model/types'

interface CategoryBarsProps {
  summary: MonthlySummary
}

export function CategoryBarsSkeleton() {
  return (
    <div
      className="space-y-4 rounded-3xl bg-zinc-900 p-4"
      role="status"
      aria-label="Загрузка расходов по категориям"
    >
      <h3 className="text-[15px] font-semibold">
        <SkeletonText sample="Расходы по категориям" />
      </h3>
      {[0, 1, 2].map((index) => (
        <div key={index}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[13px]">
            <span className="text-zinc-300">
              <SkeletonText sample="Продукты" />
            </span>
            <span className="shrink-0 text-zinc-400">
              <SkeletonText sample="9 999 сом" />
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
            <SkeletonBlock className="h-full w-1/2 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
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
            <span className="shrink-0 text-zinc-400">
              <RollingNumber
                value={item.amount}
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className="text-zinc-400"
              />
            </span>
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
