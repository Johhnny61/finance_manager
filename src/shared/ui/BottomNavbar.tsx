/**
 * Карта файла:
 * - BottomNavbar — парящий нижний навбар с 5 вкладками (iOS-стиль)
 * - Скользящая пилюля + pointer scrubbing: палец ведёт по вкладкам, при отпускании открывается выбранная
 * - NavItem — описание вкладки: путь, подпись и иконка
 */

import { HandCoins, History, Home, PiggyBank, QrCode } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { to: '/savings', label: 'Копилка', icon: PiggyBank },
  { to: '/history', label: 'История', icon: History },
  { to: '/', label: 'Главная', icon: Home },
  { to: '/qr', label: 'QR и Сплит', icon: QrCode },
  { to: '/debts', label: 'Долги', icon: HandCoins },
]

/** Для корня — точное совпадение, для остальных — совпадение или префикс. */
function isActivePath(pathname: string, to: string): boolean {
  if (to === '/') {
    return pathname === '/'
  }
  return pathname === to || pathname.startsWith(`${to}/`)
}

export function BottomNavbar() {
  const location = useLocation()
  const navigate = useNavigate()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const scrubbingRef = useRef(false)
  const pointerIdRef = useRef<number | null>(null)
  const previewRef = useRef<number | null>(null)

  const activeIndex = NAV_ITEMS.findIndex((item) => isActivePath(location.pathname, item.to))
  const pillIndex = previewIndex ?? (activeIndex >= 0 ? activeIndex : 0)
  const pillVisible = previewIndex !== null || activeIndex >= 0

  const indexFromClientX = (clientX: number): number => {
    const element = containerRef.current
    if (!element) {
      return 0
    }
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0) {
      return 0
    }
    const raw = Math.floor((clientX - rect.left) / (rect.width / NAV_ITEMS.length))
    return Math.min(Math.max(raw, 0), NAV_ITEMS.length - 1)
  }

  const resetScrub = () => {
    scrubbingRef.current = false
    pointerIdRef.current = null
    previewRef.current = null
    setPreviewIndex(null)
  }

  const activate = (index: number) => {
    const item = NAV_ITEMS[index]
    if (!item) {
      return
    }
    triggerHaptic('selection')
    if (!isActivePath(location.pathname, item.to)) {
      navigate(item.to)
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }

    const index = indexFromClientX(event.clientX)

    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // Safari может не отдать capture — scrubbing продолжит работать без него.
    }

    scrubbingRef.current = true
    pointerIdRef.current = event.pointerId
    previewRef.current = index
    setPreviewIndex(index)
    triggerHaptic('selection')
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || pointerIdRef.current !== event.pointerId) {
      return
    }

    const index = indexFromClientX(event.clientX)
    if (index === previewRef.current) {
      return
    }

    previewRef.current = index
    setPreviewIndex(index)
    triggerHaptic('selection')
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || pointerIdRef.current !== event.pointerId) {
      return
    }

    const index = indexFromClientX(event.clientX)

    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // pointer capture мог уже освободиться
    }

    resetScrub()

    const item = NAV_ITEMS[index]
    if (item && !isActivePath(location.pathname, item.to)) {
      navigate(item.to)
    }
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) {
      return
    }
    resetScrub()
  }

  return (
    // Навбар рендерится в TabLayout и фиксирован на всех пяти вкладках.
    <nav
      aria-label="Основная навигация"
      data-keyboard-hide=""
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-[max(env(safe-area-inset-bottom),12px)] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
    >
      <div
        ref={containerRef}
        className="pointer-events-auto relative mx-auto flex max-w-lg touch-none select-none items-stretch rounded-full border border-white/10 bg-zinc-950/55 p-1.5 shadow-2xl backdrop-blur-2xl"
        style={{ touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-1.5 left-1.5 rounded-full bg-white/10 transition-[transform,opacity] duration-300 [transition-timing-function:var(--ease-ios)]',
            !pillVisible && 'opacity-0',
          )}
          style={{
            width: 'calc((100% - 0.75rem) / 5)',
            transform: `translateX(${pillIndex * 100}%)`,
          }}
        />

        {NAV_ITEMS.map((item, index) => {
          const active = isActivePath(location.pathname, item.to)
          const highlighted = previewIndex === null ? active : previewIndex === index
          const Icon = item.icon

          return (
            <button
              key={item.to}
              type="button"
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={(event) => {
                // Обычные тапы обрабатывает pointerup; click нужен только клавиатуре/AT.
                if (event.detail === 0) {
                  activate(index)
                }
              }}
              className={cn(
                'relative z-10 flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full px-1 py-2 transition-colors duration-200',
                highlighted ? 'text-white' : 'text-zinc-400/75',
              )}
            >
              <Icon
                size={20}
                strokeWidth={highlighted ? 2.4 : 2}
                className={cn(
                  'transition-transform duration-200',
                  highlighted ? 'scale-110' : 'scale-100',
                )}
              />
              <span
                className={cn(
                  'whitespace-nowrap text-[10px] leading-none transition-colors duration-200',
                  highlighted ? 'font-semibold' : 'font-medium',
                )}
              >
                {item.label}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
