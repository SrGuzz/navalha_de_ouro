import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Loader2, TriangleAlert } from 'lucide-react'

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  destructive?: boolean
  children?: ReactNode
  /** Ação em andamento: trava os botões e mostra o spinner no de confirmar. */
  pending?: boolean
  /** false = quem chama fecha (ex.: só depois que o servidor confirmar). */
  closeOnConfirm?: boolean
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Voltar',
  onConfirm,
  destructive = true,
  children,
  pending = false,
  closeOnConfirm = true,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(aberto) => !pending && onOpenChange(aberto)}>
      <DialogContent>
        <DialogHeader>
          {destructive && (
            <div className="mb-1 flex size-11 items-center justify-center rounded-full border border-red bg-red/10 text-red">
              <TriangleAlert className="size-5" />
            </div>
          )}
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            className={destructive ? 'bg-red text-white hover:bg-red/90' : undefined}
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => {
              onConfirm()
              if (closeOnConfirm) onOpenChange(false)
            }}
          >
            {pending && <Loader2 className="size-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
