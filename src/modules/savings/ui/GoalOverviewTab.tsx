import { ArrowDownLeft, ArrowUpRight, RefreshCw } from 'lucide-react'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { cn } from '@/shared/lib/cn'
import { formatDateLabel, formatKgsPlain } from '@/shared/lib/formatters'
import type { DbSavingsGoal, DbSavingsTransaction } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { forecastGoalDate, formatForecastDate } from '../lib/forecast'
import { calibrationStatusText, formatHistoryDateTime } from './goalForm'

interface GoalOverviewTabProps {
  goal: DbSavingsGoal
  history: DbSavingsTransaction[]
  onOpenTopup: () => void
  onOpenWithdraw: () => void
  onOpenCalibration: () => void
}

export function GoalOverviewTab({
  goal,
  history,
  onOpenTopup,
  onOpenWithdraw,
  onOpenCalibration,
}: GoalOverviewTabProps) {
  const target = goal.target_amount > 0 ? goal.target_amount : 1
  const progress = Math.min(100, Math.max(0, (goal.current_amount / target) * 100))
  const completed = goal.current_amount >= goal.target_amount
  const forecastKey = forecastGoalDate(goal)

  return (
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
            onClick={onOpenTopup}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 px-4 text-[15px] font-semibold text-emerald-950 transition-transform duration-150 active:scale-[0.97]"
          >
            Пополнить
          </button>
          <button
            type="button"
            onClick={onOpenWithdraw}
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
          onClick={onOpenCalibration}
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
  )
}
