import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useMovimentoCaixa } from './api'

export function MovimentoCaixaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const mov = useMovimentoCaixa()
  const [tipo, setTipo] = useState<'sangria' | 'suprimento'>('sangria')
  const [valor, setValor] = useState(0)
  const [motivo, setMotivo] = useState('')

  useEffect(() => {
    if (open) {
      setTipo('sangria')
      setValor(0)
      setMotivo('')
    }
  }, [open])

  function confirmar() {
    if (valor <= 0) return
    mov.mutate(
      { tipo, valor, motivo: motivo.trim() || undefined },
      {
        onSuccess: () => {
          toast.success(tipo === 'sangria' ? 'Sangria registrada' : 'Suprimento registrado')
          onOpenChange(false)
        },
        onError: () => {},
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Movimentação de caixa</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3.5">
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setTipo('sangria')}
              className={cn(
                'flex-1 rounded-lg border p-2.5 text-left',
                tipo === 'sangria' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
              )}
            >
              <div className={cn('text-[13px] font-semibold', tipo === 'sangria' && 'text-ink-gold')}>Sangria</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">Retirada de dinheiro</div>
            </button>
            <button
              type="button"
              onClick={() => setTipo('suprimento')}
              className={cn(
                'flex-1 rounded-lg border p-2.5 text-left',
                tipo === 'suprimento' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
              )}
            >
              <div className={cn('text-[13px] font-semibold', tipo === 'suprimento' && 'text-ink-gold')}>Suprimento</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">Reforço de troco</div>
            </button>
          </div>

          <div>
            <Label htmlFor="mov-valor" className="mb-1.5 text-xs font-semibold">
              Valor
            </Label>
            <div className="flex items-center gap-1 text-[13px]">
              <span className="text-muted-foreground">R$</span>
              <Input
                id="mov-valor"
                type="number"
                min={0}
                step="0.01"
                value={valor}
                onChange={(e) => setValor(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="mov-motivo" className="mb-1.5 text-xs font-semibold">
              Motivo (opcional)
            </Label>
            <Input id="mov-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: troco, pagamento de fornecedor…" />
          </div>
        </div>
        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={confirmar} disabled={valor <= 0 || mov.isPending}>
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
