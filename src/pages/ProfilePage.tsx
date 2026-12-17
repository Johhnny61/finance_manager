/**
 * Карта файла:
 * - ProfilePage — профиль, токен для интеграций и локальные настройки безопасности
 */

import { Check, ChevronRight, Copy, HandCoins, KeyRound, LogOut, Wallet } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SecuritySettings } from '@/modules/lock'
import { OnboardingWizard } from '@/modules/onboarding'
import { BalanceSheet } from '@/modules/profile'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { copyText } from '@/shared/lib/clipboard'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { DbProfile } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { FadeIn } from '@/shared/ui/FadeIn'
import { PageShell } from '@/shared/ui/PageShell'
import { SkeletonText } from '@/shared/ui/Skeleton'

function maskToken(token: string): string {
  if (!token) {
    return '—'
  }
  if (token.length <= 8) {
    return '••••••••'
  }
  return `${token.slice(0, 4)}••••••••${token.slice(-4)}`
}

/** Экран профиля с защитой приложения и токеном для банковских интеграций. */
export function ProfilePage() {
  const navigate = useNavigate()
  const remote = isSupabaseConfigured()
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [tokenMessage, setTokenMessage] = useState('')
  const [copiedToken, setCopiedToken] = useState(false)
  const [banksOpen, setBanksOpen] = useState(false)
  const [balanceOpen, setBalanceOpen] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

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

  const handleCopyToken = async () => {
    const token = profile?.ingest_token ?? ''
    if (!token) {
      setTokenMessage('Токен ещё не загружен. Обновите экран и попробуйте снова.')
      return
    }

    const copied = await copyText(token)
    if (!copied) {
      setTokenMessage('Не удалось скопировать токен. Попробуйте ещё раз.')
      return
    }

    setTokenMessage('')
    setCopiedToken(true)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedToken(false)
      copyTimerRef.current = null
    }, 2200)
  }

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
  const maskedToken = maskToken(profile?.ingest_token ?? '')

  return (
    <PageShell>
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

      <Link
        to="/debts"
        className="mb-6 flex w-full items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-4 text-left transition-transform duration-150 active:scale-[0.97]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
          <HandCoins size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Долги и расчёты</span>
          <span className="mt-0.5 block text-[12px] text-zinc-500">
            Кто кому должен и возвраты
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-zinc-500" />
      </Link>

      {remote ? (
        <section className="mb-6 rounded-3xl bg-zinc-900 px-4 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <KeyRound size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">Токен для интеграций</p>
              <p className="mt-0.5 truncate font-mono text-[12px] text-zinc-500">
                {loading ? <SkeletonText sample="a1b2••••••••c3d4" /> : maskedToken}
              </p>
            </div>
            <button
              type="button"
              disabled={loading || !profile?.ingest_token}
              onClick={() => void handleCopyToken()}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-zinc-800 px-3 text-[12px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
            >
              {copiedToken ? (
                <Check size={14} className="text-emerald-400" />
              ) : (
                <Copy size={14} />
              )}
              {copiedToken ? 'Скопировано' : 'Скопировать'}
            </button>
          </div>
          {tokenMessage ? (
            <p role="alert" className="mt-2 px-1 text-[12px] leading-relaxed text-red-400">
              {tokenMessage}
            </p>
          ) : null}
          <button
            type="button"
            disabled={loading || !profile}
            onClick={() => setBanksOpen(true)}
            className="mt-3 flex w-full items-center gap-1.5 rounded-2xl bg-zinc-800/60 px-3.5 py-2.5 text-left text-[13px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
          >
            Настроить банки и шорткаты <span aria-hidden="true">→</span>
          </button>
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
    </PageShell>
  )
}
