/**
 * Карта файла:
 * - PageShell — фиксированная оболочка вкладки с внутренним скроллом страницы
 *   (body не скроллится, поэтому клавиатура и таббар не дёргают layout на iOS).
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
    <div
      className={cn(
        'flex h-full min-h-0 flex-col overflow-hidden bg-black',
        className,
      )}
    >
      <div
        id="app-scroll"
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
        style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
      >
        <div
          className={cn(
            'mx-auto w-full max-w-lg pt-[max(1rem,env(safe-area-inset-top))]',
            paddingXClassName,
            withBottomNav
              ? 'pb-[calc(9rem_+_env(safe-area-inset-bottom))]'
              : 'pb-[max(2rem,env(safe-area-inset-bottom))]',
            contentClassName,
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
