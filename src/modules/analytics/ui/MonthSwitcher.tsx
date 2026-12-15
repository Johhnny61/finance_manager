import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatMonthTitle } from '@/shared/lib/formatters'
import { IconButton } from '@/shared/ui/IconButton'

interface MonthSwitcherProps {
  year: number
  month: number
  onChange: (year: number, month: number) => void
  action?: ReactNode
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const date = new Date(year, month - 1 + delta, 1)
  return { year: date.getFullYear(), month: date.getMonth() + 1 }
}

export function MonthSwitcher({ year, month, onChange, action }: MonthSwitcherProps) {
  const prev = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)

  return (
    <div className="flex items-center gap-1">
      <IconButton aria-label="Предыдущий месяц" onClick={() => onChange(prev.year, prev.month)}>
        <ChevronLeft size={20} />
      </IconButton>
      <h2 className="min-w-0 flex-1 truncate text-center text-[16px] font-semibold tracking-tight transition-all duration-200 min-[380px]:text-[20px]">
        {formatMonthTitle(year, month)}
      </h2>
      {action ? <div className="shrink-0">{action}</div> : null}
      <IconButton aria-label="Следующий месяц" onClick={() => onChange(next.year, next.month)}>
        <ChevronRight size={20} />
      </IconButton>
    </div>
  )
}
