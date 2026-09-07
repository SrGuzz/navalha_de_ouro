import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatBRL } from '@/lib/format'
import { useFecharCaixa } from './api'

const round = (n: number) => Math.round(n * 100) / 100

export function FecharCaixaDialog({
  open,
  onOpenChange,
  dinheiroEsperado,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  dinheiroEsperado: number
}) {
  const fechar = useFecharCaixa()
  const [informado, setInformado] = useState(0)
  const [obs, setObs] = useState('')

  useEffect(() => {
    if (open) {
      setInformado(0)
      setObs('')
    }
  }, [open])

  const diferenca = round(informado - dinheiroEsperado)

  function confirmar() {
    fechar.mutate(
      { valorInformado: informado, observacao: obs.trim() || undefined },
      {
        onSuccess: (r) => {
          const d = r.diferenca
          toast.success(
            Math.abs(d) < 0.005
              ? 'Caixa fechado — sem diferença'
              : `Caixa fechado — diferença de ${formatBRL(Math.abs(d))} ${d < 0 ? '(falta)' : '(sobra)'}`,
          )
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
          <DialogTitle className="font-display text-lg">Fechar caixa</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3.5">
          <div className="flex items-baseline justify-between rounded-lg border border-border bg-surface-2 px-3.5 py-3">
            <span className="text-[13px] text-muted-foreground">Dinheiro esperado na gaveta</span>
            <span className="text-lg font-bold text-ink">{formatBRL(dinheiroEsperado)}</span>
          </div>

          <div>
            <Label htmlFor="fechar-valor" className="mb-1.5 text-xs font-semibold">
              Dinheiro contado
            </Label>
            <div className="flex items-center gap-1 text-[13px]">
              <span className="text-muted-foreground">R$</span>
              <Input
                id="fechar-valor"
                type="number"
                min={0}
                step="0.01"
                value={informado}
                onChange={(e) => setInformado(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>

          <div
            className={`flex items-baseline justify-between text-[13px] ${
              Math.abs(diferenca) < 0.005 ? 'text-green-soft' : 'text-red-soft'
            }`}
          >
            <span>{Math.abs(diferenca) < 0.005 ? 'Sem diferença' : diferenca < 0 ? 'Falta' : 'Sobra'}</span>
            <span className="font-bold">{formatBRL(Math.abs(diferenca))}</span>
          </div>

          <div>
            <Label htmlFor="fechar-obs" className="mb-1.5 text-xs font-semibold">
              Observação (opcional)
            </Label>
            <Input id="fechar-obs" value={obs} onChange={(e) => setObs(e.target.value)} />
          </div>
        </div>
        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={confirmar} disabled={fechar.isPending}>
            Confirmar fechamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
