import { type ReactNode, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/shared/lib/cn'

interface BottomSheetProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

export function BottomSheet({ open, title, onClose, children }: BottomSheetProps) {
  useEffect(() => {
    if (!open) {
      return
    }

    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = original
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) {
    return null
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button
        type="button"
        aria-label="Закрыть"
        className="absolute inset-0 bg-black/70"
        onClick={onClose}
      />
      <div
        className={cn(
          'relative w-full max-w-lg rounded-t-[28px] bg-zinc-900 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl',
        )}
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-zinc-700" />
        <h2 className="mb-4 text-center text-[17px] font-semibold">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}
