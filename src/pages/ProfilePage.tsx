/**
 * Карта файла:
 * - ProfilePage — профиль и локальные настройки безопасности
 */

import { ChevronLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { SecuritySettings } from '@/modules/lock'
import { isSupabaseConfigured } from '@/shared/api/env'
import { IconButton } from '@/shared/ui/IconButton'

/** Экран профиля с защитой приложения. */
export function ProfilePage() {
  const navigate = useNavigate()
  const remote = isSupabaseConfigured()

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-black px-5 pb-16 pt-[max(1.25rem,env(safe-area-inset-top))]">
      <header className="mb-8 flex items-center gap-3">
        <IconButton aria-label="Назад" onClick={() => navigate('/')}>
          <ChevronLeft size={22} />
        </IconButton>
        <h1 className="text-[28px] font-bold tracking-tight">Профиль</h1>
      </header>

      <div className="mb-6 rounded-3xl bg-zinc-900 px-4 py-4">
        <p className="text-[13px] font-medium text-zinc-500">Аккаунт</p>
        <p className="mt-1 text-[20px] font-semibold">{remote ? 'Supabase' : 'Локальный demo'}</p>
        <p className="mt-1 text-[13px] text-zinc-500">
          PIN и Face ID хранятся только на устройстве и не уходят на сервер.
        </p>
      </div>

      <SecuritySettings />
    </div>
  )
}
