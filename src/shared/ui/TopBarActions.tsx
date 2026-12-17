/**
 * Карта файла:
 * - TopBarActions — фиксированные кнопки в правом верхнем углу вкладок:
 *   уведомления и переход в профиль
 */

import { UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TopNotificationBar } from './TopNotificationBar'

export function TopBarActions() {
  return (
    <div className="fixed right-[max(1rem,env(safe-area-inset-right))] top-[calc(0.75rem_+_env(safe-area-inset-top))] z-30 flex items-center gap-2">
      <TopNotificationBar />
      <Link
        to="/profile"
        aria-label="Профиль"
        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-zinc-900/60 text-zinc-300 shadow-lg backdrop-blur-xl transition-transform duration-150 active:scale-95"
      >
        <UserRound size={18} />
      </Link>
    </div>
  )
}
