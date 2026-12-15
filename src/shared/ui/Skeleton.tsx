import { cn } from '@/shared/lib/cn'

const SKELETON_PULSE_CLASS = 'animate-pulse bg-zinc-800/80'
const SKELETON_CLASS = `${SKELETON_PULSE_CLASS} rounded-xl`

function hasCustomRadius(className?: string): boolean {
  return (
    className
      ?.split(/\s+/)
      .some((part) => /(^|:)rounded(?:-|$)/.test(part)) ?? false
  )
}

interface SkeletonBlockProps {
  className?: string
}

/** Пульсирующий скелетон-блок без текстового содержимого. */
export function SkeletonBlock({ className }: SkeletonBlockProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'block',
        SKELETON_PULSE_CLASS,
        !hasCustomRadius(className) && 'rounded-xl',
        className,
      )}
    />
  )
}

interface SkeletonTextProps {
  /** Невидимый образец текста: сохраняет точную высоту и ширину строки. */
  sample: string
  className?: string
}

/** Скелетон, точно повторяющий метрики реального текста. */
export function SkeletonText({ sample, className }: SkeletonTextProps) {
  return (
    <span aria-hidden="true" className={cn('relative inline-block max-w-full align-baseline', className)}>
      <span className="invisible whitespace-pre">{sample}</span>
      <span className={cn('absolute inset-0', SKELETON_CLASS)} />
    </span>
  )
}
