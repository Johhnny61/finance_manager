/**
 * Карта файла:
 * - createLocalId — уникальные id для людей, ручных позиций и разбитых единиц
 */

let counter = 0

export function createLocalId(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}
