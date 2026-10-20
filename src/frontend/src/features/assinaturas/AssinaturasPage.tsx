import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard } from '@/components/shared/KpiCard'
import { Button } from '@/components/ui/button'
import { formatBRL } from '@/lib/format'
import { usePlanos } from '@/features/catalogo/api'
import { usePaymentSettings } from '@/features/configuracoes/api'
import { AvisoVendaPlanos } from './AvisoVendaPlanos'
import { useAssinantes, useDeletePlano, useUpdateAssinante, useUpdatePlano } from './api'
import { PlanoDialog } from './PlanoDialog'
import { PlanoRedeDialog } from './PlanoRedeDialog'
import { useUnidadesDaRede } from '@/features/rede/api'
import { useAuthStore } from '@/store/auth-store'
import type { PlanoAssinatura, StatusAssinante } from '@/types/domain'

const STATUS_STYLE: Record<StatusAssinante, string> = {
  ativo: 'bg-green/12 text-green-soft',
  inadimplente: 'bg-red/12 text-red-soft',
  cancelado: 'bg-surface-3 text-muted-2',
}

const STATUS_LABEL: Record<StatusAssinante, string> = {
  ativo: 'Ativo',
  inadimplente: 'Inadimplente',
  cancelado: 'Cancelado',
}

export function AssinaturasPage() {
  const { data: planos = [] } = usePlanos()
  const { data: assinantes = [] } = useAssinantes()
  const { data: pagamento } = usePaymentSettings()
  // Com plano ativo cadastrado, avisa por que ele não aparece para os clientes.
  const motivoVendaFechada = planos.some((p) => p.ativo !== false) ? pagamento?.planSales?.reason : null
  const atualizarAssinante = useUpdateAssinante()
  const atualizarPlano = useUpdatePlano()
  const excluirPlano = useDeletePlano()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [planoEditando, setPlanoEditando] = useState<PlanoAssinatura | undefined>(undefined)
  const [planoAExcluir, setPlanoAExcluir] = useState<PlanoAssinatura | null>(null)
  const [planoNaRede, setPlanoNaRede] = useState<PlanoAssinatura | null>(null)
  const planoNaRedeAcionador = useRef<HTMLButtonElement>(null)
  // Só o dono configura em quais unidades da rede o plano vale (o servidor confere de novo).
  const dono = useAuthStore((s) => s.admin?.perfil === 'dono')
  const { data: rede } = useUnidadesDaRede(dono)
  const emRede = dono && !!rede?.rede && rede.unidades.length > 1

  function alternarAtivo(p: PlanoAssinatura) {
    const ativar = p.ativo === false
    atualizarPlano.mutate(
      { id: p.id, patch: { ativo: ativar } },
      { onSuccess: () => toast.success(ativar ? `${p.nome} reativado` : `${p.nome} desativado — saiu do site`) },
    )
  }

  function excluir(p: PlanoAssinatura) {
    // Com assinantes ativos o backend recusa e o handler global mostra o motivo.
    excluirPlano.mutate(p.id, { onSuccess: () => toast.success(`${p.nome} excluído`) })
  }

  const ativos = assinantes.filter((a) => a.status === 'ativo')
  const inadimplentes = assinantes.filter((a) => a.status === 'inadimplente')
  const cancelados = assinantes.filter((a) => a.status === 'cancelado')
  const mrr = ativos.reduce((sum, a) => sum + (planos.find((p) => p.id === a.planoId)?.precoMensal ?? 0), 0)
  const churn = assinantes.length ? ((cancelados.length / assinantes.length) * 100).toFixed(1) : '0'

  function abrirNovo() {
    setPlanoEditando(undefined)
    setDialogOpen(true)
  }
  function abrirEditar(p: PlanoAssinatura) {
    setPlanoEditando(p)
    setDialogOpen(true)
  }

  function acao(assinanteId: string, status: StatusAssinante) {
    if (status === 'inadimplente') {
      toast.success('Cobrança reenviada por WhatsApp e e-mail')
    } else if (status === 'cancelado') {
      atualizarAssinante.mutate({ id: assinanteId, patch: { status: 'ativo' } }, { onSuccess: () => toast.success('Assinatura reativada') })
    } else {
      toast.success('Abrindo gerenciamento da assinatura…')
    }
  }

  return (
    <div>
      <PageHeader
        title="Assinaturas"
        subtitle="Receita recorrente do clube de assinantes"
        actions={<Button onClick={abrirNovo}>+ Novo plano</Button>}
      />

      {motivoVendaFechada && <AvisoVendaPlanos motivo={motivoVendaFechada} />}

      <div className="mb-3.5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="MRR" value={formatBRL(mrr)} valueTone="gold" />
        <KpiCard label="Assinantes ativos" value={String(ativos.length)} />
        <KpiCard label="Churn do mês" value={`${churn}%`} />
        <KpiCard label="Inadimplência" value={`${inadimplentes.length} assinantes`} deltaTone="negative" />
      </div>

      <div className="mb-3.5 grid grid-cols-1 gap-3 md:grid-cols-3">
        {planos.map((p) => (
          <div
            key={p.id}
            className={`rounded-xl border p-4.5 transition-opacity ${p.nome === 'Plano Clube' ? 'border-gold/45 bg-gold-soft' : 'border-border bg-surface-2'} ${p.ativo === false ? 'opacity-55' : ''}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-[15px] font-bold text-ink-gold">{p.nome}</div>
                {p.ativo === false && (
                  <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[10px] font-bold tracking-wide text-muted-2">
                    DESATIVADO
                  </span>
                )}
              </div>
              <button
                onClick={() => abrirEditar(p)}
                className="rounded-md border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-gold hover:text-gold"
              >
                Editar
              </button>
            </div>
            <div className="my-2">
              <span className="text-2xl font-extrabold text-ink">{formatBRL(p.precoMensal)}</span>
              <span className="text-xs text-muted-foreground">/mês</span>
            </div>
            <div className="min-h-10 text-[12.5px] leading-relaxed text-foreground/80">
              {p.servicosIncluidos
                .map((i) => (i.quantidade === 'ilimitado' ? `${i.servicoNome} ilimitado` : `${i.quantidade}× ${i.servicoNome}`))
                .join(' · ')}
              {p.beneficiosExtras && ` · ${p.beneficiosExtras}`}
            </div>
            <div className="mt-3 flex justify-between border-t border-border pt-2.5 text-xs">
              <span className="text-muted-foreground">Assinantes ativos</span>
              <span className="font-bold text-gold">{p.assinantesAtivos}</span>
            </div>
            <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
              {emRede && (
                <button
                  type="button"
                  onClick={(event) => {
                    planoNaRedeAcionador.current = event.currentTarget
                    setPlanoNaRede(p)
                  }}
                  aria-label={`Unidades da rede do ${p.nome}`}
                  className="rounded-md border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-gold hover:text-gold"
                >
                  Unidades da rede
                </button>
              )}
              <button
                type="button"
                onClick={() => alternarAtivo(p)}
                disabled={atualizarPlano.isPending}
                className="rounded-md border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-gold hover:text-gold"
              >
                {p.ativo === false ? 'Reativar' : 'Desativar'}
              </button>
              <button
                type="button"
                onClick={() => setPlanoAExcluir(p)}
                aria-label={`Excluir ${p.nome}`}
                className="rounded-md border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-red hover:text-red-soft"
              >
                Excluir
              </button>
            </div>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={!!planoAExcluir}
        onOpenChange={(aberto) => {
          if (!aberto) setPlanoAExcluir(null)
        }}
        title={`Excluir "${planoAExcluir?.nome ?? ''}"?`}
        description={
          planoAExcluir && planoAExcluir.assinantesAtivos > 0
            ? `Este plano tem ${planoAExcluir.assinantesAtivos} assinante(s) ativo(s) e não pode ser excluído agora. Use "Desativar" para tirá-lo do site; exclua quando não houver mais assinantes.`
            : 'O plano sai do site e do painel. As assinaturas antigas continuam no histórico normalmente.'
        }
        confirmLabel="Excluir plano"
        onConfirm={() => planoAExcluir && excluir(planoAExcluir)}
      />

      <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
        <div className="border-b border-border px-4 py-3 text-[13.5px] font-semibold">Assinantes</div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-surface-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
              <th className="px-4 py-2.5 text-left">Cliente</th>
              <th className="px-4 py-2.5 text-left">Plano</th>
              <th className="px-4 py-2.5 text-left">Status</th>
              <th className="px-4 py-2.5 text-left">Uso no ciclo</th>
              <th className="px-4 py-2.5 text-left">Próx. cobrança</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {assinantes.map((a) => (
              <tr key={a.id} className="border-b border-border/60 last:border-0 hover:bg-highlight-soft">
                <td className="px-4 py-3 font-semibold">{a.clienteNome}</td>
                <td className="px-4 py-3 text-foreground/85">{a.planoNome}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[a.status]}`}>
                    {STATUS_LABEL[a.status]}
                  </span>
                </td>
                <td className="px-4 py-3 text-[12.5px] text-muted-foreground">{a.usoCicloLabel}</td>
                <td className="px-4 py-3 text-muted-foreground">{a.proximaCobranca}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => acao(a.id, a.status)}
                    className={`text-xs font-semibold ${a.status === 'inadimplente' ? 'text-red-soft' : 'text-muted-foreground hover:text-gold'}`}
                  >
                    {a.status === 'inadimplente' ? 'Reenviar cobrança' : a.status === 'cancelado' ? 'Reativar' : 'Gerenciar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <PlanoDialog open={dialogOpen} onOpenChange={setDialogOpen} plano={planoEditando} />
      <PlanoRedeDialog
        open={!!planoNaRede}
        onOpenChange={(aberto) => {
          if (!aberto) setPlanoNaRede(null)
        }}
        plano={planoNaRede}
        returnFocusRef={planoNaRedeAcionador}
      />
    </div>
  )
}
