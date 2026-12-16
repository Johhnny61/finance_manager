/**
 * Карта файла:
 * - itemizedReducer — состояние режима «Каждый платит за своё»:
 *   люди, позиции (с возможностью разбивки) и доли по позициям
 * - apply_voice — атомарно применяет ответ AI, создавая новых людей
 */

import type {
  ItemShare,
  Receipt,
  ReceiptItem,
  SplitPerson,
  VoiceAssignResult,
} from '../model/types'
import { createLocalId } from './ids'
import { nameKey, normalizeDisplayName, roundMoney, roundWeight } from './values'

export interface ItemizedState {
  people: SplitPerson[]
  items: ReceiptItem[]
  assignments: Record<string, ItemShare[]>
}

export type ItemizedAction =
  | { type: 'add_person'; person: SplitPerson }
  | { type: 'remove_person'; personId: string }
  | { type: 'toggle_person'; itemId: string; personId: string }
  | { type: 'assign_single'; itemId: string; personId: string }
  | { type: 'assign_all'; itemId: string }
  | { type: 'remove_share'; itemId: string; personId: string }
  | { type: 'clear_item'; itemId: string }
  | { type: 'clear_assignments' }
  | { type: 'split_item'; itemId: string }
  | { type: 'apply_voice'; result: VoiceAssignResult }

export function createInitialItemizedState(receipt: Receipt): ItemizedState {
  return {
    people: [],
    items: receipt.items.map((item) => ({ ...item })),
    assignments: {},
  }
}

function withShares(
  assignments: Record<string, ItemShare[]>,
  itemId: string,
  shares: ItemShare[],
): Record<string, ItemShare[]> {
  const next = { ...assignments }
  if (shares.length > 0) {
    next[itemId] = shares
  } else {
    delete next[itemId]
  }
  return next
}

function splitItem(state: ItemizedState, itemId: string): ItemizedState {
  const original = state.items.find((item) => item.id === itemId)
  if (!original || original.qty <= 1) {
    return state
  }

  const unitCount = Math.max(2, Math.round(original.qty))
  const totalCents = Math.round(original.total_price * 100)
  const baseCents = Math.floor(totalCents / unitCount)
  const remainder = totalCents - baseCents * unitCount
  const unitPrice =
    original.unit_price > 0 ? original.unit_price : original.total_price / original.qty

  const units: ReceiptItem[] = Array.from({ length: unitCount }, (_, index) => ({
    id: createLocalId('unit'),
    name: original.name,
    qty: 1,
    unit_price: roundMoney(unitPrice),
    total_price: (baseCents + (index < remainder ? 1 : 0)) / 100,
  }))

  const nextItems: ReceiptItem[] = []
  for (const item of state.items) {
    if (item.id === original.id) {
      nextItems.push(...units)
    } else {
      nextItems.push(item)
    }
  }

  const originalShares = state.assignments[original.id] ?? []
  let nextAssignments = withShares(state.assignments, original.id, [])
  for (const unit of units) {
    if (originalShares.length > 0) {
      nextAssignments = withShares(
        nextAssignments,
        unit.id,
        originalShares.map((share) => ({ ...share })),
      )
    }
  }

  return { ...state, items: nextItems, assignments: nextAssignments }
}

function applyVoice(
  state: ItemizedState,
  result: VoiceAssignResult,
): ItemizedState {
  if (result.assignments.length === 0) {
    return state
  }

  const nextPeople = [...state.people]
  const byKey = new Map(nextPeople.map((person) => [nameKey(person.name), person]))

  const ensurePerson = (rawName: string): SplitPerson | null => {
    const name = normalizeDisplayName(rawName)
    if (!name) {
      return null
    }
    const key = nameKey(name)
    const existing = byKey.get(key)
    if (existing) {
      return existing
    }
    const person: SplitPerson = { id: createLocalId('person'), name }
    nextPeople.push(person)
    byKey.set(key, person)
    return person
  }

  for (const name of result.new_people) {
    ensurePerson(name)
  }

  const itemIds = new Set(state.items.map((item) => item.id))
  let nextAssignments = state.assignments

  for (const assignment of result.assignments) {
    if (!itemIds.has(assignment.item_id)) {
      continue
    }

    const merged = new Map<string, ItemShare>()
    for (const share of assignment.shares) {
      if (!(share.weight > 0)) {
        continue
      }
      const person = ensurePerson(share.person)
      if (!person) {
        continue
      }
      const current = merged.get(person.id)
      if (current) {
        current.weight = roundWeight(current.weight + share.weight)
      } else {
        merged.set(person.id, {
          personId: person.id,
          weight: roundWeight(share.weight),
        })
      }
    }

    if (merged.size > 0) {
      nextAssignments = withShares(
        nextAssignments,
        assignment.item_id,
        [...merged.values()],
      )
    }
  }

  return { people: nextPeople, items: state.items, assignments: nextAssignments }
}

export function itemizedReducer(
  state: ItemizedState,
  action: ItemizedAction,
): ItemizedState {
  switch (action.type) {
    case 'add_person': {
      const name = normalizeDisplayName(action.person.name)
      if (!name) {
        return state
      }
      const key = nameKey(name)
      if (state.people.some((person) => nameKey(person.name) === key)) {
        return state
      }
      return {
        ...state,
        people: [...state.people, { id: action.person.id, name }],
      }
    }

    case 'remove_person': {
      if (!state.people.some((person) => person.id === action.personId)) {
        return state
      }

      const nextAssignments: Record<string, ItemShare[]> = {}
      for (const [itemId, shares] of Object.entries(state.assignments)) {
        const filtered = shares.filter((share) => share.personId !== action.personId)
        if (filtered.length > 0) {
          nextAssignments[itemId] = filtered
        }
      }

      return {
        people: state.people.filter((person) => person.id !== action.personId),
        items: state.items,
        assignments: nextAssignments,
      }
    }

    case 'toggle_person': {
      if (
        !state.items.some((item) => item.id === action.itemId) ||
        !state.people.some((person) => person.id === action.personId)
      ) {
        return state
      }

      const current = state.assignments[action.itemId] ?? []
      const exists = current.some((share) => share.personId === action.personId)
      const next = exists
        ? current.filter((share) => share.personId !== action.personId)
        : [...current, { personId: action.personId, weight: 1 }]

      return {
        ...state,
        assignments: withShares(state.assignments, action.itemId, next),
      }
    }

    case 'assign_single': {
      if (
        !state.items.some((item) => item.id === action.itemId) ||
        !state.people.some((person) => person.id === action.personId)
      ) {
        return state
      }
      return {
        ...state,
        assignments: withShares(state.assignments, action.itemId, [
          { personId: action.personId, weight: 1 },
        ]),
      }
    }

    case 'assign_all': {
      if (
        !state.items.some((item) => item.id === action.itemId) ||
        state.people.length === 0
      ) {
        return state
      }
      return {
        ...state,
        assignments: withShares(
          state.assignments,
          action.itemId,
          state.people.map((person) => ({ personId: person.id, weight: 1 })),
        ),
      }
    }

    case 'remove_share': {
      const current = state.assignments[action.itemId] ?? []
      const next = current.filter((share) => share.personId !== action.personId)
      if (next.length === current.length) {
        return state
      }
      return {
        ...state,
        assignments: withShares(state.assignments, action.itemId, next),
      }
    }

    case 'clear_item': {
      if (!state.assignments[action.itemId]) {
        return state
      }
      return {
        ...state,
        assignments: withShares(state.assignments, action.itemId, []),
      }
    }

    case 'clear_assignments': {
      if (Object.keys(state.assignments).length === 0) {
        return state
      }
      return { ...state, assignments: {} }
    }

    case 'split_item':
      return splitItem(state, action.itemId)

    case 'apply_voice':
      return applyVoice(state, action.result)

    default:
      return state
  }
}
