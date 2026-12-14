import { cn } from '@/shared/lib/cn'
import { formatKgs, formatSignedKgs } from '@/shared/lib/formatters'

interface AmountProps {
  value: number
  kind?: 'income' | 'expense' | 'neutral'
  signed?: boolean
  size?: 'sm' | 'md' | 'xl'
  className?: string
}

export function Amount({ value, kind = 'neutral', signed = false, size = 'md', className }: AmountProps) {
  const text =
    signed && (kind === 'income' || kind === 'expense') ? formatSignedKgs(value, kind) : formatKgs(value)

  return (
    <span
      className={cn(
        'tabular-nums tracking-tight',
        size === 'sm' && 'text-[15px] font-semibold',
        size === 'md' && 'text-[22px] font-semibold',
        size === 'xl' && 'text-[34px] font-bold leading-none',
        kind === 'income' && 'text-emerald-400',
        kind === 'expense' && 'text-red-400',
        kind === 'neutral' && 'text-white',
        className,
      )}
    >
      {text}
    </span>
  )
}
