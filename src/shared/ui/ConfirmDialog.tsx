import { BottomSheet } from './BottomSheet'
import { Button } from './Button'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  busy?: boolean
  zIndexClassName?: string
  onConfirm: () => void
  onCancel: () => void
}

/** Диалог подтверждения на базе единой нижней шторки. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  destructive = false,
  busy = false,
  zIndexClassName = 'z-[60]',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <BottomSheet open={open} title={title} onClose={onCancel} zIndexClassName={zIndexClassName}>
      {description ? (
        <p className="mb-5 text-center text-[14px] leading-relaxed text-zinc-400">{description}</p>
      ) : null}
      <div className="space-y-2">
        <Button
          variant={destructive ? 'danger' : 'primary'}
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </BottomSheet>
  )
}
