/**
 * Карта файла:
 * - AUTO_LOCK_OPTIONS — таймеры автоблокировки
 * - SecuritySettings — блок защиты в профиле
 */

import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { Toggle } from '@/shared/ui/Toggle'
import { lockService } from '../api/lockService'
import { useLockSettings } from '../api/useAppLock'
import type { AutoLockMode } from '../model/types'
import { PinSetupSheet } from './PinSetupSheet'

const AUTO_LOCK_OPTIONS: ReadonlyArray<{ value: AutoLockMode; label: string }> = [
  { value: 'immediate', label: 'Сразу при сворачивании' },
  { value: '1m', label: 'Через 1 минуту' },
  { value: '5m', label: 'Через 5 минут' },
]

type PinSheetMode = 'create' | 'change' | 'verify' | null

/** Настройки локальной защиты: PIN, Face ID / Touch ID, таймер. */
export function SecuritySettings() {
  const settings = useLockSettings()
  const [sheet, setSheet] = useState<PinSheetMode>(null)
  const [verifyAction, setVerifyAction] = useState<'disable' | null>(null)
  const [biometricReady, setBiometricReady] = useState(false)
  const [message, setMessage] = useState('')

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

  const showBiometric = biometricReady || settings.biometricEnabled

  /** Включает защиту или запрашивает PIN для выключения. */
  const onToggleLock = (checked: boolean) => {
    setMessage('')
    if (checked) {
      if (settings.pinHash.length === 0) {
        setSheet('create')
        return
      }
      lockService.reenable()
      return
    }
    setVerifyAction('disable')
    setSheet('verify')
  }

  /** Включает WebAuthn или выключает биометрию. */
  const onToggleBiometric = async (checked: boolean) => {
    setMessage('')
    try {
      if (checked) {
        await lockService.enableBiometric()
      } else {
        lockService.disableBiometric()
      }
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Не удалось включить биометрию')
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-zinc-500">Безопасность</h2>

      <div className="overflow-hidden rounded-3xl bg-zinc-900">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[16px] font-medium">Защита приложения</p>
            <p className="text-[13px] text-zinc-500">PIN-код на этом устройстве</p>
          </div>
          <Toggle
            checked={settings.enabled}
            ariaLabel="Защита приложения"
            onChange={onToggleLock}
          />
        </div>

        <div className="h-px bg-zinc-800" />

        <button
          type="button"
          disabled={!settings.enabled}
          onClick={() => {
            setSheet('change')
          }}
          className="flex w-full items-center justify-between px-4 py-3.5 text-left disabled:opacity-40"
        >
          <span className="text-[16px] font-medium">Сменить PIN-код</span>
          <span className="text-[15px] text-zinc-500">••••</span>
        </button>

        {showBiometric ? (
          <>
            <div className="h-px bg-zinc-800" />

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[16px] font-medium">Вход по Face ID / Touch ID</p>
                <p className="text-[13px] text-zinc-500">
                  {biometricReady ? 'Только на этом устройстве, без сервера' : 'Недоступно на этом устройстве'}
                </p>
              </div>
              <Toggle
                checked={settings.biometricEnabled}
                disabled={!settings.enabled}
                ariaLabel="Вход по Face ID / Touch ID"
                onChange={(checked) => {
                  void onToggleBiometric(checked)
                }}
              />
            </div>
          </>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-3xl bg-zinc-900">
        <p className="px-4 pt-3 pb-1 text-[13px] text-zinc-500">Автоблокировка</p>
        {AUTO_LOCK_OPTIONS.map((option, index) => (
          <button
            key={option.value}
            type="button"
            disabled={!settings.enabled}
            onClick={() => lockService.setAutoLock(option.value)}
            className={cn(
              'flex w-full items-center justify-between px-4 py-3.5 text-left disabled:opacity-40',
              index > 0 && 'border-t border-zinc-800',
            )}
          >
            <span className="text-[16px] font-medium">{option.label}</span>
            {settings.autoLock === option.value ? <Check size={18} className="text-emerald-400" /> : null}
          </button>
        ))}
      </div>

      {message ? <p className="px-1 text-[13px] text-red-400">{message}</p> : null}

      <PinSetupSheet
        open={sheet !== null}
        mode={sheet === 'change' ? 'change' : sheet === 'verify' ? 'verify' : 'create'}
        onClose={() => {
          setSheet(null)
          setVerifyAction(null)
        }}
        onCompleted={async (pin, currentPin) => {
          if (sheet === 'create') {
            await lockService.enableWithPin(pin)
            return
          }
          if (sheet === 'change') {
            await lockService.changePin(currentPin ?? '', pin)
            return
          }
          if (verifyAction === 'disable') {
            await lockService.disable(pin)
          }
        }}
      />
    </section>
  )
}
