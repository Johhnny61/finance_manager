/**
 * Карта файла:
 * - loadSplitDraft / saveSplitDraft / clearSplitDraft —
 *   автосохранение черновика сплита чека в localStorage
 */

import type { Receipt, RoundingMode, SplitMode } from '../model/types'

const DRAFT_STORAGE_KEY = 'finance_split_draft_v1'

export interface StoredSplitDraft {
  receipt: Receipt
  mode: SplitMode
  rounding: RoundingMode
  updatedAt: number
}

export function loadSplitDraft(): StoredSplitDraft | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<StoredSplitDraft>
    if (
      !parsed ||
      !parsed.receipt ||
      !Array.isArray(parsed.receipt.items) ||
      parsed.receipt.items.length === 0
    ) {
      return null
    }
    const mode: SplitMode = parsed.mode === 'itemized' ? 'itemized' : 'equal'
    const rounding: RoundingMode =
      parsed.rounding === 'unit' || parsed.rounding === 'ten' ? parsed.rounding : 'exact'
    return {
      receipt: parsed.receipt,
      mode,
      rounding,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    }
  } catch {
    return null
  }
}

export function saveSplitDraft(draft: Omit<StoredSplitDraft, 'updatedAt'>): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ ...draft, updatedAt: Date.now() }),
    )
  } catch {
    // localStorage может быть недоступен в приватном режиме.
  }
}

export function clearSplitDraft(): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY)
  } catch {
    // ignore
  }
}
