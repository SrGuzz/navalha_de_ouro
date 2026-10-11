import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'

/**
 * Gaveta de navegação dos painéis no celular (abaixo de 768px). Radix Dialog
 * por baixo: prende o foco e fecha com Esc/toque fora. Como abre pelo estado
 * (sem SheetTrigger), guardamos quem tinha o foco ao abrir e devolvemos a ele
 * ao fechar — o teclado/leitor de tela volta ao botão "Abrir menu".
 */
export function MobileNavSheet({
  open,
  onOpenChange,
  titulo,
  children,
}: {
  open: boolean
  onOpenChange: (aberto: boolean) => void
  titulo: string
  children: ReactNode
}) {
  const focoAnterior = useRef<HTMLElement | null>(null)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          focoAnterior.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(e) => {
          if (!focoAnterior.current?.isConnected) return
          e.preventDefault()
          focoAnterior.current.focus()
        }}
        className="w-[min(300px,85vw)] gap-0 border-border bg-surface-1 p-0 sm:max-w-[300px]"
      >
        <SheetTitle className="sr-only">{titulo}</SheetTitle>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Fechar menu"
          className="absolute top-3 right-3 z-10 flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-highlight-soft hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
        {children}
      </SheetContent>
    </Sheet>
  )
}
