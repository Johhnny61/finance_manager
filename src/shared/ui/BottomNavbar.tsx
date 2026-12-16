/**
 * Карта файла:
 * - BottomNavbar — парящий нижний навбар с 4 вкладками (iOS-стиль)
 * - NavItem — описание вкладки: путь, подпись и иконка
 */

import { History, Home, PiggyBank, QrCode } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { to: '/', label: 'Главная', icon: Home },
  { to: '/history', label: 'История', icon: History },
  { to: '/qr', label: 'QR и Сплит', icon: QrCode },
  { to: '/savings', label: 'Копилка', icon: PiggyBank },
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

  return (
    <nav
      aria-label="Основная навигация"
      className="pointer-events-none fixed left-4 right-4 bottom-[calc(1rem_+_env(safe-area-inset-bottom))] z-40 mx-auto max-w-lg"
    >
      <div className="pointer-events-auto flex items-stretch gap-0.5 rounded-full border border-white/10 bg-zinc-900/80 p-1.5 shadow-2xl backdrop-blur-xl">
        {NAV_ITEMS.map((item) => {
          const active = isActivePath(location.pathname, item.to)
          const Icon = item.icon

          return (
            <button
              key={item.to}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                triggerHaptic('selection')
                navigate(item.to)
              }}
              className={cn(
                'flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full px-1 py-2 transition-[color,background-color,transform] duration-150 active:scale-[0.96]',
                active ? 'bg-white/10 text-white' : 'text-zinc-400',
              )}
            >
              <Icon size={20} strokeWidth={active ? 2.3 : 2} />
              <span className="whitespace-nowrap text-[10px] font-semibold leading-none">
                {item.label}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
