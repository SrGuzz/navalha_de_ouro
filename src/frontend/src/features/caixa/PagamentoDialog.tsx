import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatBRL } from '@/lib/format'
import { useClientes } from '@/features/clientes/api'
import { usePagarComanda, type FormaPagamentoComanda, type PagamentoLinha } from './api'
import type { Comanda } from '@/types/domain'

const FORMA_LABEL: Record<FormaPagamentoComanda, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao: 'Cartão',
  credito: 'Crédito',
}

const round = (n: number) => Math.round(n * 100) / 100

export function PagamentoDialog({
  open,
  onOpenChange,
  comanda,
  total,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  comanda: Comanda | null
  total: number
}) {
  const { data: clientes = [] } = useClientes()
  const pagar = usePagarComanda()
  const [linhas, setLinhas] = useState<PagamentoLinha[]>([])

  useEffect(() => {
    if (open) setLinhas([])
  }, [open, comanda?.id])

  const cliente = clientes.find((c) => c.id === comanda?.clienteId)
  const creditosDisponiveis = cliente?.creditos ?? 0
  const creditoUsado = round(linhas.filter((l) => l.forma === 'credito').reduce((s, l) => s + (l.valor || 0), 0))
  const pago = round(linhas.reduce((s, l) => s + (l.valor || 0), 0))
  const restante = round(total - pago)

  function addForma(forma: FormaPagamentoComanda) {
    if (restante <= 0) return
    if (forma === 'credito') {
      const disponivel = round(creditosDisponiveis - creditoUsado)
      const valor = round(Math.min(disponivel, restante))
      if (valor <= 0) return
      setLinhas((l) => [...l, { forma, valor }])
      return
    }
    setLinhas((l) => [...l, { forma, valor: restante }])
  }

  function setValor(i: number, valor: number) {
    setLinhas((l) => l.map((linha, idx) => (idx === i ? { ...linha, valor } : linha)))
  }

  function remover(i: number) {
    setLinhas((l) => l.filter((_, idx) => idx !== i))
  }

  const creditoExcede = creditoUsado - creditosDisponiveis > 0.005
  const podeConfirmar = linhas.length > 0 && Math.abs(restante) < 0.005 && !creditoExcede

  function confirmar() {
    if (!comanda || !podeConfirmar) return
    pagar.mutate(
      { comandaId: comanda.id, pagamentos: linhas.map((l) => ({ forma: l.forma, valor: round(l.valor) })) },
      {
        onSuccess: () => {
          toast.success(`Comanda ${comanda.numero} fechada — pagamento registrado`)
          onOpenChange(false)
        },
        onError: () => {},
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Receber pagamento</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3.5">
          <div className="flex items-baseline justify-between rounded-lg border border-border bg-surface-2 px-3.5 py-3">
            <span className="text-[13px] text-muted-foreground">Total da comanda</span>
            <span className="text-xl font-extrabold text-ink">{formatBRL(total)}</span>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-semibold text-muted-foreground">Adicionar forma</div>
            <div className="flex flex-wrap gap-2">
              {(['pix', 'dinheiro', 'cartao'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => addForma(f)}
                  disabled={restante <= 0.005}
                  className="rounded-lg border border-border px-3 py-1.5 text-[12.5px] font-semibold text-foreground/85 hover:border-gold hover:text-gold disabled:opacity-40"
                >
                  {FORMA_LABEL[f]}
                </button>
              ))}
              {creditosDisponiveis > 0 && (
                <button
                  type="button"
                  onClick={() => addForma('credito')}
                  disabled={restante <= 0.005 || creditosDisponiveis - creditoUsado <= 0.005}
                  className="rounded-lg border border-green/40 px-3 py-1.5 text-[12.5px] font-semibold text-green-soft hover:bg-green/8 disabled:opacity-40"
                >
                  Crédito ({formatBRL(round(creditosDisponiveis - creditoUsado))})
                </button>
              )}
            </div>
          </div>

          {linhas.length > 0 && (
            <div className="flex flex-col gap-2">
              {linhas.map((linha, i) => (
                <div key={i} className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-2 px-3 py-2">
                  <span className="w-20 flex-none text-[13px] font-semibold">{FORMA_LABEL[linha.forma]}</span>
                  <div className="flex flex-1 items-center gap-1 text-[13px]">
                    <span className="text-muted-foreground">R$</span>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={linha.valor}
                      onChange={(e) => setValor(i, Math.max(0, Number(e.target.value) || 0))}
                      className="h-8"
                    />
                  </div>
                  <button
                    aria-label={`Remover ${FORMA_LABEL[linha.forma]}`}
                    onClick={() => remover(i)}
                    className="rounded-md p-1 text-muted-foreground hover:bg-red/10 hover:text-red-soft"
                  >
                    <Trash2 className="size-4" strokeWidth={1.8} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div
            className={`flex items-baseline justify-between text-[13px] ${
              Math.abs(restante) < 0.005 ? 'text-green-soft' : restante < 0 ? 'text-red-soft' : 'text-muted-foreground'
            }`}
          >
            <span>{restante > 0.005 ? 'Falta' : restante < -0.005 ? 'Passou do total' : 'Pagamento completo'}</span>
            <span className="font-bold">{formatBRL(Math.abs(restante))}</span>
          </div>
          {creditoExcede && <p className="text-[12px] text-red-soft">Crédito acima do saldo disponível do cliente.</p>}
        </div>

        <DialogFooter className="mt-1">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={confirmar} disabled={!podeConfirmar || pagar.isPending}>
            Confirmar pagamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
