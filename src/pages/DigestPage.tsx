/**
 * Карта файла:
 * - DigestPage — воскресный дайджест в формате Stories/Summary:
 *   расходы за неделю, дельта, топ-категория, крупная покупка и разбор операций
 */

import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ListChecks,
  ShoppingBag,
  Sparkles,
  Tags,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { digestService } from '@/modules/digest'
import { cn } from '@/shared/lib/cn'
import {
  formatDateLabel,
  formatKgsPlain,
  formatPeriodRangeLabel,
  toDateKey,
} from '@/shared/lib/formatters'
import type { DbWeeklyDigest } from '@/shared/model/database'
import { PageShell } from '@/shared/ui/PageShell'
import { SkeletonBlock } from '@/shared/ui/Skeleton'

function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800/80 px-3 py-1.5 text-[12px] font-medium text-zinc-400">
        Нет данных за прошлую неделю
      </span>
    )
  }
  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800/80 px-3 py-1.5 text-[12px] font-medium text-zinc-300">
        Столько же, как неделей раньше
      </span>
    )
  }
  const up = delta > 0
  const Icon = up ? ArrowUpRight : ArrowDownRight
  const rounded = Math.abs(delta) % 1 === 0 ? Math.abs(delta).toFixed(0) : Math.abs(delta).toFixed(1)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold tabular-nums',
        up ? 'bg-red-500/12 text-red-300' : 'bg-emerald-500/12 text-emerald-300',
      )}
    >
      <Icon size={14} />
      {up ? '+' : '−'}
      {rounded}% к прошлой неделе
    </span>
  )
}

export function DigestPage() {
  const { id } = useParams<{ id: string }>()
  const [state, setState] = useState<{
    id: string
    digest: DbWeeklyDigest | null
    error: string
  } | null>(null)

  useEffect(() => {
    if (!id) {
      return
    }
    let cancelled = false
    void digestService
      .getById(id)
      .then((row) => {
        if (!cancelled) {
          setState({ id, digest: row, error: '' })
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setState({
            id,
            digest: null,
            error: caught instanceof Error ? caught.message : 'Не удалось загрузить дайджест',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const loading = Boolean(id && state?.id !== id)
  const digest = id && state?.id === id ? state.digest : null
  const error = id && state?.id === id ? state.error : ''

  const payload = digest?.payload ?? null
  const periodLabel = useMemo(() => {
    if (!digest) {
      return ''
    }
    return formatPeriodRangeLabel(digest.period_start, digest.period_end)
  }, [digest])

  if (loading) {
    return (
      <PageShell withBottomNav={false}>
        <div className="flex items-center justify-between pr-1" role="status" aria-label="Загрузка дайджеста">
          <span className="text-[13px] font-medium text-zinc-500">Воскресный дайджест</span>
          <Link
            to="/"
            aria-label="На главную"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900 text-zinc-300"
          >
            <ArrowLeft size={18} />
          </Link>
        </div>
        <div className="mt-4 flex gap-1.5">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="h-1 flex-1 rounded-full bg-zinc-800" />
          ))}
        </div>
        <div className="mt-4 h-52 rounded-[32px] bg-zinc-900 p-5">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="mt-4 h-10 w-2/3" />
          <SkeletonBlock className="mt-4 h-6 w-40 rounded-full" />
        </div>
        <div className="mt-3 space-y-3">
          <div className="h-28 rounded-3xl bg-zinc-900" />
          <div className="h-32 rounded-3xl bg-zinc-900" />
        </div>
      </PageShell>
    )
  }

  if (error || !digest || !payload) {
    return (
      <PageShell withBottomNav={false}>
        <header className="flex items-center gap-3 pr-1">
          <Link
            to="/"
            aria-label="На главную"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-300"
          >
            <ArrowLeft size={18} />
          </Link>
          <h1 className="text-[20px] font-bold tracking-tight">Дайджест</h1>
        </header>
        <section className="mt-6 rounded-3xl bg-zinc-900 px-5 py-10 text-center">
          <p className="text-[15px] font-semibold text-zinc-200">
            {error ? 'Не удалось загрузить дайджест' : 'Дайджест не найден'}
          </p>
          <p className="mx-auto mt-2 max-w-[18rem] text-[13px] leading-relaxed text-zinc-500">
            {error ?? 'Возможно, ссылка устарела. Новый дайджест приходит по воскресеньям.'}
          </p>
          <Link
            to="/"
            className="mx-auto mt-5 inline-flex h-11 items-center justify-center rounded-2xl bg-white px-5 text-[15px] font-semibold text-black"
          >
            На главную
          </Link>
        </section>
      </PageShell>
    )
  }

  const largest = payload.largest_purchase
  const topCategory = payload.top_category

  return (
    <PageShell withBottomNav={false}>
      <div className="mx-auto max-w-lg">
        <header className="flex items-center justify-between gap-3 pr-1">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-300/80">
              Stories · Summary
            </p>
            <h1 className="mt-0.5 text-[20px] font-bold tracking-tight">
              Воскресный дайджест
            </h1>
          </div>
          <Link
            to="/"
            aria-label="На главную"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
          >
            <ArrowLeft size={18} />
          </Link>
        </header>

        <div className="mt-4 flex gap-1.5" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <span
              key={index}
              className="h-1 flex-1 rounded-full bg-emerald-400/80"
              style={{ opacity: 1 - index * 0.16 }}
            />
          ))}
        </div>
        <p className="mt-2 text-[12px] font-medium text-zinc-500">{periodLabel}</p>

        <section className="relative mt-3 overflow-hidden rounded-[32px] border border-white/10 bg-zinc-900 p-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-emerald-500/20 blur-3xl"
          />
          <div className="relative">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-400">
              <Sparkles size={14} className="text-emerald-300" />
              Расходы за неделю
            </p>
            <span className="mt-2 block text-white">
              <RollingNumber
                value={payload.expense_current}
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className="text-[40px] font-bold leading-none"
              />
            </span>
            <div className="mt-3">
              <DeltaBadge delta={payload.expense_delta_percent} />
            </div>
            <p className="mt-3 text-[12px] text-zinc-500">
              На прошлой неделе: {formatKgsPlain(payload.expense_previous)}
            </p>
          </div>
        </section>

        <div className="mt-3 grid grid-cols-1 gap-3">
          <section className="rounded-3xl bg-zinc-900 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
                <Tags size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-zinc-500">Топ-1 категория</p>
                {topCategory ? (
                  <>
                    <p className="mt-1 truncate text-[17px] font-semibold text-zinc-100">
                      {topCategory.name}
                    </p>
                    <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-emerald-300">
                      {formatKgsPlain(topCategory.amount)}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-[14px] text-zinc-500">Расходов за неделю нет</p>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-3xl bg-zinc-900 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-300">
                <ShoppingBag size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-zinc-500">
                  Самая крупная покупка
                </p>
                {largest ? (
                  <>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <p className="min-w-0 truncate text-[15px] font-semibold text-zinc-100">
                        {largest.merchant_name?.trim() ||
                          largest.category_name?.trim() ||
                          'Покупка'}
                      </p>
                      <p className="shrink-0 text-[15px] font-bold tabular-nums text-zinc-100">
                        {formatKgsPlain(largest.amount)}
                      </p>
                    </div>
                    <p className="mt-1 text-[12px] leading-snug text-zinc-500">
                      {[
                        largest.category_name?.trim(),
                        largest.comment?.trim(),
                        largest.occurred_at
                          ? formatDateLabel(toDateKey(largest.occurred_at))
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-[14px] text-zinc-500">Покупок за неделю нет</p>
                )}
              </div>
            </div>
          </section>

          <section
            className={cn(
              'rounded-3xl p-4',
              payload.uncategorized_count > 0
                ? 'bg-amber-400/10 ring-1 ring-amber-400/20'
                : 'bg-zinc-900',
            )}
          >
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl',
                  payload.uncategorized_count > 0
                    ? 'bg-amber-400/15 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300',
                )}
              >
                <ListChecks size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-zinc-500">Не разобрано</p>
                <p className="mt-1 text-[17px] font-semibold tabular-nums text-zinc-100">
                  {payload.uncategorized_count}{' '}
                  {payload.uncategorized_count === 1 ? 'операция' : 'операций'}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-zinc-400">
                  {payload.uncategorized_count > 0
                    ? 'Разберите операции за 30 секунд — дайджест и лимиты станут точнее.'
                    : 'Все операции за неделю разобраны — так держать.'}
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mt-5 space-y-2">
          <Link
            to="/?review_next=1"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[16px] font-semibold text-black transition-transform duration-150 active:scale-[0.97]"
          >
            <ListChecks size={18} />
            Разобрать за 30 сек
          </Link>
          <Link
            to="/"
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-zinc-900 text-[16px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97]"
          >
            На главную
          </Link>
        </div>
      </div>
    </PageShell>
  )
}
