import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Info, Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { QueryError } from '@/components/shared/QueryError'
import { mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { franquiaWhatsapp, limiteClientes, RECURSOS_DO_PLANO } from '@/features/landing/content'
import { useBillingPlans, useCancelScheduledPlan, useChangePlan, type PlanOption } from './api'
import { formatarData, formatarValor } from './rotulos'

function preco(p: PlanOption): string {
  const periodo = p.billingInterval === 'yearly' ? 'ano' : 'mês'
  // Plano atual com valor combinado: mostra o que a barbearia paga (igual ao card Assinatura).
  if (p.current && p.chargedPrice) return `${formatarValor(p.chargedPrice)}/${periodo} · valor combinado`
  if (p.priceOnRequest || p.preco === null) return 'Sob consulta'
  if (Number(p.preco) <= 0) return 'Grátis'
  return `${formatarValor(p.preco)}/${periodo}`
}

function limites(p: PlanOption): string {
  return [
    p.maxBarbers === null ? 'Profissionais ilimitados' : `Até ${p.maxBarbers} profissionais`,
    p.maxUsers === null ? 'acessos ilimitados' : `${p.maxUsers} acessos ao painel`,
    limiteClientes(p.maxClients),
    franquiaWhatsapp(p.maxWhatsappMessages),
  ]
    .filter(Boolean)
    .join(' · ')
}

const recurso = (chave: string) => RECURSOS_DO_PLANO[chave] ?? chave

/**
 * Troca do plano da plataforma pelo dono. Tudo o que aparece aqui (efeito na
 * cobrança, recursos perdidos, bloqueios) vem do servidor, calculado com o uso
 * atual da barbearia; a tela só escolhe e confirma.
 */
export function TrocarPlanoDialog({
  open,
  onOpenChange,
  onCompletarDados,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCompletarDados: () => void
}) {
  const { data, isLoading, error, refetch } = useBillingPlans(open)
  const trocar = useChangePlan()
  const cancelarTroca = useCancelScheduledPlan()
  const enviando = useRef(false)
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [erroGeral, setErroGeral] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setEscolhido(null)
      setErroGeral(null)
    }
  }, [open])

  const plano = data?.plans.find((p) => p.id === escolhido) ?? null
  const pendente = trocar.isPending || cancelarTroca.isPending
  const podeTrocar = !!plano && !plano.current && plano.blockers.length === 0 && !data?.blocked && !pendente

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!plano || !podeTrocar || enviando.current) return
    enviando.current = true
    setErroGeral(null)
    trocar.mutate(plano.id, {
      onSuccess: (r) => {
        toast.success(r.message, { description: r.effect })
        onOpenChange(false)
      },
      onError: (err) => {
        setErroGeral(mensagemErro(err))
        void refetch()
      },
      onSettled: () => {
        enviando.current = false
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !pendente && onOpenChange(v)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Trocar plano</DialogTitle>
          <DialogDescription>Sem multa nem pró-rata. Antes de confirmar, mostramos como fica a cobrança.</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" /> Carregando planos…
          </div>
        ) : error || !data ? (
          <QueryError error={error} onRetry={() => void refetch()} />
        ) : (
          <form noValidate onSubmit={enviar} className="flex flex-col gap-4" aria-busy={pendente || undefined}>
            {data.scheduled && (
              <div role="status" className="flex flex-col gap-2 rounded-xl border border-gold/40 bg-gold/5 p-3 text-[13px] text-foreground/90">
                <span>
                  Troca para o plano <b className="text-ink">{data.scheduled.nome}</b> agendada para {formatarData(data.scheduled.effectiveAt)}.
                  Para escolher outro plano, cancele o agendamento.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start"
                  disabled={pendente}
                  onClick={() =>
                    cancelarTroca.mutate(undefined, {
                      onSuccess: () => toast.success('Troca cancelada: você continua no plano atual.'),
                      onError: (err) => setErroGeral(mensagemErro(err)),
                    })
                  }
                >
                  Cancelar troca agendada
                </Button>
              </div>
            )}

            {data.blocked && (
              <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-gold/40 bg-gold/5 p-3 text-[13px] text-foreground/90">
                <AlertTriangle className="mt-0.5 size-4 flex-none text-gold" />
                {data.blocked.message}
              </div>
            )}

            <div role="radiogroup" aria-label="Planos" className="grid gap-2">
              {data.plans.map((p) => {
                const ativo = escolhido === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={ativo}
                    disabled={pendente || p.current || !!data.blocked}
                    onClick={() => {
                      setEscolhido(p.id)
                      setErroGeral(null)
                    }}
                    className={cn(
                      'rounded-xl border p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed',
                      ativo ? 'border-gold bg-gold/5' : 'border-border hover:border-foreground/30',
                      p.current && 'border-gold/40 bg-gold/[0.03]',
                    )}
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[14px] font-semibold text-ink">
                        {p.nome}
                        {p.current && <span className="ml-2 text-[11px] font-normal text-gold">plano atual</span>}
                      </span>
                      <span className="text-[13px] font-semibold text-ink">{preco(p)}</span>
                    </span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">{limites(p)}</span>
                    {p.features.length > 0 && (
                      <span className="mt-1 block text-[12px] text-muted-2">{p.features.map(recurso).join(' · ')}</span>
                    )}
                  </button>
                )
              })}
            </div>

            {plano && !plano.current && (
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-1 p-3 text-[12.5px]" aria-live="polite">
                {plano.blockers.length > 0 ? (
                  <div role="alert" className="flex flex-col gap-1.5 text-foreground/90">
                    {plano.blockers.map((b) => (
                      <p key={b.message} className="flex items-start gap-2">
                        <AlertTriangle className="mt-px size-3.5 flex-none text-gold" />
                        {b.message}
                      </p>
                    ))}
                    {plano.blockers.some((b) => b.code === 'missing_billing_data') && (
                      <Button type="button" size="sm" variant="outline" className="self-start" onClick={onCompletarDados}>
                        Completar dados de cobrança
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    <p className="flex items-start gap-2 text-ink">
                      <Info className="mt-px size-3.5 flex-none text-gold" />
                      {plano.effect}
                    </p>
                    {plano.losses.length > 0 && (
                      <p className="text-muted-foreground">
                        Você deixa de ter: <span className="text-ink">{plano.losses.map(recurso).join(', ')}</span>.
                      </p>
                    )}
                    {plano.notices.map((n) => (
                      <p key={n} className="text-muted-foreground">
                        {n}
                      </p>
                    ))}
                  </>
                )}
              </div>
            )}

            {erroGeral && (
              <p role="alert" className="rounded-lg border border-red/40 bg-red/5 px-3 py-2 text-[13px] text-red-soft">
                {erroGeral}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pendente}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!podeTrocar} aria-busy={pendente || undefined} className="bg-gold text-primary-foreground hover:bg-gold-hover">
                {pendente && <Loader2 className="size-4 animate-spin" />}
                {pendente
                  ? 'Trocando…'
                  : plano && !plano.current
                    ? `${plano.schedules ? 'Agendar troca para' : 'Trocar para'} ${plano.nome}`
                    : 'Escolha um plano'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
