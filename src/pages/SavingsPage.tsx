/**
 * Карта файла:
 * - SavingsPage — экран «Копилка» с заглушкой будущих сейфов и авто-накоплений
 * - PreviewCard — карточка-превью будущей функции с пометкой «Скоро»
 */

import { PiggyBank, Repeat, Sparkles, Target } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/shared/lib/cn'

interface PreviewCardProps {
  icon: LucideIcon
  title: string
  description: string
  accentClassName: string
}

function PreviewCard({ icon: Icon, title, description, accentClassName }: PreviewCardProps) {
  return (
    <div className="rounded-3xl border border-white/5 bg-zinc-900 p-4">
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl',
            accentClassName,
          )}
        >
          <Icon size={20} />
        </span>
        <span className="rounded-full bg-white/5 px-2 py-1 text-[10px] font-semibold text-zinc-500">
          Скоро
        </span>
      </div>
      <p className="mt-4 text-[15px] font-semibold">{title}</p>
      <p className="mt-1 text-[12px] leading-snug text-zinc-500">{description}</p>
    </div>
  )
}

export function SavingsPage() {
  return (
    <div className="mx-auto min-h-dvh max-w-lg overflow-x-hidden bg-black px-5 pb-36 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-6">
        <p className="text-[13px] font-medium text-zinc-500">Накопления</p>
        <h1 className="text-[28px] font-bold tracking-tight">Копилка</h1>
      </header>

      <section className="relative overflow-hidden rounded-3xl border border-white/5 bg-zinc-900 px-6 py-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full bg-emerald-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-16 h-48 w-48 rounded-full bg-sky-500/10 blur-3xl"
        />

        <div className="relative flex flex-col items-center text-center">
          <span className="flex h-24 w-24 items-center justify-center rounded-[32px] bg-gradient-to-br from-emerald-400/25 via-emerald-500/10 to-sky-500/20 text-emerald-300 ring-1 ring-white/10">
            <PiggyBank size={48} strokeWidth={1.5} />
          </span>

          <span className="mt-5 rounded-full bg-white/5 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 ring-1 ring-white/10">
            Скоро
          </span>

          <h2 className="mt-3 max-w-[19rem] text-[19px] font-semibold leading-snug">
            Скоро здесь появятся умные сейфы и авто-накопления
          </h2>
          <p className="mt-2 max-w-[18rem] text-[13px] leading-relaxed text-zinc-500">
            Откладывайте на мечты автоматически — по расписанию или с каждой покупки.
          </p>
        </div>
      </section>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <PreviewCard
          icon={Target}
          title="Цели"
          description="Копить на мечту"
          accentClassName="bg-emerald-500/15 text-emerald-400"
        />
        <PreviewCard
          icon={Repeat}
          title="Автокопилка"
          description="Каждый день"
          accentClassName="bg-sky-500/15 text-sky-400"
        />
      </div>

      <p className="mt-6 flex items-center justify-center gap-1.5 text-[12px] text-zinc-600">
        <Sparkles size={13} className="text-emerald-400/70" />
        Уже работаем над этим
      </p>
    </div>
  )
}
