/**
 * Карта файла:
 * - NewCategorySheet — компактная шторка создания категории из формы операции
 */

import type { MoneyKind } from '@/shared/model/database'
import type { Category } from '../model/types'
import { CategoryFormSheet } from './CategoryFormSheet'

interface NewCategorySheetProps {
  open: boolean
  kind: MoneyKind
  onClose: () => void
  onCreated: (category: Category) => void
  zIndexClassName?: string
}

export function NewCategorySheet({
  open,
  kind,
  onClose,
  onCreated,
  zIndexClassName = 'z-[60]',
}: NewCategorySheetProps) {
  return (
    <CategoryFormSheet
      open={open}
      kind={kind}
      onClose={onClose}
      onSaved={onCreated}
      zIndexClassName={zIndexClassName}
    />
  )
}
