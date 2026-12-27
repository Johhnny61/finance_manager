/**
 * Карта файла:
 * - LockScreen — банковский экран PIN + Face ID / Touch ID + выход
 * - biometricLabel — название кнопки по платформе
 * - showBiometric — кнопка только при наличии Face ID / Touch ID
 */

import { Fingerprint, ScanFace } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { lockService } from '../api/lockService'
import type { LockSettings } from '../model/types'
import { PinKeypad } from './PinKeypad'

interface LockScreenProps {
  settings: LockSettings
  closing?: boolean
}

let lastBiometricAutoPrompt = 0

/** Подпись кнопки биометрии: Face ID на Apple, отпечаток на остальных. */
function biometricLabel(): { title: string; apple: boolean } {
  const apple = /iPhone|iPad|Mac/.test(navigator.userAgent)
  return { title: apple ? 'Войти с Face ID' : 'Войти с отпечатком', apple }
}

/** Короткий вибросигнал ошибки PIN. */
function vibrateError(): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([70, 40, 70])
  }
}

/** Полноэкранная блокировка поверх приложения. */
export function LockScreen({ settings, closing = false }: LockScreenProps) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [biometricReady, setBiometricReady] = useState(false)
  const [lockoutSeconds, setLockoutSeconds] = useState(() =>
    Math.ceil(lockService.getLockoutRemainingMs() / 1000),
  )
  const pendingRef = useRef(false)
  const bio = biometricLabel()
  const showBiometric = biometricReady && settings.biometricEnabled
  const keypadDisabled = busy || lockoutSeconds > 0

  useEffect(() => {
    const syncLockout = () => {
      setLockoutSeconds(Math.ceil(lockService.getLockoutRemainingMs() / 1000))
    }
    syncLockout()
    const timer = window.setInterval(syncLockout, 1000)
    return () => {
      window.clearInterval(timer)
    }
  }, [settings.lockoutUntil])

  useEffect(() => {
    let cancelled = false
    void lockService.isBiometricAvailable().then((available) => {
      if (!cancelled) {
        setBiometricReady(available)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  /** Сбрасывает PIN с анимацией ошибки. */
  const failPin = useCallback(() => {
    vibrateError()
    setError(true)
    setPin('')
    window.setTimeout(() => {
      setError(false)
    }, 420)
  }, [])

  /** Проверяет набранный 4-значный код. */
  const submitPin = useCallback(
    async (value: string) => {
      if (pendingRef.current) {
        return
      }
      pendingRef.current = true
      setBusy(true)
      try {
        const ok = await lockService.unlockWithPin(value)
        if (!ok) {
          failPin()
        }
      } finally {
        pendingRef.current = false
        setBusy(false)
      }
    },
    [failPin],
  )

  /** Добавляет цифру и автоматически отправляет PIN. */
  const onDigit = useCallback(
    (digit: string) => {
      if (keypadDisabled || pin.length >= 4) {
        return
      }
      const next = `${pin}${digit}`
      setPin(next)
      if (next.length === 4) {
        void submitPin(next)
      }
    },
    [keypadDisabled, pin, submitPin],
  )

  /** Стирает последнюю цифру. */
  const onBackspace = useCallback(() => {
    if (busy) {
      return
    }
    setPin((current) => current.slice(0, -1))
  }, [busy])

  /** Запускает WebAuthn platform authenticator. */
  const runBiometric = useCallback(async () => {
    if (!showBiometric || busy) {
      return
    }
    setBusy(true)
    try {
      await lockService.unlockWithBiometric()
    } finally {
      setBusy(false)
    }
  }, [busy, showBiometric])

  useEffect(() => {
    if (!showBiometric) {
      return
    }

    const now = Date.now()
    if (now - lastBiometricAutoPrompt < 2000) {
      return
    }
    lastBiometricAutoPrompt = now

    const timer = window.setTimeout(() => {
      void lockService.unlockWithBiometric()
    }, 350)

    return () => {
      window.clearTimeout(timer)
    }
  }, [showBiometric])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key >= '0' && event.key <= '9') {
        onDigit(event.key)
      }
      if (event.key === 'Backspace') {
        onBackspace()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [onBackspace, onDigit])

  return (
    <div
      aria-hidden={closing}
      className={cn(
        'fixed inset-0 z-[100] flex flex-col bg-black px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]',
        'origin-center transition-all duration-300 ease-out',
        closing ? 'pointer-events-none scale-105 opacity-0' : 'scale-100 opacity-100',
      )}
    >
      <div className="flex flex-1 flex-col items-center justify-center">
        <p className="text-[13px] font-medium text-zinc-500">Мои финансы</p>
        <h1 className="mt-1 text-[28px] font-bold tracking-tight">Введите код</h1>

        <div
          className={cn('mt-8 flex gap-4', error && 'animate-pin-shake')}
          aria-label="Введённые цифры PIN"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <span
              key={index}
              className={cn(
                'h-3.5 w-3.5 rounded-full border-2 transition',
                error
                  ? 'border-red-500 bg-red-500'
                  : pin.length > index
                    ? 'border-white bg-white'
                    : 'border-zinc-600 bg-transparent',
              )}
            />
          ))}
        </div>

        {lockoutSeconds > 0 ? (
          <p className="mt-4 text-[14px] font-medium text-red-400">
            Слишком много попыток. Повторите через {lockoutSeconds} сек.
          </p>
        ) : error ? (
          <p className="mt-4 text-[14px] font-medium text-red-400">Неверный код</p>
        ) : (
          <p className="mt-4 h-[21px] text-[14px] text-zinc-600"> </p>
        )}

        <div className="mt-8 w-full">
          <PinKeypad disabled={keypadDisabled} onDigit={onDigit} onBackspace={onBackspace} />
        </div>

        {showBiometric ? (
          <button
            type="button"
            onClick={() => void runBiometric()}
            disabled={busy}
            className="mt-8 flex items-center gap-2 text-[15px] font-semibold text-zinc-300"
          >
            {bio.apple ? <ScanFace size={22} /> : <Fingerprint size={22} />}
            {bio.title}
          </button>
        ) : null}
      </div>

      {confirmLogout ? (
        <div className="space-y-2">
          <p className="mb-2 text-center text-[13px] text-zinc-500">
            PIN будет сброшен, сессия Supabase завершится
          </p>
          <button
            type="button"
            onClick={() => void lockService.logout()}
            className="h-12 w-full rounded-2xl bg-red-500/15 text-[17px] font-semibold text-red-400"
          >
            Сбросить защиту и выйти
          </button>
          <button
            type="button"
            onClick={() => setConfirmLogout(false)}
            className="h-12 w-full text-[17px] font-semibold text-zinc-400"
          >
            Отмена
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmLogout(true)}
          className="h-12 w-full text-[15px] font-semibold text-zinc-500"
        >
          Выйти из аккаунта
        </button>
      )}
    </div>
  )
}
