/**
 * Карта файла:
 * - MyQrTab — вкладка «Мой QR»: дефолтный ELQR, сумма, настройки получателя,
 *   шаринг PNG-карточки и копирование ссылки
 */

import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  ImagePlus,
  LoaderCircle,
  RotateCcw,
  Settings2,
  Share2,
} from 'lucide-react'
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import { buildElqrLink } from '@/lib/elqr'
import { triggerHaptic } from '@/lib/haptics'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { cn } from '@/shared/lib/cn'
import { Button } from '@/shared/ui/Button'
import { Toggle } from '@/shared/ui/Toggle'
import { shareElqrCard } from '../lib/cardImage'
import { copyToClipboard } from '../lib/clipboard'
import {
  buildCustomLogoBadge,
  readStoredCustomLogo,
  saveStoredCustomLogo,
} from '../lib/logo'
import { ElqrCard } from './ElqrCard'

export interface MyQrDraft {
  amount?: number
  comment?: string
  key: number
}

interface MyQrTabProps {
  draft?: MyQrDraft
  onBackToSplit?: () => void
}

const PHONE_STORAGE_KEY = 'myfinance.elqr.phone'
const HIDE_NAME_STORAGE_KEY = 'myfinance.elqr.hideMerchantName'
const DEFAULT_LOGO_URL = `${import.meta.env.BASE_URL}logo.png`
const MAX_LOGO_FILE_BYTES = 5 * 1024 * 1024
const MAX_AMOUNT_INPUT_LENGTH = 12
const FEEDBACK_TIMEOUT_MS = 2200

interface Feedback {
  text: string
  tone: 'success' | 'error'
}

function readStoredString(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function readStoredBoolean(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function sanitizeAmountInput(raw: string): string {
  let result = ''
  let separatorSeen = false

  for (const character of raw) {
    if (character >= '0' && character <= '9') {
      result += character
    } else if ((character === ',' || character === '.') && !separatorSeen) {
      result += character
      separatorSeen = true
    }
    if (result.length >= MAX_AMOUNT_INPUT_LENGTH) {
      break
    }
  }

  return result
}

function parseAmountInput(value: string): number {
  if (!value) {
    return 0
  }
  const parsed = Number(value.replace(',', '.'))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function formatDraftAmount(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return ''
  }
  const rounded = Math.round(value * 100) / 100
  return rounded > 0 ? String(rounded).replace('.', ',') : ''
}

export function MyQrTab({ draft, onBackToSplit }: MyQrTabProps) {
  const [amountText, setAmountText] = useState('')
  const [phone, setPhone] = useState(() => readStoredString(PHONE_STORAGE_KEY))
  const [hideName, setHideName] = useState(() => readStoredBoolean(HIDE_NAME_STORAGE_KEY))
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [profileId, setProfileId] = useState<string | null>(null)
  const [customLogo, setCustomLogo] = useState<string | null>(() => readStoredCustomLogo(null))
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState<string | null>(null)

  const [link, setLink] = useState('')
  const [buildError, setBuildError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const requestRef = useRef(0)
  const draftKeyRef = useRef<number | null>(null)
  const copiedTimerRef = useRef<number | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)
  const userEditedPhoneRef = useRef(false)
  const logoInputRef = useRef<HTMLInputElement | null>(null)

  const amount = useMemo(() => parseAmountInput(amountText), [amountText])

  useEffect(() => {
    if (!draft) {
      return
    }
    if (draftKeyRef.current === draft.key) {
      return
    }
    draftKeyRef.current = draft.key
    setAmountText(formatDraftAmount(draft.amount))
  }, [draft])

  useEffect(() => {
    try {
      window.localStorage.setItem(PHONE_STORAGE_KEY, phone)
    } catch {
      // localStorage может быть недоступен в приватном режиме.
    }
  }, [phone])

  useEffect(() => {
    let active = true

    void (async () => {
      try {
        const profile = await getFinanceAdapter().getProfile()
        if (!active) {
          return
        }
        const nextProfileId = profile?.id ?? null
        setProfileId(nextProfileId)
        if (profile) {
          const remoteLogo = profile.qr_logo_data_url ?? null
          setCustomLogo(remoteLogo)
          saveStoredCustomLogo(remoteLogo, nextProfileId)
        } else {
          setCustomLogo(readStoredCustomLogo(nextProfileId))
        }

        if (!profile?.phone || userEditedPhoneRef.current) {
          return
        }
        const digits = profile.phone.replace(/\D/g, '')
        if (!/^996\d{9}$/.test(digits)) {
          return
        }
        setPhone(digits)
      } catch {
        // Профиль недоступен — остаёмся на локальных настройках из localStorage.
      }
    })()

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDE_NAME_STORAGE_KEY, hideName ? '1' : '0')
    } catch {
      // localStorage может быть недоступен в приватном режиме.
    }
  }, [hideName])

  useEffect(() => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    let cancelled = false

    const build = async () => {
      try {
        const result = await buildElqrLink({
          amount,
          merchantPhone: phone || undefined,
          stripMerchantName: hideName,
        })
        if (cancelled || requestRef.current !== requestId) {
          return
        }
        setLink(result)
        setBuildError(null)
      } catch {
        if (cancelled || requestRef.current !== requestId) {
          return
        }
        setBuildError('Не удалось собрать QR. Проверьте настройки.')
      }
    }

    void build()

    return () => {
      cancelled = true
    }
  }, [amount, phone, hideName])

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [])

  const showFeedback = (text: string, tone: Feedback['tone'], duration = FEEDBACK_TIMEOUT_MS) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
    }
    setFeedback({ text, tone })
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null)
      feedbackTimerRef.current = null
    }, duration)
  }

  const handleCopy = async () => {
    if (!link) {
      return
    }
    const copiedOk = await copyToClipboard(link)
    if (!copiedOk) {
      setCopied(false)
      showFeedback('Не удалось скопировать ссылку', 'error')
      return
    }

    triggerHaptic('success')
    setCopied(true)
    showFeedback('Ссылка скопирована', 'success', 2000)
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current)
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false)
      copiedTimerRef.current = null
    }, 2000)
  }

  const handleShare = async () => {
    if (!link || sharing) {
      return
    }

    setSharing(true)
    setFeedback(null)
    try {
      const result = await shareElqrCard({ link, customLogo })
      if (result === 'cancelled') {
        return
      }
      triggerHaptic('success')
      showFeedback(
        result === 'shared' ? 'Карточка отправлена' : 'Карточка сохранена в файлы',
        'success',
      )
    } catch {
      showFeedback('Не удалось подготовить карточку QR', 'error')
    } finally {
      setSharing(false)
    }
  }

  const handleLogoFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }
    if (!file.type.startsWith('image/')) {
      setLogoError('Выберите изображение (PNG, JPG или WebP).')
      return
    }
    if (file.size > MAX_LOGO_FILE_BYTES) {
      setLogoError('Файл слишком большой — выберите картинку до 5 МБ.')
      return
    }

    setLogoBusy(true)
    setLogoError(null)
    try {
      const badgeDataUrl = await buildCustomLogoBadge(file)
      saveStoredCustomLogo(badgeDataUrl, profileId)
      setCustomLogo(badgeDataUrl)
      try {
        await getFinanceAdapter().updateProfile({ qr_logo_data_url: badgeDataUrl })
        triggerHaptic('success')
        showFeedback('Логотип обновлён и синхронизирован', 'success')
      } catch {
        setLogoError('Сохранено на этом устройстве, но не удалось синхронизировать с облаком.')
      }
    } catch {
      setLogoError('Не удалось обработать изображение.')
    } finally {
      setLogoBusy(false)
    }
  }

  const handleResetLogo = async () => {
    setLogoBusy(true)
    setLogoError(null)
    saveStoredCustomLogo(null, profileId)
    setCustomLogo(null)
    try {
      await getFinanceAdapter().updateProfile({ qr_logo_data_url: null })
      triggerHaptic('selection')
      showFeedback('Возвращён стандартный логотип', 'success')
    } catch {
      setLogoError('Сброшено на этом устройстве, но не удалось синхронизировать с облаком.')
    } finally {
      setLogoBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {draft?.comment && onBackToSplit ? (
        <section className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-900/80 px-3.5 py-2.5">
          <p className="min-w-0 truncate text-[13px] font-medium text-zinc-200">
            {draft.comment}
          </p>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection')
              onBackToSplit()
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-zinc-800 px-2.5 py-1.5 text-[12px] font-semibold text-white transition-transform duration-150 active:scale-[0.96]"
          >
            <ArrowLeft size={13} aria-hidden="true" />
            К сплиту
          </button>
        </section>
      ) : null}

      <div>
        <ElqrCard link={link} customLogo={customLogo} />
        {buildError ? (
          <p aria-live="polite" className="mt-3 text-center text-[13px] leading-relaxed text-red-400">
            {buildError}
          </p>
        ) : null}
      </div>

      <section className="rounded-3xl border border-zinc-900 bg-zinc-900/60 p-4">
        <label htmlFor="elqr-amount" className="text-[13px] font-medium text-zinc-500">
          Сумма
        </label>
        <div className="mt-1 flex min-w-0 items-baseline gap-2">
          <input
            id="elqr-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            placeholder="0"
            value={amountText}
            onChange={(event) => setAmountText(sanitizeAmountInput(event.target.value))}
            className="min-w-0 flex-1 bg-transparent text-[36px] font-bold leading-tight tracking-tight text-white outline-none placeholder:text-zinc-700"
          />
          <span className="shrink-0 pb-0.5 text-[17px] font-medium text-zinc-500">сом</span>
        </div>
        <p className="mt-1 text-[12px] text-zinc-600">
          Оставьте пустым для свободной суммы
        </p>
      </section>

      <div className="space-y-2">
        <Button onClick={handleShare} disabled={!link || sharing}>
          <span className="flex items-center justify-center gap-2">
            {sharing ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" size={18} />
            ) : (
              <Share2 aria-hidden="true" size={18} />
            )}
            {sharing ? 'Готовим карточку…' : 'Поделиться QR'}
          </span>
        </Button>
        <Button variant="secondary" onClick={handleCopy} disabled={!link}>
          <span className="flex items-center justify-center gap-2">
            {copied ? (
              <Check aria-hidden="true" className="text-emerald-400" size={18} />
            ) : (
              <Copy aria-hidden="true" size={18} />
            )}
            {copied ? 'Скопировано' : 'Скопировать ссылку'}
          </span>
        </Button>
      </div>

      <div className="min-h-5 text-center text-[13px]" aria-live="polite">
        {feedback ? (
          <span className={feedback.tone === 'success' ? 'text-emerald-400' : 'text-red-400'}>
            {feedback.text}
          </span>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-3xl border border-zinc-900 bg-zinc-900/60">
        <button
          type="button"
          aria-expanded={settingsOpen}
          aria-controls="elqr-settings"
          onClick={() => setSettingsOpen((open) => !open)}
          className="flex w-full items-center justify-between px-4 py-4 text-left"
        >
          <span className="flex items-center gap-2 text-[15px] font-medium text-zinc-300">
            <Settings2 aria-hidden="true" size={17} />
            Настройки QR
          </span>
          <ChevronDown
            aria-hidden="true"
            size={18}
            className={cn(
              'text-zinc-500 transition-transform duration-200',
              settingsOpen && 'rotate-180',
            )}
          />
        </button>

        {settingsOpen ? (
          <div id="elqr-settings" className="space-y-4 border-t border-zinc-800/70 px-4 py-4">
            <div className="space-y-2.5">
              <p className="text-[13px] font-medium text-zinc-500">Логотип в центре QR</p>
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1">
                  <img
                    src={customLogo ?? DEFAULT_LOGO_URL}
                    alt="Текущий логотип QR"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-zinc-200">
                    {customLogo ? 'Свой логотип' : 'Стандартный логотип'}
                  </p>
                  <p className="text-[12px] text-zinc-500">
                    Синхронизируется между вашими устройствами
                  </p>
                </div>
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoFileChange}
                className="hidden"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={logoBusy}
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-white transition-transform duration-150 active:scale-[0.97] disabled:opacity-50"
                >
                  {logoBusy ? (
                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <ImagePlus size={15} aria-hidden="true" />
                  )}
                  {customLogo ? 'Заменить логотип' : 'Загрузить логотип'}
                </button>
                {customLogo ? (
                  <button
                    type="button"
                    onClick={handleResetLogo}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800/70 px-3 text-[13px] font-medium text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Сбросить
                  </button>
                ) : null}
              </div>
              {logoError ? (
                <p aria-live="polite" className="text-[12px] text-red-400">
                  {logoError}
                </p>
              ) : null}
            </div>

            <div className="border-t border-zinc-800/60 pt-4">
              <label htmlFor="elqr-phone" className="text-[13px] font-medium text-zinc-500">
                Номер получателя
              </label>
              <input
                id="elqr-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="996550997709"
                value={phone}
                onChange={(event) => {
                  userEditedPhoneRef.current = true
                  setPhone(event.target.value.replace(/\D/g, '').slice(0, 15))
                }}
                className="mt-1 h-11 w-full rounded-2xl bg-zinc-800/70 px-3 text-[16px] tabular-nums text-white outline-none placeholder:text-zinc-600"
              />
              <p className="mt-1 text-[12px] text-zinc-600">
                Пусто — номер из шаблона mbank
              </p>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[15px] text-zinc-200">Скрыть имя получателя</p>
                <p className="text-[12px] text-zinc-500">Убрать тег 59 из QR</p>
              </div>
              <Toggle
                checked={hideName}
                onChange={setHideName}
                ariaLabel="Скрыть имя получателя"
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
