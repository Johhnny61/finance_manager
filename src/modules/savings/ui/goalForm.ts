import type {
  DbBankId,
  DbSavingsGoal,
  SavingsReminderFrequency,
} from '@/shared/model/database'

export const DAY_MS = 24 * 60 * 60 * 1000

export const GOAL_ICON_OPTIONS = [
  { name: 'piggy-bank', label: 'Копилка' },
  { name: 'plane', label: 'Путешествие' },
  { name: 'car', label: 'Машина' },
  { name: 'home', label: 'Дом' },
  { name: 'gift', label: 'Подарок' },
  { name: 'heart-pulse', label: 'Здоровье' },
  { name: 'briefcase', label: 'Работа' },
  { name: 'sparkles', label: 'Мечта' },
] as const

export const GOAL_COLOR_OPTIONS = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#14b8a6',
  '#a1a1aa',
] as const

export const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 7, label: 'Вс' },
] as const

export type GoalTab = 'overview' | 'settings'

export interface GoalFormState {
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

export const EMPTY_GOAL_FORM: GoalFormState = {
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
}

export function buildGoalForm(goal: DbSavingsGoal): GoalFormState {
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

export function parseAmountText(value: string): number {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0
}

export function formatHistoryDateTime(iso: string): string {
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

export function formatReminderDateTime(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Bishkek',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function calibrationStatusText(goal: DbSavingsGoal): string {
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
