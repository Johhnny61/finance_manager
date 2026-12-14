import { Loader2, Wallet } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { loginWithTelegram, type TelegramAuthPayload } from '@/shared/api/auth'
import { getTelegramInitData, type TelegramLoginUser } from '@/shared/model/telegram'
import { Button } from '@/shared/ui/Button'

type LoginStatus = 'idle' | 'loading'

export function LoginPage() {
  const navigate = useNavigate()
  const initData = useMemo(() => getTelegramInitData(), [])
  const [status, setStatus] = useState<LoginStatus>(initData ? 'loading' : 'idle')
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  const submit = useCallback(
    async (payload: TelegramAuthPayload) => {
      setStatus('loading')
      setError(null)

      try {
        await loginWithTelegram(payload)
        navigate('/', { replace: true })
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Не удалось войти через Telegram')
        setStatus('idle')
      }
    },
    [navigate],
  )

  useEffect(() => {
    if (!initData || started.current) {
      return
    }

    started.current = true
    void submit({ initData })
  }, [initData, submit])

  const handleWidgetAuth = useCallback(
    (user: TelegramLoginUser) => {
      void submit({ authData: user })
    },
    [submit],
  )

  const botUsername = import.meta.env.VITE_TELEGRAM_BOT_USERNAME?.trim() ?? ''

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col bg-black px-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
      <div className="flex flex-1 flex-col justify-center py-10">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-3xl bg-zinc-900 text-emerald-400">
          <Wallet size={30} strokeWidth={1.8} />
        </div>
        <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-zinc-500">
          Личные финансы
        </p>
        <h1 className="mt-2 text-[42px] font-bold tracking-tight">Сомы</h1>
        <p className="mt-4 max-w-sm text-[16px] leading-relaxed text-zinc-400">
          Учёт расходов и доходов в сомах. Войдите через Telegram, чтобы синхронизировать операции
          между устройствами и получать их из банковских уведомлений.
        </p>
      </div>

      <div className="space-y-4">
        {status === 'loading' ? (
          <div className="flex items-center justify-center gap-2.5 rounded-3xl bg-zinc-900 px-5 py-5 text-[15px] font-medium text-zinc-400">
            <Loader2 size={18} className="animate-spin" />
            Входим через Telegram…
          </div>
        ) : initData ? (
          <Button onClick={() => void submit({ initData })}>Повторить вход</Button>
        ) : botUsername ? (
          <TelegramLoginWidget botUsername={botUsername} onAuth={handleWidgetAuth} />
        ) : (
          <p className="rounded-3xl bg-zinc-900 px-5 py-5 text-center text-[14px] text-zinc-500">
            Вход через Telegram не настроен
          </p>
        )}

        {error ? (
          <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400">
            {error}
          </p>
        ) : null}

        <p className="px-2 text-center text-[12px] leading-relaxed text-zinc-600">
          PIN и Face ID хранятся только на этом устройстве. Telegram нужен для входа и синхронизации.
        </p>
      </div>
    </div>
  )
}

interface TelegramLoginWidgetProps {
  botUsername: string
  onAuth: (user: TelegramLoginUser) => void
}

function TelegramLoginWidget({ botUsername, onAuth }: TelegramLoginWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const handleAuth = (user: TelegramLoginUser) => {
      onAuth(user)
    }

    let script: HTMLScriptElement | null = null
    const timer = window.setTimeout(() => {
      window.onTelegramAuth = handleAuth
      script = document.createElement('script')
      script.src = 'https://telegram.org/js/telegram-widget.js?22'
      script.async = true
      script.setAttribute('data-telegram-login', botUsername)
      script.setAttribute('data-size', 'large')
      script.setAttribute('data-radius', '16')
      script.setAttribute('data-onauth', 'onTelegramAuth(user)')
      container.appendChild(script)
    }, 0)

    return () => {
      window.clearTimeout(timer)
      script?.remove()
      container.replaceChildren()
      if (window.onTelegramAuth === handleAuth) {
        delete window.onTelegramAuth
      }
    }
  }, [botUsername, onAuth])

  return <div ref={containerRef} className="flex min-h-12 items-center justify-center" />
}
