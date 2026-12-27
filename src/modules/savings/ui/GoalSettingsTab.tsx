import { Bell, Trash2 } from 'lucide-react'
import { CategoryIconGlyph } from '@/modules/categories'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import { BANK_DISPLAY_ORDER, BANK_SHORT_LABELS } from '@/shared/model/banks'
import type { DbBankId } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { Toggle } from '@/shared/ui/Toggle'
import { SAVINGS_STORAGE_BANKS } from './savingsBanks'
import {
  formatReminderDateTime,
  GOAL_COLOR_OPTIONS,
  GOAL_ICON_OPTIONS,
  WEEKDAY_OPTIONS,
  type GoalFormState,
} from './goalForm'

interface GoalSettingsTabProps {
  form: GoalFormState
  primaryBank: DbBankId
  paceSuggestion: number | null
  pacePeriodLabel: string
  previewNextReminder: Date | null
  savingSettings: boolean
  settingsError: string
  settingsNotice: string
  onUpdateForm: (patch: Partial<GoalFormState>) => void
  onSaveSettings: () => void
  onRequestDelete: () => void
}

function nextTopupForStorage(storage: DbBankId): DbBankId {
  return BANK_DISPLAY_ORDER.find((bank) => bank !== storage && bank !== 'other') ?? 'mbank'
}

export function GoalSettingsTab({
  form,
  primaryBank,
  paceSuggestion,
  pacePeriodLabel,
  previewNextReminder,
  savingSettings,
  settingsError,
  settingsNotice,
  onUpdateForm,
  onSaveSettings,
  onRequestDelete,
}: GoalSettingsTabProps) {
  const storageOptions = SAVINGS_STORAGE_BANKS.filter(
    (bank) => bank !== primaryBank || bank === form.storageBank,
  )
  const topupOptions = BANK_DISPLAY_ORDER.filter(
    (bank) => bank !== form.storageBank && (bank !== 'other' || form.topupBank === 'other'),
  )

  return (
    <div className="mt-4 space-y-4">
      <section className="rounded-3xl bg-zinc-900 p-4">
        <h2 className="text-[16px] font-semibold">Цель</h2>
        <label className="mt-3 block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Название</span>
          <input
            value={form.title}
            onChange={(event) => onUpdateForm({ title: event.target.value })}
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
            onChange={(event) => onUpdateForm({ targetAmount: event.target.value })}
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
              onChange={(event) => onUpdateForm({ deadline: event.target.value })}
              className="box-border h-12 w-full min-w-0 max-w-full appearance-none bg-transparent px-4 text-[16px] text-white outline-none"
              style={{ colorScheme: 'dark' }}
            />
          </span>
        </label>

        <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Иконка</p>
        <div className="grid grid-cols-4 gap-2">
          {GOAL_ICON_OPTIONS.map((option) => {
            const selected = form.icon === option.name
            return (
              <button
                key={option.name}
                type="button"
                aria-label={option.label}
                onClick={() => onUpdateForm({ icon: option.name })}
                className={cn(
                  'flex h-12 items-center justify-center rounded-2xl transition-transform duration-150 active:scale-[0.97]',
                  selected
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40'
                    : 'bg-zinc-800 text-zinc-400',
                )}
              >
                <CategoryIconGlyph name={option.name} size={20} />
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
                onClick={() => onUpdateForm({ color })}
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
        <p className="mb-2 mt-3 text-[13px] font-medium text-zinc-500">Банк копилки</p>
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
                  onUpdateForm({ storageBank: bank, topupBank: nextTopup })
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
          onChange={(value) => onUpdateForm({ topupBank: value })}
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
                onClick={() => onUpdateForm({ topupBank: bank })}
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
              onUpdateForm({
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
            onChange={(event) => onUpdateForm({ recipientName: event.target.value })}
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
            onChange={(checked) => onUpdateForm({ reminderEnabled: checked })}
            ariaLabel="Включить напоминания"
          />
        </div>

        {form.reminderEnabled ? (
          <div className="mt-4 space-y-3">
            <div>
              <p className="mb-2 text-[13px] font-medium text-zinc-500">Частота</p>
              <SegmentedControl
                value={form.reminderFrequency}
                onChange={(value) => onUpdateForm({ reminderFrequency: value })}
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
                <p className="mb-2 text-[13px] font-medium text-zinc-500">День недели</p>
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAY_OPTIONS.map((day) => {
                    const selected = form.reminderWeekday === day.value
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => onUpdateForm({ reminderWeekday: day.value })}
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
                        onUpdateForm({
                          reminderDayOfMonth: Math.min(31, Math.max(1, Math.trunc(parsed))),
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
                onChange={(event) => onUpdateForm({ reminderTime: event.target.value })}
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
                onChange={(event) => onUpdateForm({ reminderAmount: event.target.value })}
                placeholder="Например, 500"
                className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none placeholder:text-zinc-600"
              />
            </label>

            {paceSuggestion ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-zinc-800/60 px-3.5 py-2.5">
                <p className="text-[11px] leading-snug text-zinc-400">
                  Подсказка по темпу: ~{formatKgsPlain(paceSuggestion)} {pacePeriodLabel}
                </p>
                <button
                  type="button"
                  onClick={() => onUpdateForm({ reminderAmount: String(paceSuggestion) })}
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
                Следующее напоминание: {formatReminderDateTime(previewNextReminder)}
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

      <Button disabled={savingSettings} onClick={onSaveSettings}>
        {savingSettings ? 'Сохраняем…' : 'Сохранить настройки'}
      </Button>

      <Button variant="danger" className="mt-1" onClick={onRequestDelete}>
        <span className="inline-flex items-center gap-1.5">
          <Trash2 size={16} />
          Удалить копилку
        </span>
      </Button>
    </div>
  )
}
