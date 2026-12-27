import { type ReactNode, useEffect, useState } from 'react'
import { cn } from '@/shared/lib/cn'

interface FadeInProps {
  children: ReactNode
  className?: string
  /** Необязательная задержка в миллисекундах для каскадного появления. */
  delay?: number
}

/** Мягкое появление контента: лёгкий сдвиг вверх и fade за 220 мс. */
export function FadeIn({ children, className, delay = 0 }: FadeInProps) {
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
        'transition-[opacity,transform] duration-[220ms] [transition-timing-function:var(--ease-ios)]',
        shown ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0',
        className,
      )}
      style={delay > 0 ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  )
}
