/**
 * Карта файла:
 * - SavingsGoalPage — экран цели `/savings/:id`: оркестрация вкладок «Обзор»
 *   и «Настройки», шторок пополнения/снятия/калибровки и удаления.
 * - `?topup=1` автоматически открывает шторку пополнения (переход из push).
 */

import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { triggerHaptic } from '@/lib/haptics'
import { CategoryIconGlyph } from '@/modules/categories'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { BANK_SHORT_LABELS } from '@/shared/model/banks'
import type {
  DbBankId,
  DbProfile,
  DbSavingsGoal,
  DbSavingsTransaction,
} from '@/shared/model/database'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { PageShell } from '@/shared/ui/PageShell'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import {
  CalibrationSheet,
  computeNextReminderAt,
  savingsService,
  SavingsTopupSheet,
  SavingsWithdrawSheet,
} from '@/modules/savings'
import {
  buildGoalForm,
  DAY_MS,
  EMPTY_GOAL_FORM,
  parseAmountText,
  type GoalFormState,
  type GoalTab,
} from '@/modules/savings/ui/goalForm'
import { GoalOverviewTab } from '@/modules/savings/ui/GoalOverviewTab'
import { GoalSettingsTab } from '@/modules/savings/ui/GoalSettingsTab'

export function SavingsGoalPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [goal, setGoal] = useState<DbSavingsGoal | null>(null)
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [history, setHistory] = useState<DbSavingsTransaction[]>([])
  const [loading, setLoading] = useState(Boolean(id))
  const [error, setError] = useState('')
  const [tab, setTab] = useState<GoalTab>('overview')
  const [topupOpen, setTopupOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [calibrationOpen, setCalibrationOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [nowMs] = useState(() => Date.now())

  const [form, setForm] = useState<GoalFormState>(EMPTY_GOAL_FORM)
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [settingsNotice, setSettingsNotice] = useState('')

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

    const loadAll = () => {
      if (!id) {
        return
      }
      void savingsService
        .getGoal(id)
        .then((next) => {
          if (!active) {
            return
          }
          if (!next) {
            setGoal(null)
            setError('Копилка не найдена')
          } else {
            setGoal(next)
            setForm((current) =>
              current.initializedForId === next.id ? current : buildGoalForm(next),
            )
            setError('')
          }
        })
        .catch((caught) => {
          if (active) {
            setError(
              caught instanceof Error ? caught.message : 'Не удалось загрузить копилку',
            )
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false)
          }
        })

      void savingsService
        .listTransactions(id)
        .then((rows) => {
          if (active) {
            setHistory(rows)
          }
        })
        .catch(() => undefined)
    }

    loadAll()
    const unsubscribe = subscribeFinanceChanges(loadAll)
    return () => {
      active = false
      unsubscribe()
    }
  }, [id])

  const shouldAutoOpenTopup = Boolean(goal && searchParams.get('topup') === '1')
  const effectiveTopupOpen = topupOpen || shouldAutoOpenTopup

  const consumeTopupParam = useCallback(() => {
    if (searchParams.get('topup') === '1') {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete('topup')
          return next
        },
        { replace: true },
      )
    }
  }, [searchParams, setSearchParams])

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
        new Date(nowMs),
      ),
    [
      form.reminderEnabled,
      form.reminderFrequency,
      form.reminderWeekday,
      form.reminderDayOfMonth,
      form.reminderTime,
      nowMs,
    ],
  )

  const paceSuggestion = useMemo(() => {
    if (!goal) {
      return null
    }
    const createdMs = new Date(goal.created_at).getTime()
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
  }, [goal, form.reminderFrequency, nowMs])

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
      setForm(buildGoalForm(updated))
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
            <CategoryIconGlyph name={goal.icon} size={19} />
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
          <GoalOverviewTab
            goal={goal}
            history={history}
            onOpenTopup={() => setTopupOpen(true)}
            onOpenWithdraw={() => setWithdrawOpen(true)}
            onOpenCalibration={() => setCalibrationOpen(true)}
          />
        ) : (
          <GoalSettingsTab
            form={form}
            primaryBank={primaryBank}
            paceSuggestion={paceSuggestion}
            pacePeriodLabel={pacePeriodLabel}
            previewNextReminder={previewNextReminder}
            savingSettings={savingSettings}
            settingsError={settingsError}
            settingsNotice={settingsNotice}
            onUpdateForm={updateForm}
            onSaveSettings={() => void saveSettings()}
            onRequestDelete={() => setDeleteOpen(true)}
          />
        )}
      </PageShell>

      <SavingsTopupSheet
        goal={effectiveTopupOpen ? goal : null}
        primaryBank={primaryBank}
        onClose={() => {
          setTopupOpen(false)
          consumeTopupParam()
        }}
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
