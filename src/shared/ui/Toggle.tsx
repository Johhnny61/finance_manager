/**
 * Карта файла:
 * - Toggle — переключатель в стиле iOS
 */

import { cn } from '@/shared/lib/cn'

interface ToggleProps {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  ariaLabel: string
}

/** Рисует компактный iOS-switch. */
export function Toggle({ checked, disabled = false, onChange, ariaLabel }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors disabled:opacity-40',
        checked ? 'bg-emerald-500' : 'bg-zinc-700',
      )}
    >
      <span
        className={cn(
          'absolute top-[2px] left-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-transform',
          checked && 'translate-x-[20px]',
        )}
      />
    </button>
  )
}
