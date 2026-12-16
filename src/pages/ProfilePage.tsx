/**
 * Карта файла:
 * - ProfilePage — профиль и локальные настройки безопасности
 */

import { Building2, ChevronRight, LogOut, Smartphone, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SecuritySettings } from '@/modules/lock'
import { OnboardingWizard, ShortcutInstallGuide } from '@/modules/onboarding'
import { BalanceSheet } from '@/modules/profile'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { DbBankId, DbProfile } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { FadeIn } from '@/shared/ui/FadeIn'
import { SkeletonText } from '@/shared/ui/Skeleton'

const BANK_LABELS: Record<DbBankId, string> = {
  mbank: 'MBANK',
  bakai: 'Bakai Bank',
  optima: 'Optima Bank',
  demir: 'DemirBank',
  kicb: 'KICB',
  simbank: 'Simbank (Simba)',
  other: 'Другой банк',
}

function describeBanks(profile: DbProfile | null): string {
  if (!profile) {
    return 'Телефон, банки и шаблоны шорткатов iOS'
  }

  const parts = [`Основной: ${BANK_LABELS[profile.primary_bank]}`]
  if (profile.enabled_features.bank_push) {
    parts.push('Пуши банков')
  }
  if (profile.enabled_features.apple_wallet) {
    parts.push('Apple Wallet')
  }
  if (!profile.enabled_features.bank_push && !profile.enabled_features.apple_wallet) {
    parts.push('Модули выключены')
  }
  return parts.join(' · ')
}

/** Экран профиля с защитой приложения и автозаписью банковских операций. */
export function ProfilePage() {
  const navigate = useNavigate()
  const remote = isSupabaseConfigured()
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [banksOpen, setBanksOpen] = useState(false)
  const [balanceOpen, setBalanceOpen] = useState(false)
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
  const bankSummary = describeBanks(profile)

  return (
    <div className="mx-auto min-h-dvh max-w-lg overflow-x-hidden bg-black px-5 pb-36 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-8 flex items-center gap-3 pr-12">
        <h1 className="text-[28px] font-bold tracking-tight">Профиль</h1>
      </header>

      <div className="mb-6 rounded-3xl bg-zinc-900 px-4 py-4">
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

      {remote ? (
        <button
          type="button"
          disabled={loading || !profile}
          onClick={() => setBanksOpen(true)}
          className="mb-6 flex w-full items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-4 text-left transition-transform duration-150 active:scale-[0.97] disabled:opacity-50"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Building2 size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">
              Настроить банки и шорткаты
            </span>
            <span className="mt-0.5 block text-[12px] text-zinc-500">{bankSummary}</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-zinc-500" />
        </button>
      ) : null}

      {remote ? (
        <section className="mb-6 space-y-3">
          <div className="flex items-center gap-2 px-1">
            <Smartphone size={17} className="text-emerald-400" />
            <h2 className="text-[16px] font-semibold">Автоучёт операций на iPhone</h2>
          </div>
          <p className="px-1 text-[12px] leading-relaxed text-zinc-500">
            Готовые шорткаты для банковских пушей и Apple Pay. Установка занимает пару минут.
          </p>
          {loading || !profile ? (
            <p className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-4 text-[12px] text-zinc-500">
              Загружаем токен и шорткаты…
            </p>
          ) : (
            <ShortcutInstallGuide
              ingestToken={profile.ingest_token}
              trackedBanks={profile.tracked_banks}
            />
          )}
        </section>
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

      <OnboardingWizard
        open={banksOpen}
        initialProfile={profile}
        onClose={() => setBanksOpen(false)}
        onCompleted={(next) => setProfile(next)}
      />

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
    </div>
  )
}
