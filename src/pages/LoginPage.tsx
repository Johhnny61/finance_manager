import { Loader2, Send, Wallet } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  initTelegramLink,
  loginWithTelegramInitData,
  pollTelegramLink,
} from '@/shared/api/auth'
import { getTelegramInitData } from '@/shared/model/telegram'
import { Button } from '@/shared/ui/Button'
import { PageShell } from '@/shared/ui/PageShell'

type LoginMode = 'idle' | 'auto' | 'starting' | 'waiting'

const POLL_INTERVAL_MS = 2000

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось войти через Telegram'
}

function isMobileDevice(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

function openBot(url: string, popup?: Window | null): void {
  if (popup && !popup.closed) {
    popup.location.href = url
    return
  }

  if (isMobileDevice()) {
    window.location.href = url
    return
  }

  window.open(url, '_blank', 'noopener,noreferrer')
}

export function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const initialToken = searchParams.get('token')?.trim() ?? ''
  const initData = useMemo(() => getTelegramInitData(), [])
  const [mode, setMode] = useState<LoginMode>(initData ? 'auto' : initialToken ? 'waiting' : 'idle')
  const [activeToken, setActiveToken] = useState<string | null>(initialToken)
  const [botUrl, setBotUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const autoStarted = useRef(false)

  const startInitLogin = useCallback(async () => {
    if (!initData) {
      return
    }

    setMode('auto')
    setError(null)

    try {
      await loginWithTelegramInitData(initData)
      navigate('/', { replace: true })
    } catch (caught) {
      setError(errorMessage(caught))
      if (initialToken) {
        setActiveToken(initialToken)
        setMode('waiting')
      } else {
        setMode('idle')
      }
    }
  }, [initData, initialToken, navigate])

  useEffect(() => {
    if (!initData || autoStarted.current) {
      return
    }

    autoStarted.current = true
    void startInitLogin()
  }, [initData, startInitLogin])

  const handleStart = useCallback(async () => {
    setMode('starting')
    setError(null)

    const popup = isMobileDevice() ? null : window.open('', '_blank')

    try {
      const link = await initTelegramLink()
      setBotUrl(link.botUrl)
      setActiveToken(link.token)
      setMode('waiting')
      navigate(`/login?token=${encodeURIComponent(link.token)}`, { replace: true })
      openBot(link.botUrl, popup)
    } catch (caught) {
      popup?.close()
      setError(errorMessage(caught))
      setMode('idle')
    }
  }, [navigate])

  useEffect(() => {
    if (!activeToken || mode !== 'waiting') {
      return
    }

    const token = activeToken
    let cancelled = false
    let inFlight = false
    let timer = window.setTimeout(() => void check(), 0)

    async function check() {
      if (cancelled || inFlight) {
        return
      }

      inFlight = true

      try {
        const status = await pollTelegramLink(token)

        if (cancelled) {
          return
        }

        if (status === 'authorized') {
          navigate('/', { replace: true })
          return
        }

        if (status === 'expired' || status === 'consumed') {
          setMode('idle')
          setActiveToken(null)
          setBotUrl(null)
          setError(
            status === 'expired'
              ? 'Ссылка для входа истекла. Попробуйте снова.'
              : 'Ссылка для входа уже использована. Попробуйте снова.',
          )
          return
        }

        setMode('waiting')
        setError(null)
        timer = window.setTimeout(() => void check(), POLL_INTERVAL_MS)
      } catch (caught) {
        if (cancelled) {
          return
        }

        setError(errorMessage(caught))
        timer = window.setTimeout(() => void check(), POLL_INTERVAL_MS)
      } finally {
        inFlight = false
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || inFlight) {
        return
      }

      window.clearTimeout(timer)
      void check()
    }

    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [activeToken, mode, navigate])

  const handleReopenBot = () => {
    if (botUrl) {
      openBot(botUrl)
    }
  }

  return (
    <PageShell
      withBottomNav={false}
      paddingXClassName="px-6"
      contentClassName="flex min-h-full flex-col"
    >
      <div className="flex flex-1 flex-col justify-center py-10">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-3xl bg-zinc-900 text-emerald-400">
          <Wallet size={30} strokeWidth={1.8} />
        </div>
        <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-zinc-500">
          Учёт доходов и расходов
        </p>
        <h1 className="mt-2 text-[38px] font-bold tracking-tight">Мои финансы</h1>
        <p className="mt-4 max-w-sm text-[16px] leading-relaxed text-zinc-400">
          Расходы и доходы в сомах. Войдите через Telegram, чтобы синхронизировать операции
          между устройствами и получать их из банковских уведомлений.
        </p>
      </div>

      <div className="space-y-4">
        {mode === 'auto' || mode === 'starting' ? (
          <div className="flex items-center justify-center gap-2.5 rounded-3xl bg-zinc-900 px-5 py-5 text-[15px] font-medium text-zinc-400">
            <Loader2 size={18} className="animate-spin" />
            {mode === 'auto' ? 'Входим через Telegram…' : 'Открываем Telegram…'}
          </div>
        ) : null}

        {mode === 'waiting' ? (
          <div className="rounded-3xl bg-zinc-900 p-5">
            <div className="flex items-start gap-3">
              <Loader2 size={20} className="mt-0.5 shrink-0 animate-spin text-[#229ED9]" />
              <div>
                <p className="text-[15px] font-semibold">Ожидаем подтверждение в боте…</p>
                <p className="mt-1 text-[13px] leading-relaxed text-zinc-500">
                  Откройте Telegram и нажмите «Start». После подтверждения вход произойдёт
                  автоматически.
                </p>
              </div>
            </div>
            {botUrl ? (
              <Button variant="secondary" className="mt-4" onClick={handleReopenBot}>
                Открыть бота повторно
              </Button>
            ) : null}
          </div>
        ) : null}

        {mode === 'idle' ? (
          initData ? (
            <Button onClick={() => void startInitLogin()}>Повторить вход</Button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStart()}
              className="flex h-14 w-full items-center justify-center gap-3 rounded-3xl bg-[#229ED9] px-4 text-[17px] font-semibold tracking-tight text-white transition-transform duration-150 active:scale-[0.97]"
            >
              <Send size={21} strokeWidth={2} />
              Войти через Telegram
            </button>
          )
        ) : null}

        {error ? (
          <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400">
            {error}
          </p>
        ) : null}

        <p className="px-2 text-center text-[12px] leading-relaxed text-zinc-600">
          PIN и Face ID хранятся только на этом устройстве. Telegram нужен для входа и синхронизации.
        </p>
      </div>
    </PageShell>
  )
}
