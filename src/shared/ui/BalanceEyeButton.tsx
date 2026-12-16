/**
 * Карта файла:
 * - BalanceEyeButton — кнопка «глаз» для маскировки баланса на карточке
 */

import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/shared/lib/cn'

interface BalanceEyeButtonProps {
  hidden: boolean
  onToggle: () => void
  className?: string
}

export function BalanceEyeButton({ hidden, onToggle, className }: BalanceEyeButtonProps) {
  return (
    <button
      type="button"
      aria-label={hidden ? 'Показать баланс' : 'Скрыть баланс'}
      aria-pressed={hidden}
      onClick={onToggle}
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/5 text-zinc-400 transition-[transform,color] duration-150 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 active:scale-[0.97]',
        className,
      )}
    >
      {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  )
}

/** Классы плавной маскировки суммы. */
export function balanceMaskClass(hidden: boolean): string {
  return cn(
    'transition-[filter,opacity] duration-300 ease-out',
    hidden && 'blur-md select-none opacity-70',
  )
}
