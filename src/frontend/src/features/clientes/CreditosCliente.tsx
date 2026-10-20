import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { lerValor } from '@/features/despesas/categorias'
import { formatBRL, formatDateShort } from '@/lib/format'
import { mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import type { Cliente } from '@/types/domain'
import { useAjustarCreditos, useHistoricoCreditos } from './api'

/**
 * Ajuste manual de créditos (dono e gerente): adicionar ou remover com motivo.
 * O servidor recusa deixar o saldo negativo e registra cada ajuste.
 */
export function CreditosCliente({ cliente }: { cliente: Cliente }) {
  const [aberto, setAberto] = useState(false)
  const [operacao, setOperacao] = useState<'adicionar' | 'remover'>('adicionar')
  const [valorTexto, setValorTexto] = useState('')
  const [motivo, setMotivo] = useState('')
  const historico = useHistoricoCreditos(cliente.id, aberto)
  const ajustar = useAjustarCreditos(cliente.id)

  const valor = lerValor(valorTexto)
  const valorValido = Number.isFinite(valor) && valor > 0
  const saldoDepois = valorValido ? (operacao === 'adicionar' ? cliente.creditos + valor : cliente.creditos - valor) : null
  const negativo = saldoDepois !== null && saldoDepois < -0.005
  const podeSalvar = valorValido && !negativo && motivo.trim().length >= 3 && !ajustar.isPending

  function abrir() {
    setOperacao('adicionar')
    setValorTexto('')
    setMotivo('')
    ajustar.reset()
    setAberto(true)
  }

  function salvar() {
    if (!podeSalvar) return
    ajustar.mutate(
      { operacao, valor: Math.round(valor * 100) / 100, motivo: motivo.trim() },
      {
        onSuccess: () => {
          toast.success(operacao === 'adicionar' ? 'Crédito adicionado.' : 'Crédito removido.')
          setValorTexto('')
          setMotivo('')
        },
      },
    )
  }

  return (
    <>
      <Button size="sm" variant="outline" className="mt-3 w-full" onClick={abrir}>
        Ajustar créditos
      </Button>

      <Dialog open={aberto} onOpenChange={(v) => !ajustar.isPending && setAberto(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Créditos de {cliente.nome}</DialogTitle>
            <DialogDescription>
              Saldo atual: <b className="text-green-soft">{formatBRL(cliente.creditos)}</b>. O crédito é usado no Caixa, ao fechar a comanda.
            </DialogDescription>
          </DialogHeader>

          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="sr-only">Tipo de ajuste</legend>
            {(
              [
                ['adicionar', 'Adicionar', Plus],
                ['remover', 'Remover', Minus],
              ] as const
            ).map(([id, rotulo, Icone]) => (
              <label
                key={id}
                className={cn(
                  'flex cursor-pointer items-center justify-center gap-2 rounded-lg border p-2.5 text-[13px] font-semibold',
                  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold',
                  operacao === id ? 'border-gold bg-gold-soft text-ink-gold' : 'border-border hover:border-gold',
                )}
              >
                <input type="radio" name="operacao-credito" className="sr-only" checked={operacao === id} onChange={() => setOperacao(id)} />
                <Icone className="size-4" aria-hidden />
                {rotulo}
              </label>
            ))}
          </fieldset>

          <div>
            <Label htmlFor="credito-valor" className="mb-1 text-xs">Valor (R$)</Label>
            <Input
              id="credito-valor"
              inputMode="decimal"
              placeholder="0,00"
              value={valorTexto}
              onChange={(e) => setValorTexto(e.target.value)}
            />
            {saldoDepois !== null && (
              <p className={cn('mt-1 text-[12px]', negativo ? 'text-red-soft' : 'text-muted-foreground')}>
                {negativo ? 'O saldo não pode ficar negativo.' : `Saldo depois do ajuste: ${formatBRL(saldoDepois)}`}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="credito-motivo" className="mb-1 text-xs">Motivo (fica no histórico)</Label>
            <Textarea
              id="credito-motivo"
              rows={2}
              maxLength={200}
              placeholder="Ex.: cortesia pelo atraso, pagamento antecipado…"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>

          {ajustar.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(ajustar.error)}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)} disabled={ajustar.isPending}>Fechar</Button>
            <Button onClick={salvar} disabled={!podeSalvar} aria-busy={ajustar.isPending || undefined}>
              {operacao === 'adicionar' ? 'Adicionar crédito' : 'Remover crédito'}
            </Button>
          </DialogFooter>

          <section aria-labelledby="historico-creditos" className="border-t border-border pt-3">
            <h3 id="historico-creditos" className="mb-2 text-[12px] font-semibold text-muted-foreground uppercase">Últimos ajustes</h3>
            {historico.isLoading ? (
              <p className="text-[12px] text-muted-foreground">Carregando…</p>
            ) : (historico.data ?? []).length === 0 ? (
              <p className="text-[12px] text-muted-foreground">Nenhum ajuste manual ainda.</p>
            ) : (
              <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto text-[12.5px]">
                {historico.data!.map((h, i) => (
                  <li key={i} className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block break-words text-ink">{h.motivo ?? '—'}</span>
                      <span className="text-[11px] text-muted-2">
                        {h.em ? formatDateShort(new Date(h.em)) : ''}
                        {h.por ? ` · ${h.por}` : ''}
                      </span>
                    </span>
                    <span className={cn('flex-none font-semibold whitespace-nowrap', h.operacao === 'remover' ? 'text-red-soft' : 'text-green-soft')}>
                      {h.operacao === 'remover' ? '−' : '+'}
                      {formatBRL(h.valor)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DialogContent>
      </Dialog>
    </>
  )
}
