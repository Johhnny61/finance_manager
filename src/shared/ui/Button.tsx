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
        'h-12 w-full rounded-2xl px-4 text-[17px] font-semibold tracking-tight transition-[transform,background-color,color,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.97] disabled:opacity-40',
        variant === 'primary' && 'bg-white text-black hover:bg-zinc-100',
        variant === 'secondary' && 'bg-zinc-800 text-white hover:bg-zinc-700',
        variant === 'danger' && 'bg-red-500/15 text-red-400 hover:bg-red-500/20',
        variant === 'ghost' && 'bg-transparent text-zinc-400 hover:text-zinc-200',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
