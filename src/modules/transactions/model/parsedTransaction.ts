import type { TransactionKind } from './types'

/** Операция, распознанная из свободной фразы (Gemini или локальный разбор). */
export interface ParsedTransaction {
  kind: TransactionKind
  amount: number
  category_id: string
  comment: string
  occurred_at: string
}
