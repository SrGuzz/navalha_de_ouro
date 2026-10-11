import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { useNavigate } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard } from '@/components/shared/KpiCard'
import { QueryError } from '@/components/shared/QueryError'
import { StatusPill, contaComoAtendimento } from '@/components/shared/StatusPill'
import { useAgendamentos } from '@/features/agenda/api'
import { useBarbeiros } from '@/features/catalogo/api'
import { formatBRL, formatDateLong, formatMinutesToTime } from '@/lib/format'
import { useDashboard, type DashboardData } from './api'

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function pct(v: number): string {
  return `${String(v).replace('.', ',')}%`
}

type Kpi = { label: string; value: string; delta?: string; tone?: 'positive' | 'neutral' | 'negative'; gold?: boolean }

/** Cartões do topo a partir dos números do servidor; sem dado, diz que não há. */
function montarKpis(k: DashboardData['kpis']): Kpi[] {
  const variacao =
    k.faturamentoMesAnterior > 0 ? Math.round(((k.faturamentoMes - k.faturamentoMesAnterior) / k.faturamentoMesAnterior) * 100) : null
  const noShowDelta =
    k.taxaNoShow30d != null && k.taxaNoShowAnterior != null ? Math.round((k.taxaNoShow30d - k.taxaNoShowAnterior) * 10) / 10 : null

  return [
    {
      label: 'Faturamento do mês',
      value: formatBRL(k.faturamentoMes),
      delta:
        variacao == null
          ? 'sem base no mês anterior'
          : `${variacao > 0 ? '↑' : variacao < 0 ? '↓' : '→'} ${Math.abs(variacao)}% vs. mesmo período do mês anterior`,
      tone: variacao == null || variacao === 0 ? 'neutral' : variacao > 0 ? 'positive' : 'negative',
    },
    {
      label: 'MRR (assinaturas)',
      value: formatBRL(k.mrr),
      delta: `${k.assinantesAtivos} assinante(s) · ${k.novosAssinantesMes} novo(s) no mês`,
      tone: k.novosAssinantesMes > 0 ? 'positive' : 'neutral',
      gold: true,
    },
    { label: 'Agendamentos hoje', value: String(k.agendamentosHoje), delta: `${k.concluidosHoje} concluído(s)` },
    {
      label: 'Ocupação da agenda hoje',
      value: k.ocupacaoHoje == null ? '—' : pct(k.ocupacaoHoje),
      delta: k.ocupacaoHoje == null ? 'barbearia fechada hoje' : 'minutos marcados ÷ expediente',
    },
    {
      label: 'No-show (30 dias)',
      value: k.taxaNoShow30d == null ? '—' : pct(k.taxaNoShow30d),
      delta:
        noShowDelta == null
          ? 'sem atendimentos no período'
          : `${noShowDelta > 0 ? '↑' : noShowDelta < 0 ? '↓' : '→'} ${String(Math.abs(noShowDelta)).replace('.', ',')} p.p. vs. 30 dias anteriores`,
      // Mais falta é pior: subir é negativo.
      tone: noShowDelta == null || noShowDelta === 0 ? 'neutral' : noShowDelta > 0 ? 'negative' : 'positive',
    },
    { label: 'Ticket médio (mês)', value: k.ticketMedio == null ? '—' : formatBRL(k.ticketMedio), delta: 'por comanda paga no caixa' },
  ]
}

const COR_ALERTA: Record<DashboardData['alertas'][number]['tipo'], string> = {
  critico: 'bg-red',
  atencao: 'bg-amber',
  info: 'bg-blue',
}

export function DashboardPage() {
  const navigate = useNavigate()
  // Data local (UTC viraria o dia seguinte depois das 21h).
  const hoje = format(new Date(), 'yyyy-MM-dd')
  const { data: agendamentos = [] } = useAgendamentos(hoje)
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: painel, isLoading, isError, error, refetch } = useDashboard()

  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()
  const proximos = agendamentos
    .filter((a) => contaComoAtendimento(a.status) && a.inicioMin >= nowMin - 60)
    .sort((a, b) => a.inicioMin - b.inicioMin)
    .slice(0, 5)

  function barbeiroNome(id: string) {
    return barbeiros.find((b) => b.id === id)?.nome.split(' ')[0] ?? '—'
  }

  const serie = painel?.serie ?? []
  const marcos = serie.length > 0 ? [0, 10, 20, serie.length - 1].map((i) => serie[Math.min(i, serie.length - 1)]) : []
  const maiorServico = Math.max(1, ...(painel?.topServicos ?? []).map((s) => s.qtd))
  const semReceita = serie.every((p) => p.avulso === 0 && p.assinaturas === 0)

  return (
    <div>
      <PageHeader title="Dashboard" subtitle={`${capitalize(formatDateLong(new Date()))} — visão geral da unidade`} />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {isLoading || !painel
            ? Array.from({ length: 6 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl border border-border bg-surface-2" />)
            : montarKpis(painel.kpis).map((k) => (
                <KpiCard key={k.label} label={k.label} value={k.value} delta={k.delta} deltaTone={k.tone} valueTone={k.gold ? 'gold' : 'default'} />
              ))}
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1.6fr_1fr]">
        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-1.5 flex items-center justify-between">
            <div className="text-sm font-semibold">Faturamento — últimos 30 dias</div>
            <div className="flex gap-4 text-[11.5px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-2.5 rounded bg-gold" /> Avulso
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-2.5 rounded bg-blue" /> Assinaturas
              </span>
            </div>
          </div>
          {painel && semReceita ? (
            <div className="flex h-47.5 items-center justify-center text-center text-[13px] text-muted-foreground">
              Nenhum pagamento registrado nos últimos 30 dias.
              <br />
              Os valores aparecem aqui quando o caixa recebe ou uma assinatura é paga.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={190}>
              <LineChart data={serie} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="data" hide />
                <Tooltip
                  contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', color: 'var(--popover-foreground)', borderRadius: 8, fontSize: 12 }}
                  labelFormatter={(label) => (typeof label === 'string' ? format(parseISO(label), "d 'de' MMM", { locale: ptBR }) : '')}
                  formatter={(value, name) => [formatBRL(Number(value)), name === 'avulso' ? 'Avulso' : 'Assinaturas']}
                />
                <Line type="monotone" dataKey="avulso" stroke="var(--gold)" strokeWidth={2.2} dot={false} />
                <Line type="monotone" dataKey="assinaturas" stroke="var(--blue)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
          <div className="mt-1 flex justify-between text-[10.5px] text-faint">
            {marcos.map((p, i) => (
              <span key={`${p.data}-${i}`}>{format(parseISO(p.data), 'd MMM', { locale: ptBR })}</span>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-3.5 text-sm font-semibold">Serviços mais feitos — 30 dias</div>
          {painel && painel.topServicos.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">Nenhum atendimento concluído nos últimos 30 dias.</div>
          ) : (
            <div className="flex flex-col gap-3">
              {(painel?.topServicos ?? []).map((s) => (
                <div key={s.nome}>
                  <div className="mb-1 flex justify-between text-[12.5px]">
                    <span className="text-foreground/90">{s.nome}</span>
                    <span className="text-muted-foreground tabular-nums">{s.qtd}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded bg-surface-3">
                    <div className="h-full rounded bg-gold" style={{ width: `${Math.round((s.qtd / maiorServico) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1.6fr_1fr]">
        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Próximos atendimentos de hoje</div>
            <button onClick={() => navigate('/admin/agenda')} className="text-xs text-gold hover:underline">
              Abrir agenda →
            </button>
          </div>
          <div className="flex flex-col">
            {proximos.length === 0 && (
              <div className="py-6 text-center text-sm text-muted-foreground">Nenhum atendimento pendente hoje.</div>
            )}
            {proximos.map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-[52px_1.4fr_1fr_1fr_auto] items-center gap-2.5 rounded-md border-t border-border/60 px-2 py-2.5 hover:bg-highlight-soft"
              >
                <div className="text-[13px] font-bold text-foreground/90">{formatMinutesToTime(p.inicioMin)}</div>
                <div className="text-[13px]">
                  {p.clienteNome}{' '}
                  {p.assinante && <span className="text-[11px] text-gold">⭐ Assinante</span>}
                  {!p.assinante && p.pago && <span className="text-[11px] text-gold">💳 Pago</span>}
                </div>
                <div className="text-[12.5px] text-muted-foreground">{p.servicoNome}</div>
                <div className="text-[12.5px] text-muted-foreground">{barbeiroNome(p.barbeiroId)}</div>
                <StatusPill status={p.status} />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface-2 p-5">
          <div className="mb-3 text-sm font-semibold">Alertas</div>
          <div className="flex flex-col gap-2.5">
            {painel && painel.alertas.length === 0 && (
              <div className="py-6 text-center text-sm text-muted-foreground">Nenhum alerta agora.</div>
            )}
            {(painel?.alertas ?? []).map((a) => (
              <button
                key={a.titulo}
                onClick={() => navigate(a.path)}
                className="flex items-start gap-2.5 rounded-lg border border-border p-3 text-left hover:border-line-strong hover:bg-surface-3"
              >
                <span className={`mt-1.5 size-2 flex-none rounded-full ${COR_ALERTA[a.tipo]}`} />
                <div className="flex-1">
                  <div className="text-[13px] font-semibold">{a.titulo}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{a.descricao}</div>
                </div>
                <span className="text-muted-2">→</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
