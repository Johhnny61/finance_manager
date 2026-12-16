/**
 * Карта файла:
 * - formatQty — количество без лишних нулей (1, 1,5, 2)
 * - formatPercent — процент сервисного сбора
 */

const qtyFormatter = new Intl.NumberFormat('ru-KG', {
  maximumFractionDigits: 3,
})

const percentFormatter = new Intl.NumberFormat('ru-KG', {
  maximumFractionDigits: 2,
})

export function formatQty(value: number): string {
  return qtyFormatter.format(value)
}

export function formatPercent(value: number): string {
  return percentFormatter.format(value)
}
