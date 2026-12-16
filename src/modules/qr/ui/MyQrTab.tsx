/**
 * Карта файла:
 * - MyQrTab — вкладка «Мой QR»: дефолтный ELQR, сумма/примечание, настройки получателя,
 *   шаринг PNG-карточки и копирование ссылки
 */

import { Check, ChevronDown, Copy, LoaderCircle, Settings2, Share2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildElqrLink, ELQR_COMMENT_MAX_LENGTH } from '@/lib/elqr'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import { Button } from '@/shared/ui/Button'
import { Toggle } from '@/shared/ui/Toggle'
import { shareElqrCard } from '../lib/cardImage'
import { copyToClipboard } from '../lib/clipboard'
import { ElqrCard } from './ElqrCard'

export interface MyQrDraft {
  amount?: number
  comment?: string
  key: number
}

interface MyQrTabProps {
  draft?: MyQrDraft
}

const PHONE_STORAGE_KEY = 'myfinance.elqr.phone'
const HIDE_NAME_STORAGE_KEY = 'myfinance.elqr.hideMerchantName'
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

export function MyQrTab({ draft }: MyQrTabProps) {
  const [amountText, setAmountText] = useState('')
  const [comment, setComment] = useState('')
  const [phone, setPhone] = useState(() => readStoredString(PHONE_STORAGE_KEY))
  const [hideName, setHideName] = useState(() => readStoredBoolean(HIDE_NAME_STORAGE_KEY))
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [link, setLink] = useState('')
  const [buildError, setBuildError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const requestRef = useRef(0)
  const draftKeyRef = useRef<number | null>(null)
  const copiedTimerRef = useRef<number | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)

  const amount = useMemo(() => parseAmountInput(amountText), [amountText])
  const trimmedComment = comment.trim()

  useEffect(() => {
    if (!draft) {
      return
    }
    if (draftKeyRef.current === draft.key) {
      return
    }
    draftKeyRef.current = draft.key
    if (draft.key === 0 && draft.amount === undefined && !draft.comment) {
      return
    }
    setAmountText(formatDraftAmount(draft.amount))
    setComment(draft.comment ?? '')
  }, [draft])

  useEffect(() => {
    try {
      window.localStorage.setItem(PHONE_STORAGE_KEY, phone)
    } catch {
      // localStorage может быть недоступен в приватном режиме.
    }
  }, [phone])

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
          comment: trimmedComment,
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
  }, [amount, trimmedComment, phone, hideName])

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
      const result = await shareElqrCard({
        link,
        amount: amount > 0 ? amount : undefined,
        comment: trimmedComment || undefined,
      })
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

  const statusText = buildError
    ? buildError
    : link
      ? `${
          amount > 0
            ? `QR на ${formatKgsPlain(amount)}`
            : 'QR на свободную сумму — плательщик введёт сумму сам'
        }${trimmedComment ? ` · «${trimmedComment}»` : ''}`
      : 'Собираем QR…'

  return (
    <div className="space-y-4">
      <div>
        <ElqrCard link={link} amount={amount} comment={trimmedComment} />
        <p
          aria-live="polite"
          className={cn(
            'mt-3 text-center text-[13px] leading-relaxed',
            buildError ? 'text-red-400' : 'text-zinc-500',
          )}
        >
          {statusText}
        </p>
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

      <section className="rounded-3xl border border-zinc-900 bg-zinc-900/60 p-4">
        <label htmlFor="elqr-comment" className="text-[13px] font-medium text-zinc-500">
          Примечание
        </label>
        <input
          id="elqr-comment"
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={ELQR_COMMENT_MAX_LENGTH}
          placeholder="Например, За обед"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          className="mt-1 h-10 w-full bg-transparent text-[17px] text-white outline-none placeholder:text-zinc-600"
        />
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
            <div>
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
                onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 15))}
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
