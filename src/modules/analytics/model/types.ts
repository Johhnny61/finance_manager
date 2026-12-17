export interface CategoryShare {
  category_id: string | null
  category_name: string
  color: string
  icon?: string
  amount: number
  share: number
}

export type CategoryExpenseShare = CategoryShare

export interface MonthlySummary {
  year: number
  month: number
  income: number
  expense: number
  balance: number
  byCategory: CategoryShare[]
  byIncomeCategory: CategoryShare[]
}

export interface CategoryBudgetHint {
  monthly_limit: number
  spent: number
  willExhaust: boolean
  level: 'ok' | 'warning' | 'danger'
  exhaustionDate: string | null
  shortfallDays: number
}

export interface PeriodSummary {
  from: string
  to: string
  income: number
  expense: number
  /** Текущий баланс по всем операциям (не зависит от выбранного периода). */
  balance: number
  byCategory: CategoryShare[]
  byIncomeCategory: CategoryShare[]
}
