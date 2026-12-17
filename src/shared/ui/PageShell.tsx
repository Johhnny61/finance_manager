/**
 * Карта файла:
 * - PageShell — полноэкранная оболочка страницы с обычным скроллом документа
 *   и safe-area отступами сверху/снизу.
 */

import type { ReactNode } from 'react'
import { cn } from '@/shared/lib/cn'

interface PageShellProps {
  children: ReactNode
  className?: string
  contentClassName?: string
  paddingXClassName?: string
  /** Отступ под парящий нижний навбар. */
  withBottomNav?: boolean
}

export function PageShell({
  children,
  className,
  contentClassName,
  paddingXClassName = 'px-5',
  withBottomNav = true,
}: PageShellProps) {
  return (
    <main className={cn('w-full bg-black', className)}>
      <div
        className={cn(
          'min-h-[100svh] w-full pt-[max(env(safe-area-inset-top),16px)]',
          paddingXClassName,
          withBottomNav
            ? 'pb-[calc(112px_+_env(safe-area-inset-bottom))]'
            : 'pb-[max(2rem,env(safe-area-inset-bottom))]',
          contentClassName,
        )}
      >
        {children}
      </div>
    </main>
  )
}
