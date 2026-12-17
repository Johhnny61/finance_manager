/**
 * Карта файла:
 * - SavingsGoalPage — экран цели `/savings/:id`: вкладки «Обзор» и «Настройки»,
 *   прогресс и прогноз, статус автоучёта с перекалибровкой, история с метками
 *   «Авто»/«Вручную», редактирование реквизитов, напоминания и удаление.
 * - `?topup=1` автоматически открывает шторку пополнения (переход из push).
 */

import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { triggerHaptic } from '@/lib/haptics'
import { getCategoryIcon } from '@/modules/categories'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { cn } from '@/shared/lib/cn'
import { formatDateLabel, formatKgsPlain } from '@/shared/lib/formatters'
import { BANK_DISPLAY_ORDER, BANK_SHORT_LABELS } from '@/shared/model/banks'
import type {
  DbBankId,
  DbProfile,
  DbSavingsGoal,
  DbSavingsTransaction,
  SavingsReminderFrequency,
} from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { PageShell } from '@/shared/ui/PageShell'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { Toggle } from '@/shared/ui/Toggle'
import {
  CalibrationSheet,
  computeNextReminderAt,
  forecastGoalDate,
  formatForecastDate,
  savingsService,
  SavingsTopupSheet,
  SavingsWithdrawSheet,
  SAVINGS_STORAGE_BANKS,
} from '@/modules/savings'

const DAY_MS = 24 * 60 * 60 * 1000

const GOAL_ICON_OPTIONS = [
  { name: 'piggy-bank', label: 'Копилка' },
  { name: 'plane', label: 'Путешествие' },
  { name: 'car', label: 'Машина' },
  { name: 'home', label: 'Дом' },
  { name: 'gift', label: 'Подарок' },
  { name: 'heart-pulse', label: 'Здоровье' },
  { name: 'briefcase', label: 'Работа' },
  { name: 'sparkles', label: 'Мечта' },
] as const

const GOAL_COLOR_OPTIONS = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#14b8a6',
  '#a1a1aa',
] as const

const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 7, label: 'Вс' },
] as const

type GoalTab = 'overview' | 'settings'

interface GoalFormState {
  initializedForId: string | null
  title: string
  targetAmount: string
  deadline: string
  icon: string
  color: string
  storageBank: DbBankId
  topupBank: DbBankId
  accountNumber: string
  recipientName: string
  reminderEnabled: boolean
  reminderFrequency: SavingsReminderFrequency
  reminderWeekday: number
  reminderDayOfMonth: number
  reminderTime: string
  reminderAmount: string
}

function buildForm(goal: DbSavingsGoal): GoalFormState {
  return {
    initializedForId: goal.id,
    title: goal.title,
    targetAmount: String(goal.target_amount),
    deadline: goal.deadline ?? '',
    icon: goal.icon || 'piggy-bank',
    color: goal.color || '#10b981',
    storageBank: goal.storage_bank,
    topupBank: goal.topup_bank,
    accountNumber: goal.account_number,
    recipientName: goal.recipient_name,
    reminderEnabled: goal.reminder_enabled,
    reminderFrequency: goal.reminder_frequency,
    reminderWeekday:
      typeof goal.reminder_weekday === 'number' &&
      goal.reminder_weekday >= 1 &&
      goal.reminder_weekday <= 7
        ? goal.reminder_weekday
        : 1,
    reminderDayOfMonth:
      typeof goal.reminder_day_of_month === 'number' &&
      goal.reminder_day_of_month >= 1 &&
      goal.reminder_day_of_month <= 31
        ? goal.reminder_day_of_month
        : 1,
    reminderTime: goal.reminder_time || '20:00',
    reminderAmount:
      typeof goal.reminder_amount === 'number' && goal.reminder_amount > 0
        ? String(goal.reminder_amount)
        : '',
  }
}

function parseAmountText(value: string): number {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0
}

function formatHistoryDateTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) {
    return ''
  }
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function formatReminderDateTime(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Bishkek',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function calibrationStatusText(goal: DbSavingsGoal): string {
  if (goal.calibration_status === 'active') {
    const parts = ['Автоучёт активен']
    if (goal.match_card_mask) {
      parts.push(`карта ${goal.match_card_mask}`)
    }
    if (goal.match_outflow_pattern) {
      parts.push(`шаблон «${goal.match_outflow_pattern}»`)
    }
    return parts.join(' · ')
  }
  if (goal.calibration_status === 'skipped') {
    return 'Калибровка пропущена — можно настроить позже'
  }
  return 'Не настроен — пройдите калибровку тестовым пополнением 10 сом'
}

export function SavingsGoalPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [goal, setGoal] = useState<DbSavingsGoal | null>(null)
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [history, setHistory] = useState<DbSavingsTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<GoalTab>('overview')
  const [topupOpen, setTopupOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [calibrationOpen, setCalibrationOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const [form, setForm] = useState<GoalFormState>({
    initializedForId: null,
    title: '',
    targetAmount: '',
    deadline: '',
    icon: 'piggy-bank',
    color: '#10b981',
    storageBank: 'bakai',
    topupBank: 'mbank',
    accountNumber: '',
    recipientName: '',
    reminderEnabled: false,
    reminderFrequency: 'daily',
    reminderWeekday: 1,
    reminderDayOfMonth: 1,
    reminderTime: '20:00',
    reminderAmount: '',
  })
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [settingsNotice, setSettingsNotice] = useState('')

  const reloadGoal = useCallback(async () => {
    if (!id) {
      setLoading(false)
      return
    }
    try {
      const next = await savingsService.getGoal(id)
      if (!next) {
        setGoal(null)
        setError('Копилка не найдена')
      } else {
        setGoal(next)
        setError('')
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Не удалось загрузить копилку',
      )
    } finally {
      setLoading(false)
    }
  }, [id])

  const reloadHistory = useCallback(async () => {
    if (!id) {
      return
    }
    try {
      const rows = await savingsService.listTransactions(id)
      setHistory(rows)
    } catch {
      // История не критична для отображения цели.
    }
  }, [id])

  useEffect(() => {
    let active = true
    void getFinanceAdapter()
      .getProfile()
      .then((next) => {
        if (active) {
          setProfile(next)
        }
      })
      .catch(() => undefined)
    void reloadGoal()
    void reloadHistory()
    const unsubscribe = subscribeFinanceChanges(() => {
      void reloadGoal()
      void reloadHistory()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [reloadGoal, reloadHistory])

  useEffect(() => {
    if (!goal) {
      return
    }
    setForm((current) =>
      current.initializedForId === goal.id ? current : buildForm(goal),
    )
  }, [goal])

  useEffect(() => {
    if (!goal || searchParams.get('topup') !== '1') {
      return
    }
    setTopupOpen(true)
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('topup')
        return next
      },
      { replace: true },
    )
  }, [goal, searchParams, setSearchParams])

  const primaryBank: DbBankId = profile?.primary_bank ?? 'mbank'

  const previewNextReminder = useMemo(
    () =>
      computeNextReminderAt(
        {
          reminder_enabled: form.reminderEnabled,
          reminder_frequency: form.reminderFrequency,
          reminder_weekday: form.reminderWeekday,
          reminder_day_of_month: form.reminderDayOfMonth,
          reminder_time: form.reminderTime,
        },
        new Date(),
      ),
    [
      form.reminderEnabled,
      form.reminderFrequency,
      form.reminderWeekday,
      form.reminderDayOfMonth,
      form.reminderTime,
    ],
  )

  const paceSuggestion = useMemo(() => {
    if (!goal) {
      return null
    }
    const createdMs = new Date(goal.created_at).getTime()
    const nowMs = Date.now()
    if (!Number.isFinite(createdMs) || !Number.isFinite(nowMs)) {
      return null
    }
    const elapsedDays = Math.max(1, (nowMs - createdMs) / DAY_MS)
    const perDay = goal.current_amount / elapsedDays
    if (!Number.isFinite(perDay) || perDay <= 0) {
      return null
    }
    const multiplier =
      form.reminderFrequency === 'weekly'
        ? 7
        : form.reminderFrequency === 'monthly'
          ? 30
          : 1
    const raw = perDay * multiplier
    const rounded = raw >= 100 ? Math.round(raw / 10) * 10 : Math.round(raw)
    return Math.max(1, rounded)
  }, [goal, form.reminderFrequency])

  const pacePeriodLabel =
    form.reminderFrequency === 'weekly'
      ? 'в неделю'
      : form.reminderFrequency === 'monthly'
        ? 'в месяц'
        : 'в день'

  const handleGoalUpdate = useCallback(
    (updated: DbSavingsGoal) => {
      setGoal((current) =>
        current && current.id === updated.id ? updated : current,
      )
      void reloadHistory()
    },
    [reloadHistory],
  )

  const updateForm = (patch: Partial<GoalFormState>) => {
    setSettingsNotice('')
    setForm((current) => ({ ...current, ...patch }))
  }

  const saveSettings = async () => {
    if (!goal || savingSettings) {
      return
    }
    setSavingSettings(true)
    setSettingsError('')
    setSettingsNotice('')
    try {
      const target = parseAmountText(form.targetAmount)
      if (target <= 0) {
        throw new Error('Целевая сумма должна быть больше 0')
      }
      const reminderAmountRaw = form.reminderAmount.replace(/\s/g, '').replace(',', '.')
      const reminderAmount =
        reminderAmountRaw.trim().length === 0 ? null : Number(reminderAmountRaw)
      if (
        reminderAmount !== null &&
        (!Number.isFinite(reminderAmount) || reminderAmount < 0)
      ) {
        throw new Error('Сумма напоминания должна быть неотрицательным числом')
      }
      const nextReminderAt = computeNextReminderAt(
        {
          reminder_enabled: form.reminderEnabled,
          reminder_frequency: form.reminderFrequency,
          reminder_weekday: form.reminderWeekday,
          reminder_day_of_month: form.reminderDayOfMonth,
          reminder_time: form.reminderTime,
        },
        new Date(),
      )
      const updated = await savingsService.updateGoal(goal.id, {
        title: form.title,
        target_amount: target,
        deadline: form.deadline || null,
        icon: form.icon,
        color: form.color,
        storage_bank: form.storageBank,
        topup_bank: form.topupBank,
        account_number: form.accountNumber,
        recipient_name: form.recipientName,
        reminder_enabled: form.reminderEnabled,
        reminder_frequency: form.reminderFrequency,
        reminder_weekday: form.reminderWeekday,
        reminder_day_of_month: form.reminderDayOfMonth,
        reminder_time: form.reminderTime,
        reminder_amount: reminderAmount,
        next_reminder_at: nextReminderAt ? nextReminderAt.toISOString() : null,
      })
      setGoal(updated)
      setForm(buildForm(updated))
      triggerHaptic('success')
      setSettingsNotice('Настройки сохранены')
    } catch (caught) {
      setSettingsError(
        caught instanceof Error ? caught.message : 'Не удалось сохранить настройки',
      )
    } finally {
      setSavingSettings(false)
    }
  }

  const confirmDelete = async () => {
    if (!goal || deleteBusy) {
      return
    }
    setDeleteBusy(true)
    try {
      await savingsService.deleteGoal(goal.id)
      setDeleteOpen(false)
      navigate('/savings', { replace: true })
    } catch (caught) {
      setDeleteOpen(false)
      setError(caught instanceof Error ? caught.message : 'Не удалось удалить копилку')
    } finally {
      setDeleteBusy(false)
    }
  }

  if (loading) {
    return (
      <PageShell withBottomNav={false}>
        <div className="space-y-3" role="status" aria-label="Загрузка копилки">
          <div className="h-10 w-28 rounded-full bg-zinc-900" />
          <div className="h-56 rounded-3xl bg-zinc-900" />
          <div className="h-24 rounded-3xl bg-zinc-900" />
        </div>
      </PageShell>
    )
  }

  if (!goal) {
    return (
      <PageShell withBottomNav={false}>
        <button
          type="button"
          onClick={() => navigate('/savings')}
          className="flex h-10 items-center gap-1.5 rounded-full bg-zinc-900 pl-2.5 pr-4 text-[14px] font-semibold text-zinc-200"
        >
          <ArrowLeft size={17} />
          Назад
        </button>
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
        >
          {error || 'Копилка не найдена'}
        </p>
      </PageShell>
    )
  }

  const target = goal.target_amount > 0 ? goal.target_amount : 1
  const progress = Math.min(100, Math.max(0, (goal.current_amount / target) * 100))
  const completed = goal.current_amount >= goal.target_amount
  const forecastKey = forecastGoalDate(goal)
  const GoalIcon = getCategoryIcon(goal.icon)
  const storageOptions = SAVINGS_STORAGE_BANKS.filter(
    (bank) => bank !== primaryBank || bank === form.storageBank,
  )
  const topupOptions = BANK_DISPLAY_ORDER.filter(
    (bank) => bank !== form.storageBank && (bank !== 'other' || form.topupBank === 'other'),
  )
  const nextTopupForStorage = (storage: DbBankId): DbBankId =>
    BANK_DISPLAY_ORDER.find((bank) => bank !== storage && bank !== 'other') ?? 'mbank'

  return (
    <>
      <PageShell withBottomNav={false}>
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/savings')}
            className="flex h-10 items-center gap-1.5 rounded-full bg-zinc-900 pl-2.5 pr-4 text-[14px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97]"
          >
            <ArrowLeft size={17} />
            Назад
          </button>
          <span
            className="flex h-10 w-10 items-center justify-center rounded-full"
            style={{ backgroundColor: `${goal.color}22`, color: goal.color }}
          >
            <GoalIcon size={19} />
          </span>
        </header>

        <div className="mt-4">
          <h1 className="truncate text-[26px] font-bold tracking-tight">{goal.title}</h1>
          <p className="mt-1 text-[12px] text-zinc-500">
            {BANK_SHORT_LABELS[goal.storage_bank]} ·{' '}
            <span className="tabular-nums">{goal.account_number}</span> · пополнение из{' '}
            {BANK_SHORT_LABELS[goal.topup_bank]}
          </p>
        </div>

        <SegmentedControl
          className="mt-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: 'Обзор' },
            { value: 'settings', label: 'Настройки' },
          ]}
        />

        {tab === 'overview' ? (
          <div className="mt-4">
            <section className="relative overflow-hidden rounded-3xl border border-white/5 bg-zinc-900 p-5">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-emerald-500/15 blur-3xl"
              />
              <p className="relative text-[13px] font-medium text-zinc-500">Накоплено</p>
              <span className="relative mt-1.5 block text-emerald-400">
                <RollingNumber
                  value={goal.current_amount}
                  decimals={2}
                  trimZeroDecimals
                  suffix=" сом"
                  className="text-[32px] font-bold leading-none"
                />
              </span>
              <div className="relative mt-3 flex items-center justify-between gap-3 text-[12px] text-zinc-500">
                <span>Цель: {formatKgsPlain(goal.target_amount)}</span>
                <span className="tabular-nums">{Math.round(progress)}%</span>
              </div>
              <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full transition-[width] duration-500 ease-out"
                  style={{
                    width: `${Math.min(100, Math.max(progress, progress > 0 ? 3 : 0))}%`,
                    backgroundColor: goal.color || '#10b981',
                  }}
                />
              </div>
              <p className="relative mt-3 text-[12px] leading-snug text-zinc-500">
                {goal.deadline ? (
                  <span className="mr-2 text-zinc-400">
                    Срок: {formatDateLabel(goal.deadline)} ·
                  </span>
                ) : null}
                {completed
                  ? 'Копилка заполнена — можно перевести накопления в цель'
                  : forecastKey
                    ? `По текущему темпу цель закроется ~${formatForecastDate(forecastKey)}`
                    : 'Пополните копилку — покажем прогноз даты достижения'}
              </p>
              <div className="relative mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTopupOpen(true)}
                  className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 px-4 text-[15px] font-semibold text-emerald-950 transition-transform duration-150 active:scale-[0.97]"
                >
                  Пополнить
                </button>
                <button
                  type="button"
                  onClick={() => setWithdrawOpen(true)}
                  disabled={goal.current_amount <= 0}
                  className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-4 text-[14px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
                >
                  Снять
                </button>
              </div>
            </section>

            <section className="mt-4 rounded-3xl bg-zinc-900 p-4">
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl',
                    goal.calibration_status === 'active'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : goal.calibration_status === 'skipped'
                        ? 'bg-zinc-800 text-zinc-400'
                        : 'bg-amber-400/10 text-amber-300',
                  )}
                >
                  <RefreshCw size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold">Автоучёт пополнений</h2>
                  <p className="mt-0.5 text-[12px] leading-snug text-zinc-500">
                    {calibrationStatusText(goal)}
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                className="mt-3 h-11 text-[14px]"
                onClick={() => setCalibrationOpen(true)}
              >
                {goal.calibration_status === 'active' ? 'Перекалибровать' : 'Настроить автоучёт'}
              </Button>
            </section>

            <section className="mt-5">
              <h2 className="mb-2 px-1 text-[16px] font-semibold">История копилки</h2>
              {history.length === 0 ? (
                <p className="rounded-2xl bg-zinc-900 px-4 py-4 text-[13px] text-zinc-500">
                  Пока нет пополнений и снятий.
                </p>
              ) : (
                <div className="space-y-2">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-2xl bg-zinc-900 px-3.5 py-3"
                    >
                      <span
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                          item.type === 'deposit'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-amber-500/15 text-amber-300',
                        )}
                      >
                        {item.type === 'deposit' ? (
                          <ArrowDownLeft size={16} />
                        ) : (
                          <ArrowUpRight size={16} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[14px] font-medium text-zinc-100">
                            {item.note.trim() ||
                              (item.type === 'deposit' ? 'Пополнение' : 'Снятие')}
                          </span>
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                              item.source === 'auto'
                                ? 'bg-sky-500/15 text-sky-300'
                                : 'bg-zinc-700/70 text-zinc-300',
                            )}
                          >
                            {item.source === 'auto' ? 'Авто' : 'Вручную'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-500">
                          {formatHistoryDateTime(item.created_at)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'shrink-0 text-[14px] font-semibold tabular-nums',
                          item.type === 'deposit' ? 'text-emerald-400' : 'text-amber-300',
                        )}
                      >
                        {item.type === 'deposit' ? '+' : '−'}
                        {formatKgsPlain(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <section className="rounded-3xl bg-zinc-900 p-4">
              <h2 className="text-[16px] font-semibold">Цель</h2>
              <label className="mt-3 block">
                <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                  Название
                </span>
                <input
                  value={form.title}
                  onChange={(event) => updateForm({ title: event.target.value })}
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
                  value={form.targetAmount}
                  onChange={(event) => updateForm({ targetAmount: event.target.value })}
                  className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none"
                />
              </label>
              <label className="mt-3 block">
                <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                  Срок (необязательно)
                </span>
                <span className="block min-w-0 overflow-hidden rounded-2xl bg-zinc-800">
                  <input
                    type="date"
                    value={form.deadline}
                    onChange={(event) => updateForm({ deadline: event.target.value })}
                    className="box-border h-12 w-full min-w-0 max-w-full appearance-none bg-transparent px-4 text-[16px] text-white outline-none"
                    style={{ colorScheme: 'dark' }}
                  />
                </span>
              </label>

              <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Иконка</p>
              <div className="grid grid-cols-4 gap-2">
                {GOAL_ICON_OPTIONS.map((option) => {
                  const Icon = getCategoryIcon(option.name)
                  const selected = form.icon === option.name
                  return (
                    <button
                      key={option.name}
                      type="button"
                      aria-label={option.label}
                      onClick={() => updateForm({ icon: option.name })}
                      className={cn(
                        'flex h-12 items-center justify-center rounded-2xl transition-transform duration-150 active:scale-[0.97]',
                        selected
                          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40'
                          : 'bg-zinc-800 text-zinc-400',
                      )}
                    >
                      <Icon size={20} />
                    </button>
                  )
                })}
              </div>

              <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Цвет</p>
              <div className="flex flex-wrap gap-2.5">
                {GOAL_COLOR_OPTIONS.map((color) => {
                  const selected = form.color === color
                  return (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Цвет ${color}`}
                      onClick={() => updateForm({ color })}
                      className={cn(
                        'h-9 w-9 rounded-full transition-transform duration-150 active:scale-[0.94]',
                        selected && 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900',
                      )}
                      style={{ backgroundColor: color }}
                    />
                  )
                })}
              </div>
            </section>

            <section className="rounded-3xl bg-zinc-900 p-4">
              <h2 className="text-[16px] font-semibold">Реквизиты</h2>
              <p className="mb-2 mt-3 text-[13px] font-medium text-zinc-500">
                Банк копилки
              </p>
              <div className="grid grid-cols-2 gap-2">
                {storageOptions.map((bank) => {
                  const selected = form.storageBank === bank
                  return (
                    <button
                      key={bank}
                      type="button"
                      onClick={() => {
                        const nextTopup =
                          form.topupBank === bank ? nextTopupForStorage(bank) : form.topupBank
                        updateForm({ storageBank: bank, topupBank: nextTopup })
                      }}
                      className={cn(
                        'flex h-11 items-center justify-center rounded-2xl text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                        selected
                          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40'
                          : 'bg-zinc-800 text-zinc-300',
                      )}
                    >
                      {BANK_SHORT_LABELS[bank]}
                    </button>
                  )
                })}
              </div>
              <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">
                Банк-источник пополнения
              </p>
              <SegmentedControl
                value={form.topupBank}
                onChange={(value) => updateForm({ topupBank: value })}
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
                      onClick={() => updateForm({ topupBank: bank })}
                      className={cn(
                        'h-9 rounded-xl text-[12px] font-semibold transition-colors',
                        form.topupBank === bank
                          ? 'bg-zinc-700 text-white'
                          : 'bg-zinc-800/70 text-zinc-400',
                      )}
                    >
                      {BANK_SHORT_LABELS[bank]}
                    </button>
                  ))}
                </div>
              ) : null}
              <label className="mt-4 block">
                <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                  Номер счёта (16 цифр)
                </span>
                <input
                  inputMode="numeric"
                  value={form.accountNumber}
                  onChange={(event) =>
                    updateForm({
                      accountNumber: event.target.value.replace(/\D/g, '').slice(0, 16),
                    })
                  }
                  className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none"
                />
              </label>
              <label className="mt-3 block">
                <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                  Имя получателя
                </span>
                <input
                  value={form.recipientName}
                  onChange={(event) => updateForm({ recipientName: event.target.value })}
                  maxLength={80}
                  className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none"
                />
              </label>
            </section>

            <section className="rounded-3xl bg-zinc-900 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bell size={17} className="text-zinc-400" />
                  <h2 className="text-[16px] font-semibold">Напоминания</h2>
                </div>
                <Toggle
                  checked={form.reminderEnabled}
                  onChange={(checked) => updateForm({ reminderEnabled: checked })}
                  ariaLabel="Включить напоминания"
                />
              </div>

              {form.reminderEnabled ? (
                <div className="mt-4 space-y-3">
                  <div>
                    <p className="mb-2 text-[13px] font-medium text-zinc-500">Частота</p>
                    <SegmentedControl
                      value={form.reminderFrequency}
                      onChange={(value) => updateForm({ reminderFrequency: value })}
                      options={[
                        { value: 'daily', label: 'Ежедневно' },
                        { value: 'weekly', label: 'Еженедельно' },
                        { value: 'monthly', label: 'Ежемесячно' },
                      ]}
                      compact
                    />
                  </div>

                  {form.reminderFrequency === 'weekly' ? (
                    <div>
                      <p className="mb-2 text-[13px] font-medium text-zinc-500">
                        День недели
                      </p>
                      <div className="grid grid-cols-7 gap-1.5">
                        {WEEKDAY_OPTIONS.map((day) => {
                          const selected = form.reminderWeekday === day.value
                          return (
                            <button
                              key={day.value}
                              type="button"
                              onClick={() => updateForm({ reminderWeekday: day.value })}
                              className={cn(
                                'flex h-10 items-center justify-center rounded-xl text-[12px] font-semibold transition-transform duration-150 active:scale-[0.95]',
                                selected
                                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40'
                                  : 'bg-zinc-800 text-zinc-400',
                              )}
                            >
                              {day.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}

                  {form.reminderFrequency === 'monthly' ? (
                    <div>
                      <label className="block">
                        <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                          День месяца (1–31)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          inputMode="numeric"
                          value={form.reminderDayOfMonth}
                          onChange={(event) => {
                            const parsed = Number(event.target.value)
                            if (Number.isFinite(parsed)) {
                              updateForm({
                                reminderDayOfMonth: Math.min(
                                  31,
                                  Math.max(1, Math.trunc(parsed)),
                                ),
                              })
                            }
                          }}
                          className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none"
                        />
                      </label>
                      <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                        Если в месяце меньше дней (например, 31 в феврале или апреле),
                        напоминание придёт в последний день месяца.
                      </p>
                    </div>
                  ) : null}

                  <label className="block">
                    <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                      Время (Asia/Bishkek)
                    </span>
                    <input
                      type="time"
                      value={form.reminderTime}
                      onChange={(event) => updateForm({ reminderTime: event.target.value })}
                      className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none"
                      style={{ colorScheme: 'dark' }}
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2 block text-[13px] font-medium text-zinc-500">
                      Сумма напоминания, сом (необязательно)
                    </span>
                    <input
                      inputMode="decimal"
                      value={form.reminderAmount}
                      onChange={(event) =>
                        updateForm({ reminderAmount: event.target.value })
                      }
                      placeholder="Например, 500"
                      className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none placeholder:text-zinc-600"
                    />
                  </label>

                  {paceSuggestion ? (
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-zinc-800/60 px-3.5 py-2.5">
                      <p className="text-[11px] leading-snug text-zinc-400">
                        Подсказка по темпу: ~{formatKgsPlain(paceSuggestion)}{' '}
                        {pacePeriodLabel}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          updateForm({ reminderAmount: String(paceSuggestion) })
                        }
                        className="shrink-0 rounded-full bg-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-100"
                      >
                        Подставить
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] leading-snug text-zinc-500">
                      Подсказка по темпу появится после первого пополнения.
                    </p>
                  )}

                  {previewNextReminder ? (
                    <p className="rounded-2xl bg-emerald-500/10 px-3.5 py-2.5 text-[12px] font-medium text-emerald-300">
                      Следующее напоминание:{' '}
                      {formatReminderDateTime(previewNextReminder)}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-500">
                  Включите, чтобы получать push или Telegram-напоминание пополнить копилку.
                </p>
              )}
            </section>

            {settingsError ? (
              <p
                role="alert"
                className="rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
              >
                {settingsError}
              </p>
            ) : null}
            {settingsNotice ? (
              <p className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-[13px] font-medium text-emerald-300">
                {settingsNotice}
              </p>
            ) : null}

            <Button
              disabled={savingSettings}
              onClick={() => void saveSettings()}
            >
              {savingSettings ? 'Сохраняем…' : 'Сохранить настройки'}
            </Button>

            <Button
              variant="danger"
              className="mt-1"
              onClick={() => setDeleteOpen(true)}
            >
              <span className="inline-flex items-center gap-1.5">
                <Trash2 size={16} />
                Удалить копилку
              </span>
            </Button>
          </div>
        )}
      </PageShell>

      <SavingsTopupSheet
        goal={topupOpen ? goal : null}
        primaryBank={primaryBank}
        onClose={() => setTopupOpen(false)}
        onUpdated={handleGoalUpdate}
      />

      <SavingsWithdrawSheet
        goal={withdrawOpen ? goal : null}
        onClose={() => setWithdrawOpen(false)}
        onUpdated={handleGoalUpdate}
      />

      <CalibrationSheet
        goal={calibrationOpen ? goal : null}
        onClose={() => setCalibrationOpen(false)}
        onUpdated={handleGoalUpdate}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={`Удалить копилку «${goal.title}»?`}
        description="История пополнений удалится из приложения. Деньги на счёте в банке останутся."
        confirmLabel="Удалить"
        destructive
        busy={deleteBusy}
        zIndexClassName="z-[70]"
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleteBusy) {
            setDeleteOpen(false)
          }
        }}
      />
    </>
  )
}
