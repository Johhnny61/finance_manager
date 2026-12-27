import { cn } from '@/shared/lib/cn'

interface SegmentedControlProps<T extends string> {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
  className?: string
  /** Компактный вариант: меньший шрифт для длинных подписей. */
  compact?: boolean
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  className,
  compact = false,
}: SegmentedControlProps<T>) {
  const columnsClass =
    options.length >= 4 ? 'grid-cols-4' : options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
  const count = Math.max(1, options.length)
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )

  return (
    <div
      className={cn('relative grid rounded-2xl bg-zinc-900 p-1', columnsClass, className)}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 left-1 top-1 rounded-xl bg-zinc-700 shadow-sm transition-transform duration-250 [transition-timing-function:var(--ease-ios)]"
        style={{
          width: `calc((100% - 0.5rem) / ${count})`,
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            'relative z-10 h-10 rounded-xl font-semibold transition-[transform,color] duration-150 active:scale-[0.97]',
            compact ? 'px-1 text-[12px] leading-tight min-[390px]:text-[13px]' : 'text-[15px]',
            value === option.value ? 'text-white' : 'text-zinc-400',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
