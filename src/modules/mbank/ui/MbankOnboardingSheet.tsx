import {
  Check,
  CircleCheck,
  Copy,
  Loader2,
  RefreshCw,
  Smartphone,
  TriangleAlert,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import { detectDeviceInfo } from '@/shared/lib/device'
import type { DbProfile } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { IconButton } from '@/shared/ui/IconButton'

interface MbankOnboardingSheetProps {
  open: boolean
  onClose: () => void
  onGoToBalance: () => void
  onProfileChange?: (profile: DbProfile) => void
}

export function MbankOnboardingSheet({ open, ...props }: MbankOnboardingSheetProps) {
  if (!open) {
    return null
  }

  return <MbankOnboardingContent {...props} />
}

function MbankOnboardingContent({
  onClose,
  onGoToBalance,
  onProfileChange,
}: Omit<MbankOnboardingSheetProps, 'open'>) {
  const device = useMemo(() => detectDeviceInfo(), [])
  const isAndroid = useMemo(() => /Android/i.test(navigator.userAgent), [])
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [synced, setSynced] = useState(false)

  useEffect(() => {
    let active = true

    void (async () => {
      try {
        const next = await getFinanceAdapter().getProfile()
        if (!active) {
          return
        }
        setProfile(next)
        if (next) {
          onProfileChange?.(next)
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : 'Не удалось загрузить токен')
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
  }, [onProfileChange])

  useEffect(() => {
    if (!profile?.id || synced) {
      return
    }

    const supabase = getSupabaseClient()
    const channel = supabase
      .channel(`mbank-onboarding-${profile.id}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'transactions',
          filter: `user_id=eq.${profile.id}`,
        },
        () => setSynced(true),
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [profile?.id, synced])

  useEffect(() => {
    if (!profile?.id || synced) {
      return
    }

    const userId = profile.id
    const supabase = getSupabaseClient()
    let active = true
    let inFlight = false

    const markSynced = () => {
      setSynced(true)
      notifyFinanceChanges()
    }

    const check = async () => {
      if (!active || inFlight) {
        return
      }

      inFlight = true

      try {
        const { count, error } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)

        if (!active) {
          return
        }

        if (!error) {
          if ((count ?? 0) > 0) {
            markSynced()
          }
          return
        }

        const rows = await getFinanceAdapter().listTransactions()
        if (active && rows.length > 0) {
          markSynced()
        }
      } catch {
      } finally {
        inFlight = false
      }
    }

    void check()

    const timer = window.setInterval(() => void check(), 3000)

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') {
        return
      }
      notifyFinanceChanges()
      void check()
    }

    const handleFocus = () => {
      notifyFinanceChanges()
      void check()
    }

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleFocus)

    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleFocus)
    }
  }, [profile?.id, synced])

  useEffect(() => {
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = original
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const copyToken = async (message: string): Promise<boolean> => {
    const token = profile?.ingest_token
    if (!token) {
      return false
    }

    try {
      await navigator.clipboard.writeText(token)
      setCopied(true)
      setNotice(message)
      setError('')
      window.setTimeout(() => setCopied(false), 1500)
      return true
    } catch {
      setError('Не удалось скопировать токен')
      return false
    }
  }

  const installShortcut = async () => {
    const copiedOk = await copyToken(
      'Токен скопирован! Шорткат автоматически подхватит его при первом запуске',
    )
    if (!copiedOk) {
      return
    }

    const url = import.meta.env.VITE_IOS_SHORTCUT_URL?.trim()
    if (!url) {
      setError('Ссылка на шорткат не настроена')
      return
    }

    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const regenerate = async () => {
    if (!window.confirm('Старый токен перестанет работать. Перевыпустить?')) {
      return
    }

    setBusy(true)
    setError('')
    setNotice('')

    try {
      const next = await getFinanceAdapter().regenerateIngestToken()
      setProfile(next)
      onProfileChange?.(next)
      setNotice('Токен перевыпущен. Обновите его в шорткате.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось перевыпустить токен')
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button
        type="button"
        aria-label="Закрыть"
        className="absolute inset-0 bg-black/75"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mbank-title"
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[28px] bg-zinc-900 shadow-2xl"
      >
        <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-zinc-700" />
        <header className="flex items-start justify-between gap-4 px-5 pb-4 pt-3">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-[0.14em] text-zinc-500">
              Автоматизация
            </p>
            <h2 id="mbank-title" className="mt-1 text-[24px] font-bold tracking-tight">
              Подключить MBANK
            </h2>
          </div>
          <IconButton aria-label="Закрыть" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>

        <div className="overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="rounded-3xl bg-black/40 p-4">
            <div className="flex items-center gap-2">
              <Smartphone size={17} className="text-emerald-400" />
              <p className="text-[14px] font-semibold">Токен для Shortcuts</p>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
              Шорткат возьмёт его из буфера обмена при первом запуске.
            </p>

            {loading ? (
              <p className="mt-3 flex items-center gap-2 rounded-xl bg-black px-3 py-2 text-[12px] text-zinc-500">
                <Loader2 size={14} className="animate-spin" />
                Загрузка токена…
              </p>
            ) : (
              <>
                <code className="mt-3 block select-all break-all rounded-xl bg-black px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {profile?.ingest_token || '—'}
                </code>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    disabled={!profile?.ingest_token || busy}
                    onClick={() => void copyToken('Токен скопирован')}
                  >
                    <span className="flex items-center justify-center gap-2 text-[14px]">
                      {copied ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
                      Скопировать
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy || !profile}
                    onClick={() => void regenerate()}
                  >
                    <span className="flex items-center justify-center gap-2 text-[14px]">
                      {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                      Перевыпустить
                    </span>
                  </Button>
                </div>
              </>
            )}
          </div>

          {notice ? (
            <p className="mt-3 rounded-2xl bg-emerald-500/10 px-4 py-3 text-[12px] leading-relaxed text-emerald-300">
              {notice}
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="mt-3 rounded-2xl bg-red-500/10 px-4 py-3 text-[12px] leading-relaxed text-red-400">
              {error}
            </p>
          ) : null}

          {isAndroid ? (
            <p className="mt-4 rounded-2xl bg-zinc-800 px-4 py-3 text-center text-[12px] font-medium text-zinc-400">
              Поддержка Android появится позже
            </p>
          ) : (
            <>
              {device.isIos && device.iosVersion !== null && device.iosVersion < 17 ? (
                <div className="mt-4 flex gap-3 rounded-2xl bg-red-500/10 p-4 text-red-300">
                  <TriangleAlert size={18} className="mt-0.5 shrink-0" />
                  <p className="text-[12px] leading-relaxed">
                    Автоперехват уведомлений MBANK в Apple Shortcuts работает только начиная с iOS
                    17 (рекомендуется iOS 18+). На вашей текущей версии iOS автоматизация
                    недоступна — обновите iPhone в Настройки → Основные → Обновление ПО, либо
                    добавляйте операции вручную
                  </p>
                </div>
              ) : null}

              {device.isIos && device.iosVersion === 17 ? (
                <div className="mt-4 flex gap-3 rounded-2xl bg-amber-500/10 p-4 text-amber-200">
                  <TriangleAlert size={18} className="mt-0.5 shrink-0" />
                  <p className="text-[12px] leading-relaxed">
                    Убедитесь, что в настройках автоматизации выбран режим «Немедленный запуск».
                    Если этого пункта нет, обновите iOS до 18+.
                  </p>
                </div>
              ) : null}

              <button
                type="button"
                disabled={!profile?.ingest_token || busy}
                onClick={() => void installShortcut()}
                className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-[15px] font-semibold leading-snug text-black transition active:scale-[0.98] disabled:opacity-40"
              >
                <Copy size={18} />
                1. Скопировать токен и установить шорткат
              </button>

              <div className="mt-5 space-y-2">
                <p className="text-[13px] font-semibold text-zinc-300">Как настроить</p>
                <StepCard number={1}>
                  Установите быструю команду по кнопке выше (токен уже в буфере обмена).
                </StepCard>
                <StepCard number={2}>
                  Запустите команду один раз вручную и разрешите доступ к буферу обмена и сети.
                </StepCard>
                <StepCard number={3}>
                  Откройте приложение «Команды» → вкладка «Автоматизация» → «+» → «Уведомление» →
                  выберите приложение <span className="text-zinc-200">MBANK</span>, режим{' '}
                  <span className="text-zinc-200">«Немедленный запуск»</span> и созданную команду.
                </StepCard>
              </div>

              <div
                className={`mt-5 rounded-3xl p-4 ${synced ? 'bg-emerald-500/10' : 'bg-zinc-800/60'}`}
              >
                {synced ? (
                  <>
                    <div className="flex items-start gap-3">
                      <CircleCheck size={20} className="mt-0.5 shrink-0 text-emerald-400" />
                      <div>
                        <p className="text-[14px] font-semibold text-emerald-300">
                          Синхронизация работает!
                        </p>
                        <p className="mt-1 text-[12px] leading-relaxed text-emerald-200/70">
                          Первая операция от MBANK получена.
                        </p>
                      </div>
                    </div>
                    <Button variant="secondary" className="mt-3" onClick={onGoToBalance}>
                      Перейти к балансу
                    </Button>
                  </>
                ) : (
                  <div className="flex items-start gap-3">
                    <Loader2 size={20} className="mt-0.5 shrink-0 animate-spin text-zinc-400" />
                    <div>
                      <p className="text-[14px] font-semibold text-zinc-300">
                        Ожидаем первую операцию от MBANK...
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
                        Как только шорткат отправит операцию, статус обновится автоматически.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

interface StepCardProps {
  number: number
  children: ReactNode
}

function StepCard({ number, children }: StepCardProps) {
  return (
    <div className="flex gap-3 rounded-2xl bg-zinc-800/60 p-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[12px] font-semibold text-zinc-200">
        {number}
      </span>
      <p className="text-[12px] leading-relaxed text-zinc-400">{children}</p>
    </div>
  )
}
