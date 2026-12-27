import { X } from 'lucide-react'
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/shared/lib/cn'
import { SHEET_TRANSITION_MS } from '@/shared/lib/usePresence'
import { useScrollLock } from '@/shared/lib/useScrollLock'

const SHEET_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const SHEET_TRANSITION = `${SHEET_TRANSITION_MS}ms ${SHEET_EASING}`
const SHEET_MAX_HEIGHT = 'calc(100% - env(safe-area-inset-top) - 12px)'
const SHEET_COMPACT_MAX_HEIGHT =
  'min(85dvh, calc(100% - env(safe-area-inset-top) - 12px))'

const SHEET_OVERLAY_STYLE = {
  top: 'var(--vv-offset-top, 0px)',
  height: 'var(--vv-height, 100dvh)',
} as const

/** Стек открытых шторок: Escape всегда закрывает верхнюю. */
const openSheets: symbol[] = []

interface BottomSheetProps {
  open: boolean
  title: ReactNode
  onClose: () => void
  children: ReactNode
  className?: string
  contentClassName?: string
  zIndexClassName?: string
  showCloseButton?: boolean
  ariaLabelledBy?: string
  /** Фиксирует полную высоту шторки, чтобы контент не менял её при загрузке. */
  fullHeight?: boolean
  /** Компактная шторка по контенту с ограничением высоты 85dvh. */
  compact?: boolean
  /** Максимальная высота панели (CSS-длина), например '82dvh'. */
  maxHeight?: string
}

interface DragState {
  pointerId: number
  startY: number
  lastY: number
  lastTime: number
  velocity: number
}

export function BottomSheet({
  open,
  title,
  onClose,
  children,
  className,
  contentClassName,
  zIndexClassName = 'z-50',
  showCloseButton = true,
  ariaLabelledBy,
  fullHeight = false,
  compact = false,
  maxHeight,
}: BottomSheetProps) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [dragY, setDragY] = useState(0)

  const sheetIdRef = useRef<symbol>(Symbol('bottom-sheet'))
  const mountedRef = useRef(open)
  const onCloseRef = useRef(onClose)
  const panelRef = useRef<HTMLDivElement | null>(null)

  useScrollLock(open)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const dragRef = useRef<DragState | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)

  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setMounted(true)
      setDragY(0)
      setDragging(false)
    } else {
      setVisible(false)
      setDragging(false)
    }
  }

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }

    if (open) {
      mountedRef.current = true

      let secondFrame = 0
      rafRef.current = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(() => {
          setVisible(true)
        })
        rafRef.current = secondFrame
      })

      return () => {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current)
          rafRef.current = null
        }
        if (secondFrame) {
          window.cancelAnimationFrame(secondFrame)
        }
      }
    }

    if (!mountedRef.current) {
      return
    }

    closeTimerRef.current = window.setTimeout(() => {
      mountedRef.current = false
      setMounted(false)
      closeTimerRef.current = null
    }, SHEET_TRANSITION_MS)

    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }

    const id = sheetIdRef.current
    openSheets.push(id)

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && openSheets[openSheets.length - 1] === id) {
        onCloseRef.current()
      }
    }

    window.addEventListener('keydown', onKey)

    return () => {
      const index = openSheets.indexOf(id)
      if (index >= 0) {
        openSheets.splice(index, 1)
      }

      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!mounted && !open) {
    return null
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!open || (event.pointerType === 'mouse' && event.button !== 0)) {
      return
    }

    const now = performance.now()
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: now,
      velocity: 0,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragging(true)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) {
      return
    }

    const now = performance.now()
    const elapsed = now - state.lastTime
    if (elapsed > 0) {
      state.velocity = (event.clientY - state.lastY) / elapsed
      state.lastY = event.clientY
      state.lastTime = now
    }

    setDragY(Math.max(0, event.clientY - state.startY))
  }

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) {
      return
    }

    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // pointer capture мог уже освободиться
    }
    setDragging(false)

    const offset = Math.max(0, event.clientY - state.startY)
    if (offset > 96 || state.velocity > 0.55) {
      onCloseRef.current()
      return
    }

    setDragY(0)
  }

  const cancelDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) {
      return
    }
    dragRef.current = null
    setDragging(false)
    setDragY(0)
  }

  // Один переход из закрытого положения сразу в целевое: без промежуточных
  // snapPoints. Закрытое состояние смещается на 100% собственной высоты панели.
  const panelTransform = visible
    ? dragY > 0
      ? `translate3d(0, ${dragY}px, 0)`
      : 'translate3d(0, 0, 0)'
    : 'translate3d(0, 100%, 0)'
  const backdropOpacity = visible ? Math.max(0, 1 - dragY / 420) : 0

  const panelMaxHeight = maxHeight
    ? `min(${maxHeight}, ${SHEET_MAX_HEIGHT})`
    : compact
      ? SHEET_COMPACT_MAX_HEIGHT
      : SHEET_MAX_HEIGHT
  const contentOverflowClass = contentClassName?.includes('overflow')
    ? ''
    : 'overflow-y-auto'

  return createPortal(
    <div
      className={cn(
        'fixed inset-x-0 flex items-end justify-center',
        zIndexClassName,
        !visible && 'pointer-events-none',
      )}
      style={SHEET_OVERLAY_STYLE}
    >
      <button
        type="button"
        aria-label="Закрыть"
        tabIndex={-1}
        onClick={() => onCloseRef.current()}
        className="absolute inset-0 touch-none bg-black/75 backdrop-blur-sm"
        style={{
          opacity: backdropOpacity,
          transition: dragging ? 'none' : `opacity ${SHEET_TRANSITION}`,
          touchAction: 'none',
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        aria-labelledby={ariaLabelledBy}
        className={cn(
          'relative flex w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-zinc-900 shadow-2xl',
          fullHeight && 'max-h-none',
          className,
        )}
        style={{
          ...(fullHeight ? { height: SHEET_MAX_HEIGHT } : { maxHeight: panelMaxHeight }),
          transform: panelTransform,
          transition: dragging ? 'none' : `transform ${SHEET_TRANSITION}`,
          willChange: 'transform',
          backfaceVisibility: 'hidden',
        }}
      >
        <div
          className="shrink-0 touch-none select-none"
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={cancelDrag}
        >
          <div className="flex justify-center pb-1 pt-3">
            <div className="h-1.5 w-12 rounded-full bg-zinc-700" />
          </div>
          <div className={cn('px-5 pb-3 pt-1', typeof title === 'string' && 'text-center')}>
            {typeof title === 'string' ? (
              <h2 className="px-10 text-[17px] font-semibold">{title}</h2>
            ) : (
              title
            )}
          </div>
        </div>

        {showCloseButton ? (
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => onCloseRef.current()}
            className="absolute right-4 top-3.5 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-zinc-800 text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
          >
            <X size={17} />
          </button>
        ) : null}

        <div
          className={cn(
            'min-h-0 flex-1 overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]',
            contentOverflowClass,
            contentClassName,
          )}
          style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}
