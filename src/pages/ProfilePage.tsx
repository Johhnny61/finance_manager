/**
 * Карта файла:
 * - ProfilePage — профиль и локальные настройки безопасности
 */

import { ChevronLeft, ChevronRight, LogOut, Smartphone, Tags, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CategoriesSheet } from '@/modules/categories'
import { SecuritySettings } from '@/modules/lock'
import { MbankOnboardingSheet } from '@/modules/mbank'
import { BalanceSheet } from '@/modules/profile'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { DbProfile } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { FadeIn } from '@/shared/ui/FadeIn'
import { IconButton } from '@/shared/ui/IconButton'
import { SkeletonText } from '@/shared/ui/Skeleton'

/** Экран профиля с защитой приложения и автозаписью банковских операций. */
export function ProfilePage() {
  const navigate = useNavigate()
  const remote = isSupabaseConfigured()
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [mbankOpen, setMbankOpen] = useState(false)
  const [balanceOpen, setBalanceOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)

  useEffect(() => {
    let active = true

    void (async () => {
      try {
        const next = await getFinanceAdapter().getProfile()
        if (active) {
          setProfile(next)
        }
      } catch (caught) {
        if (active) {
          setMessage(caught instanceof Error ? caught.message : 'Не удалось загрузить профиль')
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [remote])

  const signOut = async () => {
    setBusy(true)
    setMessage('')

    try {
      await getFinanceAdapter().signOut()
      setConfirmSignOut(false)
      navigate('/login', { replace: true })
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Не удалось выйти из аккаунта')
      setConfirmSignOut(false)
    } finally {
      setBusy(false)
    }
  }

  const displayName = profile?.first_name?.trim() || profile?.username?.trim() || 'Telegram'
  const username = profile?.username?.trim()

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-black px-5 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-8 flex items-center gap-3">
        <IconButton aria-label="Назад" onClick={() => navigate('/')}>
          <ChevronLeft size={22} />
        </IconButton>
        <h1 className="text-[28px] font-bold tracking-tight">Профиль</h1>
      </header>

      <div className="mb-6 rounded-3xl bg-zinc-900 px-4 py-4">
        <p className="text-[13px] font-medium text-zinc-500">Аккаунт</p>
        {remote ? (
          loading ? (
            <div className="mt-1" role="status" aria-label="Загрузка профиля">
              <p className="text-[20px] font-semibold">
                <SkeletonText sample="Имя пользователя" />
              </p>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                <SkeletonText sample="@username" />
              </p>
            </div>
          ) : (
            <FadeIn>
              <p className="mt-1 text-[20px] font-semibold">{displayName}</p>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                {username ? `@${username}` : 'Telegram'}
              </p>
            </FadeIn>
          )
        ) : (
          <>
            <p className="mt-1 text-[20px] font-semibold">Локальный demo</p>
            <p className="mt-1 text-[13px] text-zinc-500">
              Данные хранятся только на этом устройстве.
            </p>
          </>
        )}
      </div>

      <button
        type="button"
        disabled={loading || !profile}
        onClick={() => setBalanceOpen(true)}
        className="mb-6 flex w-full items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-4 text-left transition-transform duration-150 active:scale-[0.97] disabled:opacity-50"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400">
          <Wallet size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Начальный баланс</span>
          <span className="mt-0.5 block text-[12px] text-zinc-500">
            Сумма на счетах при старте учёта
          </span>
        </span>
        <span className="shrink-0 text-[14px] font-semibold tabular-nums text-zinc-200">
          {loading ? (
            <SkeletonText sample="99 999 сом" />
          ) : profile ? (
            formatKgsPlain(profile.initial_balance)
          ) : (
            '—'
          )}
        </span>
        <ChevronRight size={18} className="shrink-0 text-zinc-500" />
      </button>

      <button
        type="button"
        onClick={() => setCategoriesOpen(true)}
        className="mb-6 flex w-full items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-4 text-left transition-transform duration-150 active:scale-[0.97]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-400">
          <Tags size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Категории</span>
          <span className="mt-0.5 block text-[12px] text-zinc-500">
            Добавление, изменение и удаление
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-zinc-500" />
      </button>

      {remote ? (
        <button
          type="button"
          onClick={() => setMbankOpen(true)}
          className="mb-6 flex w-full items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-4 text-left transition-transform duration-150 active:scale-[0.97]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Smartphone size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Автозапись из банка</span>
            <span className="mt-0.5 block text-[12px] text-zinc-500">
              MBANK, Bakai Bank, OptimaBank
            </span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-zinc-500" />
        </button>
      ) : null}

      <SecuritySettings />

      {remote ? (
        <div className="mt-6">
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => setConfirmSignOut(true)}
          >
            <span className="flex items-center justify-center gap-2">
              <LogOut size={16} />
              Выйти из аккаунта
            </span>
          </Button>

          {message ? (
            <p role="alert" className="mt-3 px-1 text-[13px] text-red-400">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}

      {remote ? (
        <MbankOnboardingSheet
          open={mbankOpen}
          onClose={() => setMbankOpen(false)}
          onGoToBalance={() => {
            setMbankOpen(false)
            navigate('/')
          }}
          onProfileChange={setProfile}
        />
      ) : null}

      <ConfirmDialog
        open={confirmSignOut}
        title="Выйти из аккаунта?"
        description="Потребуется снова войти через Telegram, чтобы синхронизировать операции."
        confirmLabel="Выйти"
        destructive
        busy={busy}
        onConfirm={() => void signOut()}
        onCancel={() => setConfirmSignOut(false)}
      />

      <BalanceSheet
        open={balanceOpen}
        mode="edit"
        initialBalance={profile?.initial_balance ?? 0}
        onClose={() => setBalanceOpen(false)}
        onSaved={(next) => setProfile(next)}
      />

      <CategoriesSheet
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
      />
    </div>
  )
}
