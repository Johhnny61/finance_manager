import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/shared/lib/cn'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
  children: ReactNode
}

export function Button({ variant = 'primary', className, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'h-12 w-full rounded-2xl px-4 text-[17px] font-semibold tracking-tight transition-transform duration-150 active:scale-[0.97] disabled:opacity-40',
        variant === 'primary' && 'bg-white text-black',
        variant === 'secondary' && 'bg-zinc-800 text-white',
        variant === 'danger' && 'bg-red-500/15 text-red-400',
        variant === 'ghost' && 'bg-transparent text-zinc-400',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
