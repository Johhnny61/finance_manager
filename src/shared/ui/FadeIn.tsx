import { type ReactNode, useEffect, useState } from 'react'
import { cn } from '@/shared/lib/cn'

interface FadeInProps {
  children: ReactNode
  className?: string
}

/** Мягкое появление контента: лёгкий сдвиг вверх и fade за 200 мс. */
export function FadeIn({ children, className }: FadeInProps) {
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setShown(true)
    })
    return () => {
      window.cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div
      className={cn(
        'transition-all duration-200 ease-out',
        shown ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0',
        className,
      )}
    >
      {children}
    </div>
  )
}
