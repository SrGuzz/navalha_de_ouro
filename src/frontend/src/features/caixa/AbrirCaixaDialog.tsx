import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAbrirCaixa } from './api'

export function AbrirCaixaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const abrir = useAbrirCaixa()
  const [valor, setValor] = useState(0)

  useEffect(() => {
    if (open) setValor(0)
  }, [open])

  function confirmar() {
    abrir.mutate(valor, {
      onSuccess: () => {
        toast.success('Caixa aberto')
        onOpenChange(false)
      },
      onError: () => {},
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Abrir caixa</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3.5">
          <div>
            <Label htmlFor="caixa-inicial" className="mb-1.5 text-xs font-semibold">
              Fundo de troco (valor inicial)
            </Label>
            <div className="flex items-center gap-1 text-[13px]">
              <span className="text-muted-foreground">R$</span>
              <Input
                id="caixa-inicial"
                type="number"
                min={0}
                step="0.01"
                value={valor}
                onChange={(e) => setValor(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <p className="mt-1 text-[11.5px] text-muted-foreground">Dinheiro que já está na gaveta ao iniciar o dia.</p>
          </div>
        </div>
        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={confirmar} disabled={abrir.isPending}>
            Abrir caixa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
