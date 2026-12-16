/**
 * Карта файла:
 * - QuickInputSheet — компактная нижняя шторка быстрого ввода текстом или голосом
 */

import type { Category } from '@/modules/categories'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { QuickInputPanel } from './QuickInputPanel'

interface QuickInputSheetProps {
  open: boolean
  categories: Category[]
  onClose: () => void
}

export function QuickInputSheet({ open, categories, onClose }: QuickInputSheetProps) {
  return (
    <BottomSheet open={open} title="Быстрая запись" onClose={onClose} compact>
      <QuickInputPanel categories={categories} onDone={onClose} autoStart={open} />
    </BottomSheet>
  )
}
