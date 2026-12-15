import { cn } from '@/shared/lib/cn'

interface SegmentedControlProps<T extends string> {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
}

export function SegmentedControl<T extends string>({ value, options, onChange }: SegmentedControlProps<T>) {
  return (
    <div className="grid grid-cols-2 rounded-2xl bg-zinc-900 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            'h-10 rounded-xl text-[15px] font-semibold transition-transform duration-150 active:scale-[0.97]',
            value === option.value ? 'bg-zinc-700 text-white' : 'text-zinc-400',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
