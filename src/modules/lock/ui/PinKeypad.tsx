/**
 * Карта файла:
 * - PIN_LETTERS — подписи как на банковской клавиатуре
 * - vibrateTap — короткий виброотклик
 * - PinKeypad — сетка 1–9 / 0 / стереть
 */

import { Delete } from 'lucide-react'

const PIN_LETTERS: Record<string, string> = {
  '2': 'ABC',
  '3': 'DEF',
  '4': 'GHI',
  '5': 'JKL',
  '6': 'MNO',
  '7': 'PQRS',
  '8': 'TUV',
  '9': 'WXYZ',
}

interface PinKeypadProps {
  disabled?: boolean
  onDigit: (digit: string) => void
  onBackspace: () => void
}

/** Вибрирует при нажатии, если устройство это умеет. */
function vibrateTap(pattern: number | number[]): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(pattern)
  }
}

/** Цифровая клавиатура PIN с виброоткликом. */
export function PinKeypad({ disabled = false, onDigit, onBackspace }: PinKeypadProps) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const

  return (
    <div className="mx-auto grid w-full max-w-[320px] grid-cols-3 gap-y-3">
      {keys.map((key, index) => {
        if (key === '') {
          return <span key={`empty-${index}`} />
        }

        if (key === 'del') {
          return (
            <button
              key="del"
              type="button"
              aria-label="Стереть"
              disabled={disabled}
              onClick={() => {
                vibrateTap(12)
                onBackspace()
              }}
              className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full text-white transition active:scale-90 disabled:opacity-40"
            >
              <Delete size={26} />
            </button>
          )
        }

        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => {
              vibrateTap(12)
              onDigit(key)
            }}
            className="mx-auto flex h-[72px] w-[72px] flex-col items-center justify-center rounded-full bg-zinc-900 text-white transition active:bg-zinc-800 active:scale-90 disabled:opacity-40"
          >
            <span className="text-[28px] font-medium leading-none">{key}</span>
            <span className="mt-1 h-3 text-[9px] font-semibold tracking-[0.18em] text-zinc-500">
              {PIN_LETTERS[key] ?? ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}
