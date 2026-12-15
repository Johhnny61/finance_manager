/**
 * Карта файла:
 * - ProfilePage — профиль, ingest_token и локальные настройки безопасности
 */

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  LogOut,
  RefreshCw,
  Smartphone,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SecuritySettings } from '@/modules/lock'
import { MbankOnboardingSheet } from '@/modules/mbank'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import type { DbProfile } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { IconButton } from '@/shared/ui/IconButton'

/** Экран профиля с защитой приложения и токеном для импорта операций. */
export function ProfilePage() {
  const navigate = useNavigate()
  const remote = isSupabaseConfigured()
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [loading, setLoading] = useState(remote)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState('')
  const [mbankOpen, setMbankOpen] = useState(false)

  useEffect(() => {
    if (!remote) {
      return
    }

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

  const copyToken = async () => {
    if (!profile?.ingest_token) {
      return
    }

    try {
      await navigator.clipboard.writeText(profile.ingest_token)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setMessage('Не удалось скопировать токен')
    }
  }

  const regenerate = async () => {
    if (!window.confirm('Старый токен перестанет работать. Перевыпустить?')) {
      return
    }

    setBusy(true)
    setMessage('')

    try {
      const next = await getFinanceAdapter().regenerateIngestToken()
      setProfile(next)
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Не удалось перевыпустить токен')
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    setBusy(true)
    setMessage('')

    try {
      await getFinanceAdapter().signOut()
      navigate('/login', { replace: true })
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Не удалось выйти из аккаунта')
    } finally {
      setBusy(false)
    }
  }

  const displayName = profile?.first_name?.trim() || profile?.username?.trim() || 'Telegram'
  const username = profile?.username?.trim()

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
        {remote ? (
          loading ? (
            <p className="mt-1 flex items-center gap-2 text-[15px] text-zinc-400">
              <Loader2 size={16} className="animate-spin" />
              Загрузка профиля…
            </p>
          ) : (
            <>
              <p className="mt-1 text-[20px] font-semibold">{displayName}</p>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                {username ? `@${username}` : 'Telegram'}
              </p>
            </>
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

      {remote ? (
        <button
          type="button"
          onClick={() => setMbankOpen(true)}
          className="mb-6 flex w-full items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-4 text-left transition active:scale-[0.99]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Smartphone size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Подключить MBANK</span>
            <span className="mt-0.5 block text-[12px] text-zinc-500">
              Автоперехват уведомлений на iPhone
            </span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-zinc-500" />
        </button>
      ) : null}

      {remote ? (
        <div className="mb-6 rounded-3xl bg-zinc-900 px-4 py-4">
          <p className="text-[13px] font-medium text-zinc-500">Токен для импорта</p>
          <p className="mt-1 text-[13px] leading-relaxed text-zinc-500">
            Передавайте его в заголовке <span className="text-zinc-300">x-ingest-token</span> при
            отправке операций из Shortcuts.
          </p>

          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 select-all truncate rounded-xl bg-black px-3 py-2 font-mono text-[12px] text-zinc-300">
              {profile?.ingest_token || '—'}
            </code>
            <IconButton
              aria-label="Скопировать токен"
              disabled={!profile?.ingest_token}
              className="disabled:opacity-40"
              onClick={() => void copyToken()}
            >
              {copied ? <Check size={18} className="text-emerald-400" /> : <Copy size={18} />}
            </IconButton>
          </div>

          <div className="mt-3 space-y-2">
            <Button
              variant="secondary"
              disabled={busy || !profile}
              onClick={() => void regenerate()}
            >
              <span className="flex items-center justify-center gap-2">
                <RefreshCw size={16} />
                Перевыпустить токен
              </span>
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void signOut()}>
              <span className="flex items-center justify-center gap-2">
                <LogOut size={16} />
                Выйти из аккаунта
              </span>
            </Button>
          </div>

          {message ? (
            <p role="alert" className="mt-3 text-[13px] text-red-400">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}

      <SecuritySettings />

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
    </div>
  )
}
