import { cn } from '@/shared/lib/cn'

/** Классы плавной маскировки суммы. */
export function balanceMaskClass(hidden: boolean): string {
  return cn(
    'transition-[filter,opacity] duration-300 ease-out',
    hidden && 'blur-md select-none opacity-70',
  )
}
