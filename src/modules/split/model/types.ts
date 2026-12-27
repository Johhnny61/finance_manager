/**
 * Карта файла:
 * - ReceiptItem / Receipt — распознанный чек и его позиции
 * - PersonShare / VoiceAssignment — ответ AI по голосовому распределению
 * - SplitPerson / ItemShare — участники и доли внутри UI сплита
 */

export interface ReceiptItem {
  id: string
  name: string
  qty: number
  unit_price: number
  total_price: number
}

export interface Receipt {
  restaurant_name?: string
  items: ReceiptItem[]
  service_fee_percent: number
  service_fee_amount: number
  discount_percent?: number
  discount_amount?: number
  tips_percent?: number
  tips_amount?: number
  total: number
}

export type RoundingMode = 'exact' | 'unit' | 'ten'

export interface PersonShare {
  person: string
  weight: number
}

export interface VoiceAssignment {
  item_id: string
  shares: PersonShare[]
}

export interface VoiceAssignResult {
  assignments: VoiceAssignment[]
  new_people: string[]
}

export interface SplitPerson {
  id: string
  name: string
}

export interface ItemShare {
  personId: string
  weight: number
}

export type SplitMode = 'equal' | 'itemized'

export type ReceiptBusyState = 'compressing' | 'analyzing' | null
