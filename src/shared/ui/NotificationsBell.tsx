/**
 * Карта файла:
 * - NotificationsBell — фиксированный колокольчик уведомлений на вкладках
 * - По нажатию открывает компактную BottomSheet-заглушку
 */

import { Bell } from 'lucide-react'
import { useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { BottomSheet } from '@/shared/ui/BottomSheet'

export function NotificationsBell() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        aria-label="Уведомления"
        onClick={() => {
          triggerHaptic('light')
          setOpen(true)
        }}
        className="fixed right-4 top-[calc(0.75rem_+_env(safe-area-inset-top))] z-30 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-zinc-900/60 text-zinc-300 shadow-lg backdrop-blur-xl transition-transform duration-150 active:scale-95"
      >
        <Bell size={18} />
      </button>

      <BottomSheet open={open} title="Уведомления" compact onClose={() => setOpen(false)}>
        <div className="flex flex-col items-center px-2 pb-4 pt-1 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-300">
            <Bell size={20} />
          </span>
          <p className="mt-3 max-w-[280px] text-[14px] leading-relaxed text-zinc-400">
            Здесь будут появляться уведомления о неразобранных операциях и целях копилки
          </p>
        </div>
      </BottomSheet>
    </>
  )
}
