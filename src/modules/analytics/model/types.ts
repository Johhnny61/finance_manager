export interface CategoryShare {
  category_id: string | null
  category_name: string
  color: string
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
