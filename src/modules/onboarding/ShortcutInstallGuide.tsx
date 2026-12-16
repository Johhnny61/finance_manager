/**
 * Карта файла:
 * - ShortcutInstallGuide — пошаговая установка iCloud-шорткатов на iPhone:
 *   копирование токена, установка шорткатов в 1 тап и шпаргалка по автозапуску.
 */

import { BellRing, Check, ChevronDown, Copy, Download, Wallet } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import {
  APPLE_WALLET_SHORTCUT_URL,
  BANK_PUSH_SHORTCUT_URL,
} from '@/config/shortcuts'
import { cn } from '@/shared/lib/cn'
import type { DbBankId } from '@/shared/model/database'

const BANK_LABELS: Record<DbBankId, string> = {
  mbank: 'MBANK',
  bakai: 'Bakai Bank',
  optima: 'Optima Bank',
  simbank: 'Simbank (Simba)',
  demir: 'DemirBank',
  kicb: 'KICB',
  other: 'Другой банк',
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Safari / WebView могут запретить Clipboard API — пробуем fallback.
    }
  }

  if (typeof document === 'undefined') {
    return false
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'

  try {
    document.body.appendChild(textarea)
    textarea.select()
    textarea.setSelectionRange(0, textarea.value.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

export interface ShortcutInstallGuideProps {
  ingestToken: string
  trackedBanks?: readonly DbBankId[]
  className?: string
}

export function ShortcutInstallGuide({
  ingestToken,
  trackedBanks = [],
  className,
}: ShortcutInstallGuideProps) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const helpId = useId()

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleCopyToken = async () => {
    if (!ingestToken) {
      setCopyError('Токен ещё не загружен. Обновите экран и попробуйте снова.')
      return
    }

    const copiedOk = await copyText(ingestToken)
    if (!copiedOk) {
      setCopyError('Не удалось скопировать токен. Попробуйте ещё раз.')
      return
    }

    setCopyError('')
    setCopied(true)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false)
      copyTimerRef.current = null
    }, 2600)
  }

  const selectedBankLabels = Array.from(new Set(trackedBanks)).map(
    (bankId) => BANK_LABELS[bankId],
  )
  const bankTriggerStep =
    selectedBankLabels.length > 0
      ? `Выберите приложения банков: ${selectedBankLabels.join(', ')}.`
      : 'Выберите приложения банков, которые вы отслеживаете.'

  return (
    <div className={cn('space-y-3', className)}>
      <section className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-400">
            1
          </span>
          <h3 className="text-[14px] font-semibold text-zinc-100">
            Шаг 1 — Скопируйте токен
          </h3>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-zinc-500">
          Он понадобится при установке шортката: iPhone сам предложит вставить токен из
          буфера.
        </p>
        <button
          type="button"
          disabled={!ingestToken}
          onClick={() => void handleCopyToken()}
          className={cn(
            'mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-semibold transition-transform duration-150 active:scale-[0.97] disabled:opacity-40',
            copied
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
              : 'bg-emerald-400 text-black',
          )}
        >
          {copied ? <Check size={18} /> : <Copy size={18} />}
          {copied ? 'Скопировано ✓' : 'Скопировать мой токен'}
        </button>
        {copyError ? (
          <p role="alert" className="mt-2 text-[12px] leading-relaxed text-red-400">
            {copyError}
          </p>
        ) : null}
      </section>

      <section className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-400">
            2
          </span>
          <h3 className="text-[14px] font-semibold text-zinc-100">
            Шаг 2 — Установите шорткаты в 1 тап
          </h3>
        </div>
        <div className="mt-3 space-y-2">
          <a
            href={BANK_PUSH_SHORTCUT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 px-4 py-3 text-center text-[13px] font-semibold leading-snug text-white transition-transform duration-150 active:scale-[0.97]"
          >
            <Download size={16} className="shrink-0 text-emerald-400" />
            Установить шорткат для банков (MBANK, Bakai, Simba, Optima)
          </a>
          <a
            href={APPLE_WALLET_SHORTCUT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 px-4 py-3 text-center text-[13px] font-semibold leading-snug text-white transition-transform duration-150 active:scale-[0.97]"
          >
            <Download size={16} className="shrink-0 text-emerald-400" />
            Установить шорткат для Apple Pay (Wallet)
          </a>
        </div>
        <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500">
          При добавлении команды iPhone попросит вставить токен — просто нажмите “Вставить”
        </p>
      </section>

      <section className="rounded-3xl border border-zinc-800 bg-zinc-900/60">
        <button
          type="button"
          aria-expanded={helpOpen}
          aria-controls={helpId}
          onClick={() => setHelpOpen((value) => !value)}
          className="flex w-full items-center gap-2.5 p-4 text-left"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-400">
            3
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-zinc-100">
              Шаг 3 — Включите автозапуск в «Командах»
            </span>
            <span className="mt-0.5 block text-[12px] leading-relaxed text-zinc-500">
              Как привязать шорткаты к «Уведомлению» и «Транзакции»
            </span>
          </span>
          <ChevronDown
            size={18}
            className={cn(
              'shrink-0 text-zinc-500 transition-transform duration-200',
              helpOpen && 'rotate-180',
            )}
          />
        </button>

        {helpOpen ? (
          <div
            id={helpId}
            className="space-y-4 border-t border-zinc-800 px-4 pb-4 pt-4"
          >
            <div>
              <p className="flex items-center gap-2 text-[12px] font-semibold text-zinc-200">
                <BellRing size={14} className="shrink-0 text-emerald-400" />
                Триггер «Уведомление» — банковские пуши
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[12px] leading-relaxed text-zinc-400">
                <li>«Команды» → «Автоматизация» → «+» → «Уведомление».</li>
                <li>{bankTriggerStep}</li>
                <li>Включите «Запускать немедленно».</li>
                <li>
                  Выберите действие «Запустить шорткат» → установленный банковский шорткат.
                </li>
              </ol>
            </div>

            <div>
              <p className="flex items-center gap-2 text-[12px] font-semibold text-zinc-200">
                <Wallet size={14} className="shrink-0 text-emerald-400" />
                Триггер «Транзакция» — Apple Pay
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[12px] leading-relaxed text-zinc-400">
                <li>
                  «Команды» → «Автоматизация» → «+» → «Транзакция» (Wallet / Apple Pay).
                </li>
                <li>Выберите карты и включите «Запускать немедленно».</li>
                <li>
                  Выберите действие «Запустить шорткат» → установленный шорткат для Apple Pay.
                </li>
              </ol>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
