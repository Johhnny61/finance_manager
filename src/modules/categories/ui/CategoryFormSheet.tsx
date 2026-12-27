/**
 * Карта файла:
 * - CategoryFormSheet — единая форма создания и редактирования категории
 */

import { Check, Loader2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import type { MoneyKind } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { budgetService } from '../api/budgetService'
import { categoryService } from '../api/categoryService'
import type { Category } from '../model/types'
import { CategoryIconGlyph } from './CategoryIcon'
import { CATEGORY_ICON_CHOICES } from './categoryIcons'

const CATEGORY_COLORS = [
  '#f97316',
  '#3b82f6',
  '#ec4899',
  '#8b5cf6',
  '#10b981',
  '#06b6d4',
  '#eab308',
  '#ef4444',
  '#64748b',
] as const

const KIND_OPTIONS: ReadonlyArray<{ value: MoneyKind; label: string }> = [
  { value: 'expense', label: 'Расход' },
  { value: 'income', label: 'Приход' },
]

interface CategoryFormSheetProps {
  open: boolean
  kind: MoneyKind
  category?: Category | null
  onClose: () => void
  onSaved: (category: Category) => void
  zIndexClassName?: string
}

export function CategoryFormSheet({
  open,
  kind,
  category = null,
  onClose,
  onSaved,
  zIndexClassName = 'z-[60]',
}: CategoryFormSheetProps) {
  const editing = category !== null
  const effectiveKind: MoneyKind =
    category?.kind === 'income' ? 'income' : category?.kind === 'expense' ? 'expense' : kind
  const [name, setName] = useState('')
  const [formKind, setFormKind] = useState<MoneyKind>(kind)
  const [icon, setIcon] = useState('tag')
  const [color, setColor] = useState<string>('#3b82f6')
  const [budgetInput, setBudgetInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [prevOpen, setPrevOpen] = useState(false)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setName(category?.name ?? '')
      setFormKind(
        category?.kind === 'income' ? 'income' : category?.kind === 'expense' ? 'expense' : kind,
      )
      setIcon(category?.icon ?? 'tag')
      setColor(category?.color ?? '#3b82f6')
      setBudgetInput('')
      setError('')
      setSaving(false)
    }
  }

  useEffect(() => {
    if (!open || !category) {
      return
    }
    let cancelled = false
    void budgetService
      .getByCategory(category.id)
      .then((budget) => {
        if (!cancelled && budget) {
          setBudgetInput(String(budget.monthly_limit))
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [category, open])

  const save = async () => {
    const trimmed = name.trim()
    if (!trimmed || saving) {
      return
    }

    const budgetTrimmed = budgetInput.trim()
    const budgetValue = budgetTrimmed
      ? Number(budgetTrimmed.replace(/\s/g, '').replace(',', '.'))
      : null
    if (budgetTrimmed && (budgetValue === null || !Number.isFinite(budgetValue) || budgetValue <= 0)) {
      setError('Месячный бюджет должен быть больше 0')
      return
    }

    setSaving(true)
    setError('')
    try {
      const saved = category
        ? await categoryService.update(category.id, {
            name: trimmed,
            icon,
            color,
          })
        : await categoryService.create({
            name: trimmed,
            icon,
            color,
            kind: formKind,
          })
      if (category) {
        if (category.id !== saved.id) {
          await budgetService.remove(category.id).catch(() => undefined)
        }
        if (budgetValue !== null) {
          await budgetService.upsert(saved.id, budgetValue)
        } else {
          await budgetService.remove(saved.id)
        }
      }
      onSaved(saved)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось сохранить категорию')
    } finally {
      setSaving(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void save()
  }

  return (
    <BottomSheet
      open={open}
      title={editing ? 'Изменить категорию' : 'Новая категория'}
      onClose={onClose}
      zIndexClassName={zIndexClassName}
    >
      <form onSubmit={submit}>
        {editing ? (
          <div className="mb-4 flex items-center gap-2">
            <span
              className={cn(
                'rounded-full px-2.5 py-1 text-[12px] font-semibold',
                effectiveKind === 'expense'
                  ? 'bg-red-500/10 text-red-300'
                  : 'bg-emerald-500/10 text-emerald-300',
              )}
            >
              {effectiveKind === 'expense' ? 'Расход' : 'Приход'}
            </span>
            <span className="text-[12px] text-zinc-500">
              Изменения сразу отразятся в операциях
            </span>
          </div>
        ) : (
          <div className="mb-4">
            <SegmentedControl
              compact
              value={formKind}
              options={KIND_OPTIONS}
              onChange={setFormKind}
            />
            <p className="mt-2 text-[12px] text-zinc-500">Появится в форме операции</p>
          </div>
        )}

        <label className="block">
          <span className="mb-2 block text-[13px] font-medium text-zinc-500">Название</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Например, Спорт"
            maxLength={40}
            className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
          />
        </label>

        {editing ? (
          <label className="mt-4 block">
            <span className="mb-2 block text-[13px] font-medium text-zinc-500">
              Месячный бюджет (сом)
            </span>
            <input
              inputMode="decimal"
              value={budgetInput}
              onChange={(event) => setBudgetInput(event.target.value)}
              placeholder="Например, 15000 — можно оставить пустым"
              className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-[16px] tabular-nums text-white outline-none placeholder:text-zinc-600"
            />
            <span className="mt-1.5 block px-1 text-[11px] leading-snug text-zinc-500">
              При текущем темпе расходов приложение предупредит, если бюджет кончится
              раньше конца месяца.
            </span>
          </label>
        ) : null}

        <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Иконка</p>
        <div className="grid grid-cols-8 gap-1.5 rounded-2xl bg-black/25 p-2.5">
          {CATEGORY_ICON_CHOICES.map((choice) => {
            const selected = icon === choice.name
            return (
              <button
                key={choice.name}
                type="button"
                aria-label={choice.label}
                aria-pressed={selected}
                title={choice.label}
                onClick={() => setIcon(choice.name)}
                className={cn(
                  'flex aspect-square items-center justify-center rounded-xl transition-transform duration-150 active:scale-[0.97]',
                  !selected && 'bg-zinc-800/60 text-zinc-400',
                )}
                style={
                  selected
                    ? {
                        backgroundColor: `${color}33`,
                        color,
                        boxShadow: `inset 0 0 0 1.5px ${color}`,
                      }
                    : undefined
                }
              >
                <CategoryIconGlyph name={choice.name} size={17} strokeWidth={2.2} />
              </button>
            )
          })}
        </div>

        <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">Цвет</p>
        <div className="flex flex-wrap gap-2.5 px-1 py-1">
          {CATEGORY_COLORS.map((preset, index) => {
            const selected = color === preset
            return (
              <button
                key={preset}
                type="button"
                aria-label={`Цвет ${index + 1}`}
                aria-pressed={selected}
                onClick={() => setColor(preset)}
                className="flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-150 active:scale-[0.97]"
                style={{
                  backgroundColor: preset,
                  ...(selected
                    ? { boxShadow: '0 0 0 2px #18181b, 0 0 0 4px #ffffff' }
                    : {}),
                }}
              >
                {selected ? (
                  <Check size={16} strokeWidth={3} className="text-white drop-shadow" />
                ) : null}
              </button>
            )
          })}
        </div>

        {category?.user_id === null ? (
          <p className="mt-4 rounded-2xl bg-zinc-800/70 px-4 py-3 text-[12px] leading-relaxed text-zinc-400">
            Системная категория. При сохранении создастся ваша личная копия, операции
            перенесутся в неё, а исходная категория скроется.
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400">
            {error}
          </p>
        ) : null}

        <Button type="submit" className="mt-5" disabled={saving || name.trim().length === 0}>
          {saving ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 size={17} className="animate-spin" />
              {editing ? 'Сохраняем…' : 'Создаём…'}
            </span>
          ) : editing ? (
            'Сохранить'
          ) : (
            'Создать'
          )}
        </Button>
      </form>
    </BottomSheet>
  )
}
