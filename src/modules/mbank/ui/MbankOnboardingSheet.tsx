import {
  Check,
  ChevronDown,
  CircleCheck,
  Copy,
  KeyRound,
  Loader2,
  Mail,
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

const SUPPORTED_BANKS = ['MBANK', 'Bakai Bank', 'OptimaBank'] as const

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
  const isLegacyIos = device.isIos && device.iosVersion !== null && device.iosVersion < 27

  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [synced, setSynced] = useState(false)
  const [showTokenDetails, setShowTokenDetails] = useState(false)
  const [setupMode, setSetupMode] = useState<'push' | 'fallback'>(() =>
    isLegacyIos ? 'fallback' : 'push',
  )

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
          setError(caught instanceof Error ? caught.message : 'Не удалось загрузить код подключения')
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
        () => {
          setSynced(true)
          notifyFinanceChanges()
        },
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
        // игнорируем временные сетевые сбои при поллинге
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
      window.setTimeout(() => setCopied(false), 1800)
      return true
    } catch {
      setError('Не удалось скопировать код. Откройте «Код подключения» ниже и скопируйте вручную.')
      setShowTokenDetails(true)
      return false
    }
  }

  const installShortcut = async () => {
    const copiedOk = await copyToken(
      'Код скопирован! В открывшемся окне нажмите «Вставить» и «Добавить».',
    )
    if (!copiedOk) {
      return
    }

    const url = import.meta.env.VITE_IOS_SHORTCUT_URL?.trim()
    if (!url) {
      setError('Ссылка на помощника пока не настроена')
      return
    }

    // Внутри Telegram Mini App открываем ссылку во внешнем Safari / приложении «Команды»
    const tgWebApp = (
      window as Window & {
        Telegram?: { WebApp?: { openLink?: (href: string) => void } }
      }
    ).Telegram?.WebApp

    if (tgWebApp?.openLink) {
      tgWebApp.openLink(url)
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  const regenerate = async () => {
    if (!window.confirm('Старый код перестанет работать. Создать новый?')) {
      return
    }

    setBusy(true)
    setError('')
    setNotice('')

    try {
      const next = await getFinanceAdapter().regenerateIngestToken()
      setProfile(next)
      onProfileChange?.(next)
      setNotice('Новый код создан. Обновите его в приложении «Команды».')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось обновить код')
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
        aria-labelledby="bank-onboarding-title"
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[28px] bg-zinc-900 shadow-2xl"
      >
        <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-zinc-700" />
        <header className="flex items-start justify-between gap-4 px-5 pb-3 pt-3">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-[0.14em] text-zinc-500">
              Автозапись операций
            </p>
            <h2 id="bank-onboarding-title" className="mt-1 text-[23px] font-bold tracking-tight">
              Подключить банк
            </h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SUPPORTED_BANKS.map((bank) => (
                <span
                  key={bank}
                  className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
                >
                  {bank}
                </span>
              ))}
            </div>
          </div>
          <IconButton aria-label="Закрыть" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>

        <div className="overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {notice ? (
            <p className="mb-3 rounded-2xl bg-emerald-500/10 px-4 py-3 text-[12px] leading-relaxed text-emerald-300">
              {notice}
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="mb-3 rounded-2xl bg-red-500/10 px-4 py-3 text-[12px] leading-relaxed text-red-400"
            >
              {error}
            </p>
          ) : null}

          {isAndroid ? (
            <div className="mt-2 rounded-3xl bg-zinc-800/70 p-4 text-center">
              <p className="text-[14px] font-semibold text-zinc-200">
                Автозапись для Android скоро появится
              </p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-zinc-400">
                Сейчас автоматический импорт работает на iPhone. Вы уже можете вести учёт вручную —
                все операции сохранятся в вашем аккаунте.
              </p>
              <Button variant="secondary" className="mt-4 w-full" onClick={onClose}>
                Понятно, буду вносить вручную
              </Button>
            </div>
          ) : (
            <>
              {/* Шаг 1: Главная кнопка установки помощника */}
              <div className="rounded-3xl bg-black/40 p-4">
                <div className="flex items-center gap-2">
                  <Smartphone size={17} className="text-emerald-400" />
                  <p className="text-[14px] font-semibold text-zinc-100">
                    Шаг 1. Установите помощника на iPhone
                  </p>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-zinc-400">
                  Нажмите кнопку ниже — ваш личный код скопируется сам. В открывшемся окне
                  нажмите <span className="text-zinc-200">«Вставить»</span> и{' '}
                  <span className="text-zinc-200">«Добавить»</span>.
                </p>

                <button
                  type="button"
                  disabled={!profile?.ingest_token || busy || loading}
                  onClick={() => void installShortcut()}
                  className="mt-3.5 flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-[15px] font-semibold leading-snug text-black transition active:scale-[0.98] disabled:opacity-40"
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      Подготовка кода…
                    </>
                  ) : (
                    <>
                      <Copy size={18} />
                      Подключить iPhone
                    </>
                  )}
                </button>
              </div>

              {/* Предупреждение для iOS 26 и ниже */}
              {isLegacyIos ? (
                <div className="mt-4 flex gap-3 rounded-2xl bg-amber-500/10 p-3.5 text-amber-200">
                  <TriangleAlert size={18} className="mt-0.5 shrink-0" />
                  <p className="text-[12px] leading-relaxed">
                    На iOS {device.iosVersion} ещё нет автозапуска по пуш-уведомлениям (он появился в{' '}
                    <span className="font-semibold">iOS 27</span>). Вы можете обновиться до iOS 27
                    или настроить автозапись через <span className="font-semibold">Почту / SMS</span>{' '}
                    ниже.
                  </p>
                </div>
              ) : null}

              {/* Переключатель способа для Шага 2 */}
              <div className="mt-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-zinc-200">
                    Шаг 2. Включите автозапись в «Командах»
                  </p>
                  <div className="flex rounded-xl bg-zinc-800 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSetupMode('push')}
                      className={`rounded-lg px-2.5 py-1 font-medium transition ${
                        setupMode === 'push'
                          ? 'bg-zinc-700 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      iOS 27+ (Пуши)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupMode('fallback')}
                      className={`rounded-lg px-2.5 py-1 font-medium transition ${
                        setupMode === 'fallback'
                          ? 'bg-zinc-700 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      iOS 26 (Почта / SMS)
                    </button>
                  </div>
                </div>

                {setupMode === 'push' ? (
                  <div className="space-y-2">
                    <StepCard number={1}>
                      Откройте стандартное приложение <span className="text-zinc-200">«Команды»</span>{' '}
                      → вкладка <span className="text-zinc-200">«Автоматизация»</span> внизу →{' '}
                      <span className="text-zinc-200">«+»</span>.
                    </StepCard>
                    <StepCard number={2}>
                      Выберите <span className="text-zinc-200">«Уведомление»</span> → нажмите{' '}
                      <span className="text-zinc-200">«Выбрать»</span> и отметьте ваш банк (MBANK,
                      Bakai Bank или OptimaBank).
                    </StepCard>
                    <StepCard number={3}>
                      Включите <span className="text-zinc-200">«Немедленный запуск»</span> →{' '}
                      <span className="text-zinc-200">«Далее»</span> → выберите добавленного
                      помощника. Если банков несколько, повторите для каждого.
                    </StepCard>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <StepCard number={1}>
                      <span className="inline-flex items-center gap-1 text-zinc-200">
                        <Mail size={13} /> В приложении банка
                      </span>{' '}
                      включите бесплатные уведомления об операциях на e-mail (или используйте SMS от
                      банка).
                    </StepCard>
                    <StepCard number={2}>
                      Откройте <span className="text-zinc-200">«Команды» → «Автоматизация» → «+»</span>{' '}
                      → выберите <span className="text-zinc-200">«Электронная почта»</span> (или{' '}
                      <span className="text-zinc-200">«Сообщение»</span> со словом{' '}
                      <span className="text-zinc-200">KGS</span>).
                    </StepCard>
                    <StepCard number={3}>
                      Включите <span className="text-zinc-200">«Немедленный запуск»</span> →{' '}
                      <span className="text-zinc-200">«Далее»</span> → выберите добавленного
                      помощника.
                    </StepCard>
                  </div>
                )}
              </div>

              {/* Живой индикатор статуса первой операции */}
              <div
                className={`mt-5 rounded-3xl p-4 ${synced ? 'bg-emerald-500/10' : 'bg-zinc-800/60'}`}
              >
                {synced ? (
                  <>
                    <div className="flex items-start gap-3">
                      <CircleCheck size={20} className="mt-0.5 shrink-0 text-emerald-400" />
                      <div>
                        <p className="text-[14px] font-semibold text-emerald-300">
                          Автозапись работает!
                        </p>
                        <p className="mt-1 text-[12px] leading-relaxed text-emerald-200/70">
                          Первая операция успешно получена и добавлена в ваш баланс.
                        </p>
                      </div>
                    </div>
                    <Button variant="secondary" className="mt-3 w-full" onClick={onGoToBalance}>
                      Перейти к балансу
                    </Button>
                  </>
                ) : (
                  <div className="flex items-start gap-3">
                    <Loader2 size={20} className="mt-0.5 shrink-0 animate-spin text-zinc-400" />
                    <div>
                      <p className="text-[14px] font-semibold text-zinc-300">
                        Ожидаем первую операцию…
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
                        Переведите себе 1 сом или оплатите покупку — операция появится здесь сама, а
                        в Telegram придёт кнопка выбора категории.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Спойлер с кодом подключения для продвинутых */}
              <div className="mt-4 rounded-2xl border border-zinc-800 bg-black/25">
                <button
                  type="button"
                  onClick={() => setShowTokenDetails((prev) => !prev)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-[12px] font-medium text-zinc-400 hover:text-zinc-200"
                >
                  <span className="flex items-center gap-2">
                    <KeyRound size={14} />
                    Код подключения (если нужно ввести вручную)
                  </span>
                  <ChevronDown
                    size={16}
                    className={`transition-transform ${showTokenDetails ? 'rotate-180' : ''}`}
                  />
                </button>

                {showTokenDetails ? (
                  <div className="border-t border-zinc-800 px-4 pb-4 pt-3">
                    {loading ? (
                      <p className="flex items-center gap-2 text-[12px] text-zinc-500">
                        <Loader2 size={14} className="animate-spin" />
                        Загрузка кода…
                      </p>
                    ) : (
                      <>
                        <code className="block select-all break-all rounded-xl bg-black px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-300">
                          {profile?.ingest_token || '—'}
                        </code>
                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                          <Button
                            variant="secondary"
                            disabled={!profile?.ingest_token || busy}
                            onClick={() => void copyToken('Код скопирован в буфер обмена')}
                          >
                            <span className="flex items-center justify-center gap-2 text-[13px]">
                              {copied ? (
                                <Check size={15} className="text-emerald-400" />
                              ) : (
                                <Copy size={15} />
                              )}
                              Скопировать
                            </span>
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy || !profile}
                            onClick={() => void regenerate()}
                          >
                            <span className="flex items-center justify-center gap-2 text-[13px]">
                              {busy ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <RefreshCw size={15} />
                              )}
                              Обновить код
                            </span>
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              {!synced ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-4 w-full py-2 text-center text-[13px] font-medium text-zinc-500 transition hover:text-zinc-300"
                >
                  Настрою позже, пока буду вносить вручную
                </button>
              ) : null}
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