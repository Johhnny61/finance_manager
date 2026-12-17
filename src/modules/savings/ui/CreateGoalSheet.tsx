/**
 * Карта файла:
 * - CreateGoalSheet — мастер создания копилки: банки по правилу разных банков,
 *   вставка QR/ссылки, инструкция, затем название/сумма/срок
 */

import { ChevronLeft, Link2, PiggyBank } from 'lucide-react'
import { useEffect, useState } from 'react'
import { parseSavingsQrLink } from '@/lib/elqr'
import { cn } from '@/shared/lib/cn'
import { BANK_DISPLAY_ORDER, BANK_SHORT_LABELS } from '@/shared/model/banks'
import type { DbBankId, DbSavingsGoal } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { savingsService } from '../api/savingsService'
import { CalibrationPanel } from './CalibrationPanel'

export const SAVINGS_STORAGE_BANKS: readonly DbBankId[] = ['bakai', 'mbank']

export function recommendStorageBank(primaryBank: DbBankId): DbBankId {
  return primaryBank === 'bakai' ? 'mbank' : 'bakai'
}

function nextTopupBank(storage: DbBankId, primaryBank: DbBankId): DbBankId {
  if (primaryBank !== storage) {
    return primaryBank
  }
  return BANK_DISPLAY_ORDER.find((bank) => bank !== storage && bank !== 'other') ?? 'mbank'
}

interface CreateGoalSheetProps {
  open: boolean
  primaryBank: DbBankId
  onClose: () => void
  onCreated: (goal: DbSavingsGoal) => void
  onUpdated?: (goal: DbSavingsGoal) => void
}

export function CreateGoalSheet({
  open,
  primaryBank,
  onClose,
  onCreated,
  onUpdated,
}: CreateGoalSheetProps) {
  const recommended = recommendStorageBank(primaryBank)
  const storageOptions = SAVINGS_STORAGE_BANKS.filter((bank) => bank !== primaryBank)
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [createdGoal, setCreatedGoal] = useState<DbSavingsGoal | null>(null)
  const [storageBank, setStorageBank] = useState<DbBankId>(recommended)
  const [topupBank, setTopupBank] = useState<DbBankId>(() =>
    nextTopupBank(recommended, primaryBank),
  )
  const [accountNumber, setAccountNumber] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [linkInput, setLinkInput] = useState('')
  const [linkNotice, setLinkNotice] = useState('')
  const [title, setTitle] = useState('')
  const [targetAmount, setTargetAmount] = useState('')
  const [deadline, setDeadline] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }
    const nextStorage = recommendStorageBank(primaryBank)
    setStep(0)
    setCreatedGoal(null)
    setStorageBank(nextStorage)
    setTopupBank(nextTopupBank(nextStorage, primaryBank))
    setAccountNumber('')
    setRecipientName('')
    setLinkInput('')
    setLinkNotice('')
    setTitle('')
    setTargetAmount('')
    setDeadline('')
    setError('')
    setSaving(false)
  }, [open, primaryBank])

  const topupOptions = BANK_DISPLAY_ORDER.filter((bank) => bank !== storageBank)

  const chooseStorage = (bank: DbBankId) => {
    if (bank === primaryBank) {
      return
    }
    setStorageBank(bank)
    if (topupBank === bank) {
      setTopupBank(nextTopupBank(bank, primaryBank))
    }
    setError('')
  }

  const applyLink = (raw: string) => {
    const parsed = parseSavingsQrLink(raw)
    if (!parsed) {
      setError('Не удалось распознать ссылку. Нужна ссылка bakai.app#, app.mbank.kg/qr/# или pay.payqr.kg/#')
      setLinkNotice('')
      return
    }
    if (parsed.bank === primaryBank) {
      setError(
        `Это ссылка основного банка ${BANK_SHORT_LABELS[parsed.bank]}: копилка в нём недоступна — переводы между своими счетами внутри одного банка не работают`,
      )
      setLinkNotice('')
      return
    }
    setStorageBank(parsed.bank)
    if (topupBank === parsed.bank) {
      setTopupBank(nextTopupBank(parsed.bank, primaryBank))
    }
    setAccountNumber(parsed.accountNumber)
    if (parsed.recipientName) {
      setRecipientName(parsed.recipientName)
    }
    setError('')
    setLinkNotice('Ссылка распознана: счёт и получатель подставлены')
  }

  const pasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error('clipboard unavailable')
      }
      const text = await navigator.clipboard.readText()
      setLinkInput(text)
      applyLink(text)
    } catch {
      setError('Не удалось прочитать буфер обмена — вставьте ссылку в поле вручную')
      setLinkNotice('')
    }
  }

  const stepZeroValid =
    storageBank !== primaryBank &&
    storageBank !== topupBank &&
    accountNumber.length === 16 &&
    recipientName.trim().length > 0

  const parsedTarget = Number(targetAmount.replace(/\s/g, '').replace(',', '.'))
  const stepOneValid = title.trim().length > 0 && Number.isFinite(parsedTarget) && parsedTarget > 0

  const save = async () => {
    if (!stepOneValid || saving) {
      return
    }
    setSaving(true)
    setError('')
    try {
      const goal = await savingsService.createGoal({
        title: title.trim(),
        target_amount: parsedTarget,
        deadline: deadline || null,
        storage_bank: storageBank,
        topup_bank: topupBank,
        account_number: accountNumber,
        recipient_name: recipientName.trim(),
      })
      onCreated(goal)
      setCreatedGoal(goal)
      setStep(2)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось создать копилку')
    } finally {
      setSaving(false)
    }
  }

  const stepTitle =
    step === 0
      ? 'Новая копилка · банки'
      : step === 1
        ? 'Новая копилка · цель'
        : 'Новая копилка · калибровка'

  return (
    <BottomSheet
      open={open}
      title={
        <div className="flex items-center gap-2">
          {step === 1 ? (
            <button
              type="button"
              aria-label="Назад к выбору банков"
              onClick={() => setStep(0)}
              className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300"
            >
              <ChevronLeft size={17} />
            </button>
          ) : (
            <span className="ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
              <PiggyBank size={17} />
            </span>
          )}
          <span className="min-w-0 truncate">{stepTitle}</span>
        </div>
      }
      onClose={onClose}
      fullHeight
    >
      {step === 0 ? (
        <>
          <p className="rounded-2xl bg-amber-400/10 px-3.5 py-3 text-[12px] leading-relaxed text-amber-200">
            В основном банке {BANK_SHORT_LABELS[primaryBank]} копилку создать нельзя: переводы
            между своими счетами внутри одного банка по QR не работают. Рекомендуем{' '}
            {BANK_SHORT_LABELS[recommended]}.
          </p>

          <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">
            Банк, где лежит копилка
          </p>
          <div className="grid grid-cols-2 gap-2">
            {storageOptions.map((bank) => {
              const active = storageBank === bank
              return (
                <button
                  key={bank}
                  type="button"
                  onClick={() => chooseStorage(bank)}
                  className={cn(
                    'flex min-h-[46px] flex-col items-start justify-center rounded-2xl px-3.5 py-2 text-left transition-transform duration-150 active:scale-[0.97]',
                    active ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40' : 'bg-zinc-800 text-zinc-200',
                  )}
                >
                  <span className="text-[15px] font-semibold">{BANK_SHORT_LABELS[bank]}</span>
                  {bank === recommended ? (
                    <span className="text-[10px] font-medium text-emerald-400/80">
                      Рекомендуем
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-zinc-500">
            QR-пополнение копилки доступно для Bakai и MBANK. Банк-источник должен отличаться от
            банка копилки.
          </p>

          <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">
            Из какого банка пополняете
          </p>
          <SegmentedControl
            value={topupBank}
            onChange={setTopupBank}
            options={topupOptions.slice(0, 4).map((bank) => ({
              value: bank,
              label: BANK_SHORT_LABELS[bank],
            }))}
            compact
          />
          {topupOptions.length > 4 ? (
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {topupOptions.slice(4).map((bank) => (
                <button
                  key={bank}
                  type="button"
                  onClick={() => setTopupBank(bank)}
                  className={cn(
                    'h-9 rounded-xl text-[12px] font-semibold transition-colors',
                    topupBank === bank ? 'bg-zinc-700 text-white' : 'bg-zinc-800/70 text-zinc-400',
                  )}
                >
                  {BANK_SHORT_LABELS[bank]}
                </button>
              ))}
            </div>
          ) : null}

          <details className="mt-4 rounded-2xl bg-zinc-800/60 px-4 py-3">
            <summary className="cursor-pointer select-none text-[13px] font-medium text-zinc-300">
              Как получить 16 цифр счёта
            </summary>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[12px] leading-relaxed text-zinc-400">
              <li>Откройте приложение банка и откройте обычный виртуальный счёт.</li>
              <li>
                Скопируйте его 16-значный номер или QR/ссылку для пополнения
                (bakai.app#, app.mbank.kg/qr/#, pay.payqr.kg/#).
              </li>
              <li>
                Вставьте ссылку сюда — номер счёта и имя получателя подставятся сами; номер
                также можно ввести вручную.
              </li>
            </ol>
          </details>

          <div className="mt-4">
            <div className="flex items-center gap-2">
              <input
                value={linkInput}
                onChange={(event) => {
                  const value = event.target.value
                  setLinkInput(value)
                  if (value.trim().length > 20) {
                    applyLink(value)
                  }
                }}
                placeholder="Ссылка из банка"
                className="h-11 min-w-0 flex-1 rounded-2xl bg-zinc-800 px-3.5 text-[16px] text-white outline-none placeholder:text-zinc-600"
              />
              <button
                type="button"
                onClick={() => void pasteFromClipboard()}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97]"
              >
                <Link2 size={15} />
                Вставить из QR/ссылки
              </button>
            </div>
            {linkNotice ? (
              <p className="mt-2 text-[12px] font-medium text-emerald-400">{linkNotice}</p>
            ) : null}
          </div>

          <label className="mt-4 block">
            <span className="mb-2 block text-[13px] font-medium text-zinc-500">
              Номер счёта (16 цифр)
            </span>
            <input
              inputMode="numeric"
              value={accountNumber}
              onChange={(event) =>
                setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 16))
              }
              placeholder="1242070156554788"
              className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none placeholder:text-zinc-600"
            />
          </label>

          <label className="mt-3 block">
            <span className="mb-2 block text-[13px] font-medium text-zinc-500">
              Имя получателя
            </span>
            <input
              value={recipientName}
              onChange={(event) => setRecipientName(event.target.value)}
              placeholder="Как в банке, например Zhediger ZH."
              maxLength={80}
              className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
            />
          </label>

          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
            >
              {error}
            </p>
          ) : null}

          <Button className="mt-5" disabled={!stepZeroValid} onClick={() => setStep(1)}>
            Далее
          </Button>
        </>
      ) : step === 1 ? (
        <>
          <div className="rounded-2xl bg-zinc-800/60 px-4 py-3 text-[12px] leading-relaxed text-zinc-400">
            Копилка: <span className="font-semibold text-zinc-200">{BANK_SHORT_LABELS[storageBank]}</span>
            {' · '}пополнение из{' '}
            <span className="font-semibold text-zinc-200">{BANK_SHORT_LABELS[topupBank]}</span>
            <br />
            Счёт: <span className="tabular-nums text-zinc-300">{accountNumber}</span>
          </div>

          <label className="mt-4 block">
            <span className="mb-2 block text-[13px] font-medium text-zinc-500">Название цели</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Например, Подушка безопасности"
              maxLength={80}
              className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
            />
          </label>

          <label className="mt-3 block">
            <span className="mb-2 block text-[13px] font-medium text-zinc-500">
              Целевая сумма, сом
            </span>
            <input
              inputMode="decimal"
              value={targetAmount}
              onChange={(event) => setTargetAmount(event.target.value)}
              placeholder="100000"
              className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none placeholder:text-zinc-600"
            />
          </label>

          <label className="mt-3 block">
            <span className="mb-2 block text-[13px] font-medium text-zinc-500">
              Срок (необязательно)
            </span>
            <span className="block min-w-0 overflow-hidden rounded-2xl bg-zinc-800">
              <input
                type="date"
                value={deadline}
                onChange={(event) => setDeadline(event.target.value)}
                className="box-border h-12 w-full min-w-0 max-w-full appearance-none bg-transparent px-4 text-[16px] text-white outline-none"
                style={{ colorScheme: 'dark' }}
              />
            </span>
          </label>

          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
            >
              {error}
            </p>
          ) : null}

          <Button className="mt-5" disabled={!stepOneValid || saving} onClick={() => void save()}>
            {saving ? 'Создаём…' : 'Создать копилку'}
          </Button>
        </>
      ) : createdGoal ? (
        <CalibrationPanel
          goal={createdGoal}
          onGoalUpdated={(next) => {
            setCreatedGoal(next)
            onUpdated?.(next)
          }}
          onDone={(next) => {
            onUpdated?.(next)
            onClose()
          }}
          onSkip={(next) => {
            onUpdated?.(next)
            onClose()
          }}
        />
      ) : null}
    </BottomSheet>
  )
}
