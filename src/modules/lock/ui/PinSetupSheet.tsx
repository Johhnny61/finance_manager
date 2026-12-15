/**
 * Карта файла:
 * - PinSetupSheet — установка / подтверждение / проверка 4-значного PIN
 * - PinSetupSheetContent — свежее состояние при каждом открытии шторки
 */

import { useEffect, useEffectEvent, useState } from 'react'
import { usePresence } from '@/shared/lib/usePresence'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { lockService } from '../api/lockService'
import { PinKeypad } from './PinKeypad'

type SetupStep = 'current' | 'create' | 'confirm'

interface PinSetupSheetProps {
  open: boolean
  mode: 'create' | 'change' | 'verify'
  title?: string
  onClose: () => void
  onCompleted: (pin: string, currentPin?: string) => Promise<void>
}

/** Возвращает заголовок шага ввода PIN. */
function stepTitle(mode: PinSetupSheetProps['mode'], step: SetupStep): string {
  if (step === 'current' || mode === 'verify') {
    return 'Введите текущий PIN'
  }
  if (step === 'confirm') {
    return 'Повторите PIN'
  }
  return 'Придумайте PIN'
}

/** Внутренняя часть шторки: живёт только пока она открыта. */
function PinSetupSheetContent({ open, mode, title, onClose, onCompleted }: PinSetupSheetProps) {
  const [step, setStep] = useState<SetupStep>(mode === 'create' ? 'create' : 'current')
  const [pin, setPin] = useState('')
  const [firstPin, setFirstPin] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  /** Обрабатывает полный 4-значный ввод на текущем шаге. */
  const handleComplete = async (value: string) => {
    setBusy(true)
    setError('')
    try {
      if (mode === 'verify' || step === 'current') {
        if (mode === 'verify') {
          await onCompleted(value)
          onClose()
          return
        }
        const valid = await lockService.verifyPin(value)
        if (!valid) {
          setError('Неверный PIN')
          setPin('')
          return
        }
        setCurrentPin(value)
        setPin('')
        setStep('create')
        return
      }

      if (step === 'create') {
        setFirstPin(value)
        setPin('')
        setStep('confirm')
        return
      }

      if (value !== firstPin) {
        setError('Коды не совпадают')
        setPin('')
        setStep('create')
        setFirstPin('')
        return
      }

      await onCompleted(value, currentPin || undefined)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось сохранить PIN')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  /** Добавляет цифру и запускает шаг при 4 символах. */
  const onDigit = (digit: string) => {
    if (busy || pin.length >= 4) {
      return
    }
    const next = `${pin}${digit}`
    setPin(next)
    if (next.length === 4) {
      void handleComplete(next)
    }
  }

  const onDigitKey = useEffectEvent((digit: string) => {
    onDigit(digit)
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (lockService.shouldLock()) {
        return
      }
      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault()
        onDigitKey(event.key)
      }
      if (event.key === 'Backspace') {
        event.preventDefault()
        setPin((value) => value.slice(0, -1))
      }
    }

    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <BottomSheet open={open} title={title ?? stepTitle(mode, step)} onClose={onClose}>
      <div className="mb-6 flex justify-center gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <span
            key={index}
            className={`h-3.5 w-3.5 rounded-full border-2 ${
              pin.length > index ? 'border-white bg-white' : 'border-zinc-600'
            }`}
          />
        ))}
      </div>
      {error ? <p className="mb-4 text-center text-[14px] text-red-400">{error}</p> : null}
      <PinKeypad disabled={busy} onDigit={onDigit} onBackspace={() => setPin((value) => value.slice(0, -1))} />
    </BottomSheet>
  )
}

/** Нижняя шторка с клавиатурой для настройки PIN. */
export function PinSetupSheet({ open, ...props }: PinSetupSheetProps) {
  const present = usePresence(open)
  if (!present) {
    return null
  }
  return <PinSetupSheetContent open={open} {...props} />
}
