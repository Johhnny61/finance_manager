/**
 * Карта файла:
 * - OnboardingWizard — пошаговый мультибанковый онбординг: телефон и основной банк,
 *   модули автоматизации, готовые шаблоны шорткатов iOS.
 */

import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Building2,
  Check,
  CircleCheck,
  LoaderCircle,
  PenLine,
  Smartphone,
  Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  isStandalonePwa,
  requestPushPermissionInGesture,
} from '@/modules/notifications'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { cn } from '@/shared/lib/cn'
import { usePresence } from '@/shared/lib/usePresence'
import type { DbBankId, DbProfile, DbUpdateProfile } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { Toggle } from '@/shared/ui/Toggle'
import { ShortcutInstallGuide } from './ShortcutInstallGuide'

const PHONE_PREFIX = '996'

const STEP_TITLES: Record<1 | 2 | 3, string> = {
  1: 'Телефон и банк',
  2: 'Модули автоматизации',
  3: 'Шорткаты iOS',
}

interface BankOption {
  id: DbBankId
  name: string
}

const BANK_OPTIONS: readonly BankOption[] = [
  { id: 'mbank', name: 'MBANK' },
  { id: 'bakai', name: 'Bakai Bank' },
  { id: 'optima', name: 'Optima Bank' },
  { id: 'simbank', name: 'Simbank (Simba)' },
  { id: 'demir', name: 'DemirBank' },
  { id: 'kicb', name: 'KICB' },
  { id: 'other', name: 'Другой банк' },
]

const BANK_IDS: readonly string[] = BANK_OPTIONS.map((bank) => bank.id)

function isBankId(value: unknown): value is DbBankId {
  return typeof value === 'string' && BANK_IDS.includes(value)
}

function resolveTrackedBanks(
  banks: readonly DbBankId[] | undefined,
  primaryBank: DbBankId,
): DbBankId[] {
  const unique = banks ? Array.from(new Set(banks.filter(isBankId))) : []
  return unique.length > 0 ? unique : [primaryBank]
}

function normalizePhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 0) {
    return PHONE_PREFIX
  }
  if (digits.startsWith(PHONE_PREFIX)) {
    return digits.slice(0, 12)
  }
  if (raw.trimStart().startsWith('+')) {
    // Стирание цифр из префикса +996: сохраняем набранный номер и восстанавливаем префикс.
    if (digits.length <= 3) {
      return PHONE_PREFIX
    }
    return `${PHONE_PREFIX}${digits.slice(-9)}`.slice(0, 12)
  }
  return `${PHONE_PREFIX}${digits}`.slice(0, 12)
}

function formatPhone(digits: string): string {
  if (digits.length <= 3) {
    return `+${digits}`
  }

  const rest = digits.slice(3, 12)
  const groups: string[] = []
  for (let index = 0; index < rest.length; index += 3) {
    groups.push(rest.slice(index, index + 3))
  }
  return `+996 ${groups.join(' ')}`.trimEnd()
}

function isValidPhone(digits: string): boolean {
  return /^996\d{9}$/.test(digits)
}

export interface OnboardingWizardProps {
  open: boolean
  onClose: () => void
  initialProfile?: DbProfile | null
  onCompleted?: (profile: DbProfile) => void
  startStep?: 1 | 2 | 3
  /** Автозапуск после входа: закрытие и «Пропустить» сохраняют onboarding_completed. */
  autoStart?: boolean
}

export function OnboardingWizard({ open, ...props }: OnboardingWizardProps) {
  const present = usePresence(open)

  if (!present) {
    return null
  }

  return <OnboardingWizardContent open={open} {...props} />
}

function OnboardingWizardContent({
  open,
  onClose,
  initialProfile,
  onCompleted,
  startStep = 1,
  autoStart = false,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(startStep)
  const [profile, setProfile] = useState<DbProfile | null>(initialProfile ?? null)
  const [loading, setLoading] = useState(initialProfile === undefined)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [phoneDigits, setPhoneDigits] = useState(() =>
    normalizePhoneInput(initialProfile?.phone ?? ''),
  )
  const [phoneTouched, setPhoneTouched] = useState(false)
  const [primaryBank, setPrimaryBank] = useState<DbBankId>(
    initialProfile?.primary_bank ?? 'mbank',
  )
  const [bankPush, setBankPush] = useState(
    initialProfile?.enabled_features.bank_push ?? true,
  )
  const [appleWallet, setAppleWallet] = useState(
    initialProfile?.enabled_features.apple_wallet ?? false,
  )
  const [trackedBanks, setTrackedBanks] = useState<DbBankId[]>(() =>
    resolveTrackedBanks(
      initialProfile?.tracked_banks,
      initialProfile?.primary_bank ?? 'mbank',
    ),
  )
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    if (initialProfile !== undefined) {
      return
    }

    let active = true

    void (async () => {
      try {
        const next = await getFinanceAdapter().getProfile()
        if (!active) {
          return
        }

        setProfile(next)
        const nextPrimary = next?.primary_bank ?? 'mbank'
        setPrimaryBank(nextPrimary)
        setPhoneDigits(normalizePhoneInput(next?.phone ?? ''))
        setTrackedBanks(resolveTrackedBanks(next?.tracked_banks, nextPrimary))
        setBankPush(next?.enabled_features.bank_push ?? true)
        setAppleWallet(next?.enabled_features.apple_wallet ?? false)
      } catch (caught) {
        if (active) {
          setLoadError(
            caught instanceof Error ? caught.message : 'Не удалось загрузить профиль',
          )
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
  }, [initialProfile, reloadKey])

  const phoneValid = isValidPhone(phoneDigits)
  const phoneError = phoneTouched && !phoneValid ? 'Введите 9 цифр после +996' : ''
  const ingestToken = profile?.ingest_token ?? ''

  const handlePrimaryBankChange = (nextBank: DbBankId) => {
    setPrimaryBank(nextBank)
    setTrackedBanks((current) => {
      if (current.length === 0 || (current.length === 1 && current[0] === primaryBank)) {
        return [nextBank]
      }
      return current
    })
  }

  const handleBankPushChange = (checked: boolean) => {
    setBankPush(checked)
    if (checked && trackedBanks.length === 0) {
      setTrackedBanks([primaryBank])
    }
  }

  const toggleTrackedBank = (bankId: DbBankId) => {
    setTrackedBanks((current) =>
      current.includes(bankId)
        ? current.filter((id) => id !== bankId)
        : [...current, bankId],
    )
  }

  const buildPayload = (): DbUpdateProfile => ({
    phone: phoneValid ? phoneDigits : (profile?.phone ?? null),
    primary_bank: primaryBank,
    tracked_banks: trackedBanks.length > 0 ? trackedBanks : [primaryBank],
    enabled_features: { bank_push: bankPush, apple_wallet: appleWallet },
    onboarding_completed: true,
  })

  const persistProfile = async (payload: DbUpdateProfile): Promise<DbProfile | null> => {
    setSaving(true)
    setSaveError('')

    try {
      const next = await getFinanceAdapter().updateProfile(payload)
      setProfile(next)
      onCompleted?.(next)
      return next
    } catch (caught) {
      setSaveError(
        caught instanceof Error ? caught.message : 'Не удалось сохранить настройки',
      )
      return null
    } finally {
      setSaving(false)
    }
  }

  const handleFinish = async () => {
    if (
      isStandalonePwa() &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      // Важно: запрос разрешения стартует синхронно внутри обработчика клика,
      // пока действует user gesture (требование iOS Safari для Web Push в PWA).
      await requestPushPermissionInGesture().catch(() => undefined)
    }

    const next = await persistProfile(buildPayload())
    if (next) {
      onClose()
    }
  }

  const handleSkip = async () => {
    const next = await persistProfile({ onboarding_completed: true })
    if (next) {
      onClose()
    }
  }

  const handleClose = () => {
    if (saving) {
      return
    }

    if (!autoStart) {
      onClose()
      return
    }

    void (async () => {
      const next = await persistProfile(buildPayload())
      if (next) {
        onClose()
        return
      }
      // Даже если сеть недоступна, не держим пользователя в онбординге.
      onClose()
    })()
  }

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      ariaLabelledBy="onboarding-wizard-title"
      title={
        <div className="pr-10 text-left">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            Настройка · шаг {step} из 3
          </p>
          <h2
            id="onboarding-wizard-title"
            className="mt-1 text-[22px] font-bold tracking-tight"
          >
            {STEP_TITLES[step]}
          </h2>
          <div className="mt-3 flex gap-1.5">
            {([1, 2, 3] as const).map((item) => (
              <span
                key={item}
                className={cn(
                  'h-1 flex-1 rounded-full transition-colors',
                  item <= step ? 'bg-emerald-400' : 'bg-zinc-800',
                )}
              />
            ))}
          </div>
        </div>
      }
    >
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
          <LoaderCircle size={24} className="animate-spin" />
          <p className="mt-3 text-[13px]">Загружаем профиль…</p>
        </div>
      ) : loadError ? (
        <div className="rounded-3xl bg-red-500/10 p-4">
          <p role="alert" className="text-[13px] leading-relaxed text-red-400">
            {loadError}
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setLoading(true)
              setLoadError('')
              setReloadKey((key) => key + 1)
            }}
          >
            Повторить
          </Button>
        </div>
      ) : (
        <>
          {saveError ? (
            <p
              role="alert"
              className="mb-3 rounded-2xl bg-red-500/10 px-4 py-3 text-[12px] leading-relaxed text-red-400"
            >
              {saveError}
            </p>
          ) : null}

          {step === 1 ? (
            <div className="space-y-5">
              <section className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-200">
                  <Smartphone size={16} className="text-emerald-400" />
                  Телефон
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
                  Подставим его в генератор ELQR, чтобы вам могли переводить по QR.
                </p>
                <input
                  id="onboarding-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+996 555 123 456"
                  value={formatPhone(phoneDigits)}
                  onChange={(event) => {
                    setPhoneDigits(normalizePhoneInput(event.target.value))
                    setPhoneTouched(true)
                  }}
                  onBlur={() => setPhoneTouched(true)}
                  className={cn(
                    'mt-3 h-12 w-full rounded-2xl bg-zinc-800/70 px-3 text-[17px] font-medium tabular-nums text-white outline-none placeholder:text-zinc-600',
                    phoneError && 'ring-1 ring-red-500/60',
                  )}
                />
                {phoneError ? (
                  <p role="alert" className="mt-1.5 text-[12px] text-red-400">
                    {phoneError}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[12px] text-zinc-600">
                    Формат: +996 XXX XXX XXX
                  </p>
                )}
              </section>

              <section>
                <div className="flex items-center gap-2 px-1 text-[13px] font-semibold text-zinc-200">
                  <Building2 size={16} className="text-emerald-400" />
                  Основной банк
                </div>
                <p className="mt-1 px-1 text-[12px] text-zinc-500">
                  Банк, от которого чаще всего приходят операции.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {BANK_OPTIONS.map((bank) => {
                    const active = primaryBank === bank.id
                    return (
                      <button
                        key={bank.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handlePrimaryBankChange(bank.id)}
                        className={cn(
                          'flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                          active
                            ? 'border-emerald-400/60 bg-emerald-500/15 text-white'
                            : 'border-zinc-800 bg-zinc-900/60 text-zinc-300',
                        )}
                      >
                        {active ? (
                          <Check size={15} className="text-emerald-400" />
                        ) : null}
                        {bank.name}
                      </button>
                    )
                  })}
                </div>
              </section>

              <div className="space-y-2">
                <Button disabled={!phoneValid || saving} onClick={() => setStep(2)}>
                  <span className="flex items-center justify-center gap-2">
                    Далее
                    <ArrowRight size={17} />
                  </span>
                </Button>
                {autoStart ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSkip()}
                    className="w-full py-2 text-center text-[13px] font-medium text-zinc-500 transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
                  >
                    {saving ? 'Сохраняем…' : 'Пропустить настройку'}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              <section className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-100">
                      <BellRing size={16} className="shrink-0 text-emerald-400" />
                      Ловля уведомлений от банков
                    </p>
                    <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
                      Записывать операции из пушей банка автоматически.
                    </p>
                  </div>
                  <Toggle
                    checked={bankPush}
                    onChange={handleBankPushChange}
                    ariaLabel="Ловля уведомлений от банков"
                  />
                </div>

                {bankPush ? (
                  <div className="mt-4 border-t border-zinc-800 pt-4">
                    <p className="text-[12px] font-medium text-zinc-400">
                      Банки для отслеживания
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {BANK_OPTIONS.map((bank) => {
                        const active = trackedBanks.includes(bank.id)
                        return (
                          <button
                            key={bank.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleTrackedBank(bank.id)}
                            className={cn(
                              'flex min-h-11 items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-[12px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                              active
                                ? 'border-emerald-400/60 bg-emerald-500/15 text-white'
                                : 'border-zinc-800 bg-zinc-800/40 text-zinc-400',
                            )}
                          >
                            {active ? (
                              <Check size={14} className="text-emerald-400" />
                            ) : null}
                            {bank.name}
                          </button>
                        )
                      })}
                    </div>
                    {trackedBanks.length === 0 ? (
                      <p role="alert" className="mt-2 text-[12px] text-amber-300">
                        Выберите хотя бы один банк, чтобы включить ловлю уведомлений.
                      </p>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-zinc-600">
                        Можно выбрать несколько банков — для каждого настроим отдельный
                        шорткат.
                      </p>
                    )}
                  </div>
                ) : null}
              </section>

              <section className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-100">
                      <Wallet size={16} className="shrink-0 text-emerald-400" />
                      Apple Wallet (Apple Pay)
                    </p>
                    <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
                      Ловить оплаты картами через Wallet и записывать их автоматически.
                    </p>
                  </div>
                  <Toggle
                    checked={appleWallet}
                    onChange={setAppleWallet}
                    ariaLabel="Ловля оплат через Apple Wallet"
                  />
                </div>
              </section>

              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={saving} onClick={() => setStep(1)}>
                  <span className="flex items-center justify-center gap-2">
                    <ArrowLeft size={17} />
                    Назад
                  </span>
                </Button>
                <Button
                  disabled={(bankPush && trackedBanks.length === 0) || saving}
                  onClick={() => setStep(3)}
                >
                  <span className="flex items-center justify-center gap-2">
                    Далее
                    <ArrowRight size={17} />
                  </span>
                </Button>
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-4">
              <div className="rounded-3xl bg-emerald-500/10 p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="flex items-center gap-2 text-[14px] font-semibold text-emerald-300">
                    <CircleCheck size={17} />
                    Шорткаты iOS — по желанию
                  </p>
                  <span className="shrink-0 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                    Опционально
                  </span>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-emerald-200/70">
                  Автоучёт по желанию — можно пропускать и вносить вручную в 1 тап,
                  либо подключить позже в настройках.
                </p>
              </div>

              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => void handleFinish()}
              >
                <span className="flex items-center justify-center gap-2">
                  <PenLine size={16} />
                  Пропустить, буду вносить вручную
                </span>
              </Button>

              <ShortcutInstallGuide
                ingestToken={ingestToken}
                trackedBanks={trackedBanks}
              />

              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={saving} onClick={() => setStep(2)}>
                  <span className="flex items-center justify-center gap-2">
                    <ArrowLeft size={17} />
                    Назад
                  </span>
                </Button>
                <Button disabled={saving} onClick={() => void handleFinish()}>
                  <span className="flex items-center justify-center gap-2">
                    {saving ? (
                      <LoaderCircle size={17} className="animate-spin" />
                    ) : (
                      <Check size={17} />
                    )}
                    {saving ? 'Сохраняем…' : 'Готово'}
                  </span>
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </BottomSheet>
  )
}

