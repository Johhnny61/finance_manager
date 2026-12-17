/**
 * Карта файла:
 * - QuickAddFab — раскрывающаяся кнопка «+» (Speed Dial) на главном экране
 * - Действия: голосовой ввод (сверху) и ручное добавление (слева)
 * - Расположена выше нижнего навбара, тактильный отклик на открытие/выбор
 */

import { Mic, PenLine, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'

interface QuickAddFabProps {
  onManual: () => void
  onVoice: () => void
}

const SPRING_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const ANIMATION_MS = 220

export function QuickAddFab({ onManual, onVoice }: QuickAddFabProps) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => {
    triggerHaptic('light')
    setOpen(false)
  }

  const toggle = () => {
    triggerHaptic('light')
    setOpen((current) => !current)
  }

  const select = (action: () => void) => {
    triggerHaptic('medium')
    setOpen(false)
    action()
  }

  return (
    <>
      <button
        type="button"
        aria-label="Закрыть меню добавления"
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        onClick={close}
        data-keyboard-hide=""
        className={cn(
          'fixed inset-0 z-40 touch-none bg-black/50 transition-opacity',
          open ? 'opacity-100 backdrop-blur-[2px]' : 'pointer-events-none opacity-0',
        )}
        style={{
          transitionDuration: `${ANIMATION_MS}ms`,
          transitionTimingFunction: SPRING_EASING,
        }}
      />

      <div
        data-keyboard-hide=""
        className="fixed bottom-[calc(5.25rem_+_env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-50 h-14 w-14"
      >
        <button
          type="button"
          aria-label="Добавить голосом"
          aria-hidden={!open}
          tabIndex={open ? 0 : -1}
          onClick={() => select(onVoice)}
          className={cn(
            'absolute inset-0 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-zinc-800 text-white shadow-xl ring-1 ring-white/10 transition-[transform,opacity] active:scale-95',
            open ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          style={{
            transform: open
              ? 'translate3d(0, -72px, 0) scale(1)'
              : 'translate3d(0, 0, 0) scale(0.5)',
            transitionDuration: `${ANIMATION_MS}ms`,
            transitionTimingFunction: SPRING_EASING,
            willChange: 'transform, opacity',
          }}
        >
          <Mic size={22} strokeWidth={2.2} />
          <span className="pointer-events-none absolute right-full top-1/2 mr-3 -translate-y-1/2 whitespace-nowrap rounded-full bg-zinc-800/95 px-3 py-1.5 text-[12px] font-semibold text-white shadow-lg ring-1 ring-white/10 backdrop-blur-sm">
            Голосом
          </span>
        </button>

        <button
          type="button"
          aria-label="Добавить вручную"
          aria-hidden={!open}
          tabIndex={open ? 0 : -1}
          onClick={() => select(onManual)}
          className={cn(
            'absolute inset-0 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-zinc-800 text-white shadow-xl ring-1 ring-white/10 transition-[transform,opacity] active:scale-95',
            open ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          style={{
            transform: open
              ? 'translate3d(-72px, 0, 0) scale(1)'
              : 'translate3d(0, 0, 0) scale(0.5)',
            transitionDuration: `${ANIMATION_MS}ms`,
            transitionTimingFunction: SPRING_EASING,
            willChange: 'transform, opacity',
          }}
        >
          <PenLine size={22} strokeWidth={2.2} />
          <span className="pointer-events-none absolute right-full top-1/2 mr-3 -translate-y-1/2 whitespace-nowrap rounded-full bg-zinc-800/95 px-3 py-1.5 text-[12px] font-semibold text-white shadow-lg ring-1 ring-white/10 backdrop-blur-sm">
            Вручную
          </span>
        </button>

        <button
          type="button"
          aria-label={open ? 'Закрыть меню добавления' : 'Добавить операцию'}
          aria-expanded={open}
          onClick={toggle}
          className={cn(
            'absolute inset-0 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-white text-black shadow-xl transition-transform active:scale-95',
            open && 'rotate-45',
          )}
          style={{
            transitionDuration: `${ANIMATION_MS}ms`,
            transitionTimingFunction: SPRING_EASING,
          }}
        >
          <Plus size={28} strokeWidth={2.4} />
        </button>
      </div>
    </>
  )
}
