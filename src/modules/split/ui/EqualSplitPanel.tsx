/**
 * Карта файла:
 * - EqualSplitPanel — режим А «Поровну на всех»: степпер людей,
 *   редактируемые имена, недавние друзья, округление, статус «Оплатил»,
 *   копирование суммы по тапу, шаринг QR, запись в долги и общий текст в чат
 */

import {
  Check,
  CheckCircle2,
  Circle,
  Loader2,
  Minus,
  Plus,
  QrCode,
  Share2,
  UserPlus,
  Users,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { debtService } from '@/modules/debts'
import { copyToClipboard } from '@/modules/qr/lib/clipboard'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { Receipt, RoundingMode } from '../model/types'
import { equalSplitTotal, roundShareAmount, splitEqually } from '../lib/calc'
import { loadRecentFriends, saveRecentFriend } from '../lib/recentFriends'
import { shareQuickElqrCard, shareSplitSummary } from '../lib/shareSummary'

interface EqualSplitPanelProps {
  receipt: Receipt
  rounding: RoundingMode
  onShowQr: (amount: number, comment?: string) => void
}

const MAX_PEOPLE = 20

function pruneIndexes(set: Set<number>, nextCount: number): Set<number> {
  let changed = false
  const next = new Set<number>()
  for (const value of set) {
    if (value < nextCount) {
      next.add(value)
    } else {
      changed = true
    }
  }
  return changed ? next : set
}

function toggleIndex(set: Set<number>, index: number): Set<number> {
  const next = new Set(set)
  if (next.has(index)) {
    next.delete(index)
  } else {
    next.add(index)
  }
  return next
}

export function EqualSplitPanel({ receipt, rounding, onShowQr }: EqualSplitPanelProps) {
  const [names, setNames] = useState<string[]>(['Гость 1', 'Гость 2'])
  const [recentFriends, setRecentFriends] = useState<string[]>(() => loadRecentFriends())
  const [shownIndexes, setShownIndexes] = useState<Set<number>>(() => new Set())
  const [paidIndexes, setPaidIndexes] = useState<Set<number>>(() => new Set())
  const [debtSavedIndexes, setDebtSavedIndexes] = useState<Set<number>>(() => new Set())
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const [sharingIndex, setSharingIndex] = useState<number | null>(null)
  const [savingDebtIndex, setSavingDebtIndex] = useState<number | null>(null)
  const [sharingSummary, setSharingSummary] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const total = equalSplitTotal(receipt)
  const amounts = useMemo(
    () =>
      splitEqually(total, names.length).map((amount) =>
        roundShareAmount(amount, rounding),
      ),
    [total, names.length, rounding],
  )
  const restaurantLabel = receipt.restaurant_name?.trim() || 'обед'
  const average = total / Math.max(1, names.length)
  const hasRounding = new Set(amounts.map((amount) => amount.toFixed(2))).size > 1
  const paidTotal = amounts.reduce(
    (sum, amount, index) => (paidIndexes.has(index) ? sum + amount : sum),
    0,
  )
  const remainingTotal = Math.max(
    0,
    amounts.reduce((sum, amount, index) => (paidIndexes.has(index) ? sum : sum + amount), 0),
  )

  const recentChips = useMemo(() => {
    const existing = new Set(names.map((n) => n.trim().toLowerCase()))
    return recentFriends.filter((name) => !existing.has(name.toLowerCase())).slice(0, 6)
  }, [recentFriends, names])

  const changeCount = (delta: number) => {
    const nextCount = Math.min(MAX_PEOPLE, Math.max(1, names.length + delta))
    if (nextCount === names.length) {
      return
    }

    setNames((current) => {
      const next = current.slice(0, nextCount)
      while (next.length < nextCount) {
        next.push(`Гость ${next.length + 1}`)
      }
      return next
    })
    setShownIndexes((current) => pruneIndexes(current, nextCount))
    setPaidIndexes((current) => pruneIndexes(current, nextCount))
    setDebtSavedIndexes((current) => pruneIndexes(current, nextCount))
    triggerHaptic('selection')
  }

  const rename = (index: number, value: string) => {
    setNames((current) =>
      current.map((name, currentIndex) => (currentIndex === index ? value : name)),
    )
  }

  const applyRecentName = (friendName: string) => {
    const defaultSlot = names.findIndex((name, idx) => name.trim() === `Гость ${idx + 1}` || !name.trim())
    if (defaultSlot >= 0) {
      rename(defaultSlot, friendName)
    } else if (names.length < MAX_PEOPLE) {
      setNames((current) => [...current, friendName])
    }
    setRecentFriends(saveRecentFriend(friendName))
    triggerHaptic('selection')
  }

  const displayNameFor = (index: number) => names[index]?.trim() || `Гость ${index + 1}`

  const showQr = (amount: number, index: number) => {
    if (amount <= 0) {
      return
    }
    const displayName = displayNameFor(index)
    if (names[index]?.trim() && !/^Гость \d+$/.test(displayName)) {
      setRecentFriends(saveRecentFriend(displayName))
    }
    setShownIndexes((current) => {
      if (current.has(index)) {
        return current
      }
      const next = new Set(current)
      next.add(index)
      return next
    })
    triggerHaptic('light')
    onShowQr(amount, `Доля за ${restaurantLabel} — ${displayName}`)
  }

  const copyAmount = async (amount: number, index: number) => {
    const value = Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace('.', ',')
    const ok = await copyToClipboard(value)
    if (!ok) {
      return
    }
    triggerHaptic('selection')
    setCopiedIndex(index)
    window.setTimeout(() => {
      setCopiedIndex((current) => (current === index ? null : current))
    }, 1500)
  }

  const shareQr = async (amount: number, index: number) => {
    if (amount <= 0 || sharingIndex !== null) {
      return
    }
    setSharingIndex(index)
    setFeedback(null)
    try {
      const result = await shareQuickElqrCard(amount)
      if (result !== 'cancelled') {
        setShownIndexes((current) => new Set(current).add(index))
        triggerHaptic('success')
      }
    } catch {
      setFeedback('Не удалось подготовить карточку QR')
    } finally {
      setSharingIndex(null)
    }
  }

  const saveDebt = async (amount: number, index: number) => {
    if (amount <= 0 || savingDebtIndex !== null || debtSavedIndexes.has(index)) {
      return
    }
    setSavingDebtIndex(index)
    setFeedback(null)
    try {
      const personName = displayNameFor(index)
      await debtService.create({
        person_name: personName,
        amount,
        direction: 'owed_to_me',
        note: `Сплит: ${restaurantLabel}`,
      })
      setDebtSavedIndexes((current) => new Set(current).add(index))
      if (!/^Гость \d+$/.test(personName)) {
        setRecentFriends(saveRecentFriend(personName))
      }
      triggerHaptic('success')
      setFeedback(`Долг для ${personName} сохранён`)
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : 'Не удалось сохранить долг')
    } finally {
      setSavingDebtIndex(null)
    }
  }

  const handleShareSummary = async () => {
    if (sharingSummary) {
      return
    }
    setSharingSummary(true)
    setFeedback(null)
    try {
      const result = await shareSplitSummary({
        restaurant: restaurantLabel,
        total,
        entries: names.map((_, index) => ({
          name: displayNameFor(index),
          amount: amounts[index] ?? 0,
          paid: paidIndexes.has(index),
        })),
      })
      if (result === 'shared') {
        triggerHaptic('success')
      } else if (result === 'copied') {
        triggerHaptic('success')
        setFeedback('Итог с ссылками скопирован')
      } else {
        setFeedback('Не удалось скопировать итог')
      }
    } finally {
      setSharingSummary(false)
    }
  }

  return (
    <div className="space-y-3">
      <section className="rounded-3xl bg-zinc-900 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-zinc-500">Итого к делению</p>
            <p className="text-[24px] font-bold tracking-tight tabular-nums">
              {formatKgsPlain(total)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => changeCount(-1)}
              disabled={names.length <= 1}
              aria-label="Убрать человека"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-800 text-white transition-transform duration-150 active:scale-[0.95] disabled:opacity-30"
            >
              <Minus size={18} />
            </button>
            <span className="min-w-8 text-center text-[18px] font-bold tabular-nums">
              {names.length}
            </span>
            <button
              type="button"
              onClick={() => changeCount(1)}
              disabled={names.length >= MAX_PEOPLE}
              aria-label="Добавить человека"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-800 text-white transition-transform duration-150 active:scale-[0.95] disabled:opacity-30"
            >
              <Plus size={18} />
            </button>
          </div>
        </div>

        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-zinc-500">
          <Users size={14} className="shrink-0" />
          Примерно {formatKgsPlain(average)} с человека
          {hasRounding ? ' · остаток распределён' : ''}
        </p>

        {paidTotal > 0 ? (
          <p className="mt-1 text-[12px] text-emerald-400">
            Оплачено: {formatKgsPlain(paidTotal)} · осталось: {formatKgsPlain(remainingTotal)}
          </p>
        ) : null}

        <button
          type="button"
          onClick={handleShareSummary}
          disabled={sharingSummary || total <= 0}
          className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.98] disabled:opacity-40"
        >
          {sharingSummary ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Share2 size={15} />
          )}
          Поделиться итогом в чат
        </button>

        {feedback ? (
          <p className="mt-2 text-center text-[12px] text-emerald-400" aria-live="polite">
            {feedback}
          </p>
        ) : null}
      </section>

      {recentChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 px-1">
          <span className="text-[11px] text-zinc-500">Недавние:</span>
          {recentChips.map((friend) => (
            <button
              key={friend}
              type="button"
              onClick={() => applyRecentName(friend)}
              className="flex h-8 items-center rounded-full bg-zinc-900 px-3 text-[12px] text-zinc-300 transition-transform duration-150 active:scale-[0.96]"
            >
              {friend}
            </button>
          ))}
        </div>
      ) : (
        <p className="px-1 text-[12px] leading-snug text-zinc-500">
          Имена можно изменить — они попадут в комментарий к QR. Нажмите на сумму, чтобы скопировать.
        </p>
      )}

      {names.map((name, index) => {
        const amount = amounts[index] ?? 0
        const isShown = shownIndexes.has(index)
        const isPaid = paidIndexes.has(index)
        const isDebtSaved = debtSavedIndexes.has(index)

        return (
          <section
            key={index}
            className={cn(
              'rounded-3xl border bg-zinc-900 p-4 transition-colors',
              isPaid ? 'border-emerald-500/35' : 'border-transparent',
            )}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-[13px] font-bold text-zinc-400">
                {index + 1}
              </div>
              <input
                value={name}
                onChange={(event) => rename(index, event.target.value)}
                aria-label={`Имя участника ${index + 1}`}
                placeholder={`Гость ${index + 1}`}
                maxLength={60}
                className="h-10 min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-white outline-none placeholder:text-zinc-600"
              />
              <button
                type="button"
                onClick={() => void copyAmount(amount, index)}
                title="Нажмите, чтобы скопировать сумму"
                className="shrink-0 text-right text-[18px] font-bold tabular-nums text-white transition-opacity active:opacity-60"
              >
                {copiedIndex === index ? (
                  <span className="text-[13px] font-semibold text-emerald-400">Скопировано</span>
                ) : (
                  formatKgsPlain(amount)
                )}
              </button>
            </div>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => showQr(amount, index)}
                disabled={amount <= 0}
                className={cn(
                  'flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold transition-transform duration-150 active:scale-[0.98] disabled:opacity-30',
                  isShown ? 'bg-zinc-800 text-emerald-400' : 'bg-white text-black',
                )}
              >
                {isShown ? <Check size={16} /> : <QrCode size={16} />}
                {isShown ? 'QR показан' : 'Показать QR'}
              </button>
              <button
                type="button"
                onClick={() => void shareQr(amount, index)}
                disabled={amount <= 0 || sharingIndex === index}
                aria-label={`Поделиться QR для ${displayNameFor(index)}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-zinc-200 transition-transform duration-150 active:scale-[0.95] disabled:opacity-30"
              >
                {sharingIndex === index ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Share2 size={16} />
                )}
              </button>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaidIndexes((current) => toggleIndex(current, index))
                  triggerHaptic('selection')
                }}
                disabled={amount <= 0}
                className={cn(
                  'flex h-9 items-center justify-center gap-1.5 rounded-xl text-[12px] font-semibold transition-transform duration-150 active:scale-[0.97] disabled:opacity-30',
                  isPaid ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800/70 text-zinc-300',
                )}
              >
                {isPaid ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                {isPaid ? 'Оплачено' : 'Оплатил'}
              </button>

              <button
                type="button"
                onClick={() => void saveDebt(amount, index)}
                disabled={amount <= 0 || isDebtSaved || savingDebtIndex === index}
                className={cn(
                  'flex h-9 items-center justify-center gap-1.5 rounded-xl text-[12px] font-semibold transition-transform duration-150 active:scale-[0.97] disabled:opacity-40',
                  isDebtSaved
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-zinc-800/70 text-zinc-300',
                )}
              >
                {savingDebtIndex === index ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : isDebtSaved ? (
                  <Check size={14} />
                ) : (
                  <UserPlus size={14} />
                )}
                {isDebtSaved ? 'В долгах' : 'В долг'}
              </button>
            </div>
          </section>
        )
      })}
    </div>
  )
}
