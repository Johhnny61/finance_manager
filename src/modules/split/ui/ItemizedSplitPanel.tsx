/**
 * Карта файла:
 * - ItemizedSplitPanel — режим Б «Каждый платит за своё»:
 *   люди, tap-to-assign, drag & drop за ручку, голосовое распределение,
 *   округление, статус «Оплатил», шаринг QR, запись в долги и общий текст в чат
 */

import { Loader2, Plus, RotateCcw, Share2, Users } from 'lucide-react'
import { useEffect, useMemo, useReducer, useState } from 'react'
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { debtService } from '@/modules/debts'
import { copyToClipboard } from '@/modules/qr/lib/clipboard'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { Receipt, RoundingMode, SplitPerson } from '../model/types'
import { voiceAssignItems } from '../api/splitApi'
import { computeItemizedTotals, roundShareAmount } from '../lib/calc'
import { createLocalId } from '../lib/ids'
import {
  createInitialItemizedState,
  itemizedReducer,
} from '../lib/itemizedState'
import {
  loadRecentFriends,
  saveRecentFriend,
  saveRecentFriends,
} from '../lib/recentFriends'
import { shareQuickElqrCard, shareSplitSummary } from '../lib/shareSummary'
import { nameKey, normalizeDisplayName } from '../lib/values'
import { ItemCard } from './ItemCard'
import { PersonCard } from './PersonCard'
import { VoiceAssignPanel } from './VoiceAssignPanel'

interface ItemizedSplitPanelProps {
  receipt: Receipt
  rounding: RoundingMode
  onShowQr: (amount: number, comment?: string) => void
}

interface ArmedDrag {
  itemId: string
  pointerId: number
  startX: number
  startY: number
}

interface DragState {
  itemId: string
  x: number
  y: number
  targetPersonId: string | null
}

function toggleSetValue(set: Set<string>, id: string): Set<string> {
  const next = new Set(set)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  return next
}

export function ItemizedSplitPanel({ receipt, rounding, onShowQr }: ItemizedSplitPanelProps) {
  const [state, dispatch] = useReducer(
    itemizedReducer,
    receipt,
    createInitialItemizedState,
  )
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [recentFriends, setRecentFriends] = useState<string[]>(() =>
    loadRecentFriends(),
  )
  const [armed, setArmed] = useState<ArmedDrag | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [shownPersonIds, setShownPersonIds] = useState<Set<string>>(() => new Set())
  const [paidPersonIds, setPaidPersonIds] = useState<Set<string>>(() => new Set())
  const [debtSavedPersonIds, setDebtSavedPersonIds] = useState<Set<string>>(() => new Set())
  const [copiedPersonId, setCopiedPersonId] = useState<string | null>(null)
  const [sharingPersonId, setSharingPersonId] = useState<string | null>(null)
  const [savingDebtPersonId, setSavingDebtPersonId] = useState<string | null>(null)
  const [sharingSummary, setSharingSummary] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const { people, items, assignments } = state

  const totals = useMemo(
    () => computeItemizedTotals(people, items, assignments, receipt),
    [people, items, assignments, receipt],
  )

  const dueByPerson = useMemo(
    () =>
      new Map(
        totals.dues.map((entry) => [
          entry.person.id,
          { ...entry, due: roundShareAmount(entry.due, rounding) },
        ]),
      ),
    [totals, rounding],
  )

  const paidTotal = useMemo(() => {
    let sum = 0
    for (const person of people) {
      if (paidPersonIds.has(person.id)) {
        sum += dueByPerson.get(person.id)?.due ?? 0
      }
    }
    return sum
  }, [people, paidPersonIds, dueByPerson])

  const remainingTotal = useMemo(() => {
    let sum = 0
    for (const person of people) {
      if (!paidPersonIds.has(person.id)) {
        sum += dueByPerson.get(person.id)?.due ?? 0
      }
    }
    return sum
  }, [people, paidPersonIds, dueByPerson])

  const personNameById = useMemo(
    () => new Map(people.map((person) => [person.id, person.name])),
    [people],
  )

  const assignedNamesByItem = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const item of items) {
      const names = (assignments[item.id] ?? [])
        .map((share) => personNameById.get(share.personId))
        .filter((name): name is string => Boolean(name))
      map.set(item.id, names)
    }
    return map
  }, [items, assignments, personNameById])

  const itemsByPerson = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string }>>()
    for (const item of items) {
      for (const share of assignments[item.id] ?? []) {
        const list = map.get(share.personId) ?? []
        list.push({ id: item.id, name: item.name })
        map.set(share.personId, list)
      }
    }
    return map
  }, [items, assignments])

  const selectedItem = selectedItemId
    ? (items.find((item) => item.id === selectedItemId) ?? null)
    : null

  const unassignedCount = items.filter(
    (item) => (assignments[item.id] ?? []).length === 0,
  ).length

  const recentChips = useMemo(() => {
    const existing = new Set(people.map((person) => nameKey(person.name)))
    return recentFriends
      .filter((name) => !existing.has(nameKey(name)))
      .slice(0, 8)
  }, [recentFriends, people])

  const restaurantLabel = receipt.restaurant_name?.trim() || 'Ресторан'
  const draggedItem = drag
    ? (items.find((item) => item.id === drag.itemId) ?? null)
    : null
  const dragTargetName = drag?.targetPersonId
    ? (personNameById.get(drag.targetPersonId) ?? null)
    : null

  useEffect(() => {
    if (!armed) {
      return
    }

    let current: DragState | null = null

    const findPersonId = (x: number, y: number): string | null => {
      const element = document.elementFromPoint(x, y)
      const personElement = element?.closest('[data-person-id]')
      if (!(personElement instanceof HTMLElement)) {
        return null
      }
      return personElement.dataset.personId ?? null
    }

    const handleMove = (event: PointerEvent) => {
      if (event.pointerId !== armed.pointerId) {
        return
      }

      const dx = event.clientX - armed.startX
      const dy = event.clientY - armed.startY
      if (!current && Math.hypot(dx, dy) < 8) {
        return
      }

      event.preventDefault()
      if (!current) {
        triggerHaptic('medium')
      }

      current = {
        itemId: armed.itemId,
        x: event.clientX,
        y: event.clientY,
        targetPersonId: findPersonId(event.clientX, event.clientY),
      }
      setDrag(current)
    }

    const finish = (event: PointerEvent) => {
      if (event.pointerId !== armed.pointerId) {
        return
      }

      if (current) {
        if (current.targetPersonId) {
          dispatch({
            type: 'assign_single',
            itemId: armed.itemId,
            personId: current.targetPersonId,
          })
          triggerHaptic('success')
        } else {
          triggerHaptic('light')
        }
      }

      setDrag(null)
      setArmed(null)
    }

    const cancel = (event: PointerEvent) => {
      if (event.pointerId !== armed.pointerId) {
        return
      }
      setDrag(null)
      setArmed(null)
    }

    window.addEventListener('pointermove', handleMove, { passive: false })
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)

    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [armed])

  const addPerson = (rawName: string) => {
    const name = normalizeDisplayName(rawName)
    if (!name) {
      return
    }

    if (people.some((person) => nameKey(person.name) === nameKey(name))) {
      setNewName('')
      return
    }

    dispatch({
      type: 'add_person',
      person: { id: createLocalId('person'), name },
    })
    setRecentFriends(saveRecentFriend(name))
    setNewName('')
    triggerHaptic('light')
  }

  const submitNewPerson = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    addPerson(newName)
  }

  const removePerson = (personId: string) => {
    dispatch({ type: 'remove_person', personId })
    triggerHaptic('light')
  }

  const handlePersonTap = (personId: string) => {
    if (!selectedItemId) {
      return
    }
    dispatch({ type: 'toggle_person', itemId: selectedItemId, personId })
    triggerHaptic('selection')
  }

  const removeShare = (itemId: string, personId: string) => {
    dispatch({ type: 'remove_share', itemId, personId })
    triggerHaptic('light')
  }

  const handleGripPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    itemId: string,
  ) => {
    if (armed || (event.pointerType === 'mouse' && event.button !== 0)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    setSelectedItemId(null)
    setArmed({
      itemId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    })
  }

  const toggleSelectItem = (itemId: string) => {
    setSelectedItemId((current) => (current === itemId ? null : itemId))
    triggerHaptic('selection')
  }

  const clearItem = (itemId: string) => {
    dispatch({ type: 'clear_item', itemId })
    triggerHaptic('selection')
  }

  const splitItem = (itemId: string) => {
    dispatch({ type: 'split_item', itemId })
    if (selectedItemId === itemId) {
      setSelectedItemId(null)
    }
    triggerHaptic('light')
  }

  const assignSelectedToAll = () => {
    if (!selectedItemId) {
      return
    }
    dispatch({ type: 'assign_all', itemId: selectedItemId })
    triggerHaptic('selection')
  }

  const resetAssignments = () => {
    dispatch({ type: 'clear_assignments' })
    triggerHaptic('light')
  }

  const showQrForPerson = (person: SplitPerson) => {
    const due = dueByPerson.get(person.id)?.due ?? 0
    if (due <= 0) {
      return
    }
    setShownPersonIds((current) => new Set(current).add(person.id))
    triggerHaptic('light')
    onShowQr(due, `${restaurantLabel} — ${person.name}`)
  }

  const copyPersonAmount = async (person: SplitPerson) => {
    const due = dueByPerson.get(person.id)?.due ?? 0
    if (due <= 0) {
      return
    }
    const value = Number.isInteger(due) ? String(due) : due.toFixed(2).replace('.', ',')
    const ok = await copyToClipboard(value)
    if (!ok) {
      return
    }
    triggerHaptic('selection')
    setCopiedPersonId(person.id)
    window.setTimeout(() => {
      setCopiedPersonId((current) => (current === person.id ? null : current))
    }, 1500)
  }

  const shareQrForPerson = async (person: SplitPerson) => {
    const due = dueByPerson.get(person.id)?.due ?? 0
    if (due <= 0 || sharingPersonId !== null) {
      return
    }
    setSharingPersonId(person.id)
    setFeedback(null)
    try {
      const result = await shareQuickElqrCard(due)
      if (result !== 'cancelled') {
        setShownPersonIds((current) => new Set(current).add(person.id))
        triggerHaptic('success')
      }
    } catch {
      setFeedback('Не удалось подготовить карточку QR')
    } finally {
      setSharingPersonId(null)
    }
  }

  const saveDebtForPerson = async (person: SplitPerson) => {
    const due = dueByPerson.get(person.id)?.due ?? 0
    if (due <= 0 || savingDebtPersonId !== null || debtSavedPersonIds.has(person.id)) {
      return
    }
    setSavingDebtPersonId(person.id)
    setFeedback(null)
    try {
      await debtService.create({
        person_name: person.name,
        amount: due,
        direction: 'owed_to_me',
        note: `Сплит: ${restaurantLabel}`,
      })
      setDebtSavedPersonIds((current) => new Set(current).add(person.id))
      triggerHaptic('success')
      setFeedback(`Долг для ${person.name} сохранён`)
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : 'Не удалось сохранить долг')
    } finally {
      setSavingDebtPersonId(null)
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
        total: totals.total,
        entries: people.map((person) => ({
          name: person.name,
          amount: dueByPerson.get(person.id)?.due ?? 0,
          paid: paidPersonIds.has(person.id),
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

  const handleVoiceCommand = async (command: string) => {
    const result = await voiceAssignItems({
      items,
      people: people.map((person) => person.name),
      command,
    })

    if (result.assignments.length === 0) {
      throw new Error('AI не понял, кому назначить позиции. Попробуйте сказать иначе.')
    }

    dispatch({ type: 'apply_voice', result })
    if (result.new_people.length > 0) {
      setRecentFriends(saveRecentFriends(result.new_people))
    }
    triggerHaptic('success')
  }

  return (
    <div className={cn('space-y-4', drag ? 'select-none' : undefined)}>
      <section className="rounded-3xl bg-zinc-900 p-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <p className="text-[12px] text-zinc-500">Итого по чеку</p>
            <p className="text-[21px] font-bold leading-tight tracking-tight tabular-nums">
              {formatKgsPlain(totals.total)}
            </p>
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[12px] text-zinc-500">Сервисный сбор</p>
            <p className="text-[16px] font-semibold leading-tight tabular-nums text-zinc-300">
              {formatKgsPlain(totals.fee)}
            </p>
          </div>
        </div>
        {totals.tips > 0 || totals.discount > 0 ? (
          <p className="mt-1.5 text-[12px] text-zinc-400">
            {totals.tips > 0 ? `Чаевые: +${formatKgsPlain(totals.tips)}` : ''}
            {totals.tips > 0 && totals.discount > 0 ? ' · ' : ''}
            {totals.discount > 0 ? `Скидка: −${formatKgsPlain(totals.discount)}` : ''}
          </p>
        ) : null}
        <p className="mt-2 text-[12px] leading-snug text-zinc-500">
          Сбор, скидка и чаевые распределяются пропорционально.
          {unassignedCount > 0
            ? ` Не распределено позиций: ${unassignedCount}.`
            : ' Все позиции распределены.'}
        </p>

        {paidTotal > 0 ? (
          <p className="mt-1.5 text-[12px] text-emerald-400">
            Оплачено: {formatKgsPlain(paidTotal)} · осталось: {formatKgsPlain(remainingTotal)}
          </p>
        ) : null}

        {people.length > 0 ? (
          <button
            type="button"
            onClick={handleShareSummary}
            disabled={sharingSummary}
            className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.98] disabled:opacity-40"
          >
            {sharingSummary ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Share2 size={15} />
            )}
            Поделиться итогом в чат
          </button>
        ) : null}

        {feedback ? (
          <p className="mt-2 text-center text-[12px] text-emerald-400" aria-live="polite">
            {feedback}
          </p>
        ) : null}
      </section>

      <div className="flex items-center justify-between gap-2 px-1">
        <h3 className="text-[17px] font-semibold tracking-tight">Кто что взял</h3>
        <button
          type="button"
          onClick={resetAssignments}
          disabled={Object.keys(assignments).length === 0}
          className="flex h-10 items-center gap-1.5 rounded-full bg-zinc-900 px-3 text-[12px] font-semibold text-zinc-400 transition-transform duration-150 active:scale-[0.97] disabled:opacity-30"
        >
          <RotateCcw size={14} />
          Сбросить
        </button>
      </div>

      <VoiceAssignPanel disabled={items.length === 0} onCommand={handleVoiceCommand} />

      {selectedItem ? (
        <section className="rounded-3xl border border-emerald-400/30 bg-emerald-500/10 p-3">
          <p className="text-[13px] leading-snug text-emerald-100">
            Выберите, кто оплачивает «{selectedItem.name}» — можно нескольких человек,
            блюдо делится поровну.
          </p>
          {people.length === 0 ? (
            <p className="mt-1 text-[12px] text-emerald-200/70">
              Сначала добавьте людей ниже или скажите голосом.
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={assignSelectedToAll}
              disabled={people.length === 0}
              className="flex h-10 items-center rounded-xl bg-emerald-400 px-3 text-[12px] font-semibold text-black transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
            >
              На всех
            </button>
            <button
              type="button"
              onClick={() => clearItem(selectedItem.id)}
              className="flex h-10 items-center rounded-xl bg-zinc-800 px-3 text-[12px] font-semibold text-white transition-transform duration-150 active:scale-[0.97]"
            >
              Снять
            </button>
            <button
              type="button"
              onClick={() => setSelectedItemId(null)}
              className="flex h-10 items-center rounded-xl bg-zinc-800 px-3 text-[12px] font-semibold text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
            >
              Готово
            </button>
          </div>
        </section>
      ) : (
        <p className="px-1 text-[12px] leading-snug text-zinc-500">
          Нажмите на блюдо, затем на человека. Или перетащите блюдо за ручку ⠿ на
          карточку человека.
        </p>
      )}

      <div className="space-y-3">
        <form onSubmit={submitNewPerson} className="flex gap-2">
          <input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="Имя человека"
            maxLength={60}
            className="h-12 min-w-0 flex-1 rounded-2xl bg-zinc-900 px-4 text-[16px] text-white outline-none placeholder:text-zinc-600"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="flex h-12 shrink-0 items-center gap-1.5 rounded-2xl bg-white px-4 text-[14px] font-semibold text-black transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
          >
            <Plus size={16} />
            Добавить
          </button>
        </form>

        {recentChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-zinc-500">Недавние:</span>
            {recentChips.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => addPerson(name)}
                className="flex h-10 items-center rounded-full bg-zinc-900 px-3 text-[13px] text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
              >
                {name}
              </button>
            ))}
          </div>
        ) : null}

        {people.length === 0 ? (
          <div className="flex items-center gap-3 rounded-3xl bg-zinc-900 p-4 text-[13px] leading-snug text-zinc-500">
            <Users size={20} className="shrink-0" />
            Добавьте людей, чтобы распределять позиции. Или скажите голосом — AI
            создаст их сам.
          </div>
        ) : (
          people.map((person) => {
            const entry = dueByPerson.get(person.id)
            return (
              <PersonCard
                key={person.id}
                person={person}
                due={entry?.due ?? 0}
                assignedItems={itemsByPerson.get(person.id) ?? []}
                isDropTarget={drag?.targetPersonId === person.id}
                isSelectable={selectedItemId !== null}
                qrShown={shownPersonIds.has(person.id)}
                paid={paidPersonIds.has(person.id)}
                copied={copiedPersonId === person.id}
                debtSaved={debtSavedPersonIds.has(person.id)}
                sharingQr={sharingPersonId === person.id}
                savingDebt={savingDebtPersonId === person.id}
                onTap={() => handlePersonTap(person.id)}
                onRemove={() => removePerson(person.id)}
                onRemoveItem={(itemId) => removeShare(itemId, person.id)}
                onShowQr={() => showQrForPerson(person)}
                onCopyAmount={() => void copyPersonAmount(person)}
                onTogglePaid={() => {
                  setPaidPersonIds((current) => toggleSetValue(current, person.id))
                  triggerHaptic('selection')
                }}
                onShareQr={() => void shareQrForPerson(person)}
                onSaveDebt={() => void saveDebtForPerson(person)}
              />
            )
          })
        )}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-[17px] font-semibold tracking-tight">Позиции чека</h3>
          <span
            className={cn(
              'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold',
              unassignedCount > 0
                ? 'bg-amber-400/15 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-300',
            )}
          >
            {unassignedCount > 0
              ? `${unassignedCount} не распределено`
              : 'Всё распределено'}
          </span>
        </div>

        {items.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            assignedNames={assignedNamesByItem.get(item.id) ?? []}
            isSelected={selectedItemId === item.id}
            onSelect={() => toggleSelectItem(item.id)}
            onGripPointerDown={(event) => handleGripPointerDown(event, item.id)}
            onSplit={() => splitItem(item.id)}
            onClear={() => clearItem(item.id)}
          />
        ))}

        <p className="px-1 text-[11px] leading-snug text-zinc-600">
          При разбивке доли переносятся на каждую новую единицу.
        </p>
      </div>

      {drag && draggedItem ? (
        <div
          className="pointer-events-none fixed z-50 max-w-[260px] rounded-2xl border border-white/15 bg-zinc-800 px-3 py-2 shadow-2xl"
          style={{
            left: drag.x,
            top: drag.y,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <p className="truncate text-[13px] font-semibold text-white">
            {draggedItem.name}
          </p>
          <p className="text-[11px] text-zinc-400">
            {dragTargetName
              ? `Отпустите на «${dragTargetName}»`
              : 'Перетащите на карточку человека'}
          </p>
        </div>
      ) : null}
    </div>
  )
}
