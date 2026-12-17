/**
 * Карта файла:
 * - CalibrationSheet — шторка перекалибровки автоучёта на экране копилки
 */

import { useEffect, useState } from 'react'
import type { DbSavingsGoal } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { CalibrationPanel } from './CalibrationPanel'

interface CalibrationSheetProps {
  goal: DbSavingsGoal | null
  onClose: () => void
  onUpdated?: (goal: DbSavingsGoal) => void
}

export function CalibrationSheet({ goal, onClose, onUpdated }: CalibrationSheetProps) {
  const [shownGoal, setShownGoal] = useState<DbSavingsGoal | null>(goal)

  useEffect(() => {
    if (goal) {
      setShownGoal(goal)
    }
  }, [goal])

  const active = goal ?? shownGoal
  if (!active) {
    return null
  }

  return (
    <BottomSheet
      open={Boolean(goal)}
      title="Калибровка автоучёта"
      onClose={onClose}
      fullHeight
      zIndexClassName="z-[60]"
    >
      <CalibrationPanel
        goal={active}
        onGoalUpdated={onUpdated}
        onDone={(next) => {
          onUpdated?.(next)
          onClose()
        }}
        onSkip={(next) => {
          onUpdated?.(next)
          onClose()
        }}
      />
    </BottomSheet>
  )
}
