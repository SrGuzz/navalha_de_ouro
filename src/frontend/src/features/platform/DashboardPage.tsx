import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getDashboardSeries, type DashboardSeries, type Granularidade } from './api'
import { PageHeader, Money } from './components'
import { ChartCard, GraficoBarras, GraficoCategorias, GraficoLinha, type Serie } from './charts'
import { COR } from './chartColors'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'

const brl = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(n)
const brlCentavos = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n)
const inteiro = (n: number) => new Intl.NumberFormat('pt-BR').format(n)
const soma = (v: number[]) => v.reduce((a, b) => a + b, 0)

/** Junta os buckets e as séries pedidas em pontos para o Recharts. */
function pontos(d: DashboardSeries, chaves: (keyof DashboardSeries['series'])[]) {
  return d.buckets.map((b, i) => {
    const p: Record<string, string | number | null> = { label: b.label }
    for (const c of chaves) p[c] = d.series[c][i]
    return p
  })
}

function dataBR(iso: string) {
  const [a, m, dia] = iso.slice(0, 10).split('-')
  return `${dia}/${m}/${a}`
}

export function PlatformDashboardPage() {
  const [granularidade, setGranularidade] = useState<Granularidade>('dia')
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'dashboard', 'series', granularidade],
    queryFn: () => getDashboardSeries(granularidade),
  })

  const seletor = (
    <div className="flex rounded-lg border border-border bg-surface-1 p-1" role="group" aria-label="Agrupar por">
      {(['dia', 'mes'] as const).map((g) => (
        <button
          key={g}
          type="button"
          onClick={() => setGranularidade(g)}
          aria-pressed={granularidade === g}
          className={cn(
            'rounded-md px-3.5 py-1.5 text-[12.5px] font-semibold',
            granularidade === g ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {g === 'dia' ? 'Por dia' : 'Por mês'}
        </button>
      ))}
    </div>
  )

  const periodo = granularidade === 'dia' ? 'nos últimos 30 dias' : 'nos últimos 12 meses'

  return (
    <div>
      <PageHeader title="Visão geral" subtitle={`Indicadores da plataforma ${periodo}`} action={seletor} />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : (
        <Painel d={data} periodo={periodo} />
      )}
    </div>
  )
}

function Painel({ d, periodo }: { d: DashboardSeries; periodo: string }) {
  const { atual, series } = d
  // Indicadores de estado só têm histórico a partir da primeira foto diária.
  const notaEstado = d.historicoDesde
    ? `Histórico registrado desde ${dataBR(d.historicoDesde)}; antes disso não há dado (o período atual é sempre ao vivo).`
    : 'O histórico começa a ser registrado hoje; o período atual é sempre ao vivo.'

  const S = {
    tenantsTotal: [{ chave: 'tenantsTotal', rotulo: 'Tenants', cor: COR.marca }],
    tenantsNovos: [{ chave: 'tenantsNovos', rotulo: 'Novos tenants', cor: COR.marca }],
    mrr: [{ chave: 'mrr', rotulo: 'MRR', cor: COR.marca }],
    assinaturas: [
      { chave: 'assinaturasAtivas', rotulo: 'Ativas', cor: COR.verde },
      { chave: 'trials', rotulo: 'Em trial', cor: COR.azul },
    ],
    entradas: [
      { chave: 'trialsIniciados', rotulo: 'Trials iniciados', cor: COR.azul },
      { chave: 'cancelamentos', rotulo: 'Cancelamentos', cor: COR.laranja },
    ],
    inadimplencia: [
      { chave: 'pastDue', rotulo: 'Em atraso (past due)', cor: COR.laranja },
      { chave: 'suspensas', rotulo: 'Suspensas', cor: COR.violeta },
    ],
    faturas: [
      { chave: 'faturasEmitidas', rotulo: 'Emitidas', cor: COR.azul },
      { chave: 'faturasPagas', rotulo: 'Pagas', cor: COR.verde },
    ],
    statusTenants: [
      { chave: 'tenantsAtivos', rotulo: 'Ativos', cor: COR.verde },
      { chave: 'tenantsInativos', rotulo: 'Inativos', cor: COR.azul },
      { chave: 'tenantsSuspensos', rotulo: 'Suspensos', cor: COR.laranja },
      { chave: 'tenantsCancelados', rotulo: 'Cancelados', cor: COR.violeta },
    ],
  } satisfies Record<string, Serie[]>

  const dados = (s: Serie[]) => pontos(d, s.map((x) => x.chave) as (keyof DashboardSeries['series'])[])
  const porPlanoSerie: Serie = { chave: 'assinaturas', rotulo: 'Assinaturas vigentes', cor: COR.marca }
  const porPlano = d.porPlano.map((p) => ({ label: p.plano, assinaturas: p.assinaturas }))

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <ChartCard titulo="Tenants" valor={inteiro(atual.tenants.total)} detalhe={`${atual.tenants.ativos} ativos`} series={S.tenantsTotal} dados={dados(S.tenantsTotal)} formato={inteiro}>
        <GraficoLinha dados={dados(S.tenantsTotal)} series={S.tenantsTotal} formato={inteiro} />
      </ChartCard>

      <ChartCard titulo="Novos tenants" valor={inteiro(soma(series.tenantsNovos))} detalhe={periodo} series={S.tenantsNovos} dados={dados(S.tenantsNovos)} formato={inteiro}>
        <GraficoBarras dados={dados(S.tenantsNovos)} series={S.tenantsNovos} formato={inteiro} />
      </ChartCard>

      <ChartCard titulo="MRR" valor={<Money value={atual.mrr} />} detalhe="receita recorrente estimada" nota={notaEstado} series={S.mrr} dados={dados(S.mrr)} formato={brlCentavos}>
        <GraficoLinha dados={dados(S.mrr)} series={S.mrr} formato={brl} inteiro={false} area />
      </ChartCard>

      <ChartCard titulo="Assinaturas" valor={inteiro(atual.subscriptions.active)} detalhe={`ativas · ${atual.subscriptions.trialing} em trial`} nota={notaEstado} series={S.assinaturas} dados={dados(S.assinaturas)} formato={inteiro}>
        <GraficoLinha dados={dados(S.assinaturas)} series={S.assinaturas} formato={inteiro} />
      </ChartCard>

      <ChartCard titulo="Trials e cancelamentos" valor={inteiro(soma(series.trialsIniciados))} detalhe={`trials iniciados · ${soma(series.cancelamentos)} cancelamentos ${periodo}`} series={S.entradas} dados={dados(S.entradas)} formato={inteiro}>
        <GraficoBarras dados={dados(S.entradas)} series={S.entradas} formato={inteiro} />
      </ChartCard>

      <ChartCard titulo="Inadimplência" valor={inteiro(atual.subscriptions.pastDue)} detalhe={`em atraso · ${atual.subscriptions.suspended} suspensas`} nota={notaEstado} series={S.inadimplencia} dados={dados(S.inadimplencia)} formato={inteiro}>
        <GraficoLinha dados={dados(S.inadimplencia)} series={S.inadimplencia} formato={inteiro} />
      </ChartCard>

      <ChartCard titulo="Faturas" valor={<Money value={soma(series.faturasPagas)} />} detalhe={`recebido ${periodo} · ${atual.invoices.pending} pendentes · ${atual.invoices.paid} pagas no total`} series={S.faturas} dados={dados(S.faturas)} formato={brlCentavos}>
        <GraficoBarras dados={dados(S.faturas)} series={S.faturas} formato={brl} inteiro={false} />
      </ChartCard>

      <ChartCard titulo="Tenants por status" valor={inteiro(atual.tenants.total)} detalhe={`${atual.tenants.inativos} inativos · ${atual.tenants.suspensos} suspensos · ${atual.tenants.cancelados} cancelados`} nota={notaEstado} series={S.statusTenants} dados={dados(S.statusTenants)} formato={inteiro}>
        <GraficoBarras dados={dados(S.statusTenants)} series={S.statusTenants} formato={inteiro} empilhado />
      </ChartCard>

      <ChartCard titulo="Assinaturas por plano" valor={`${atual.saasPlans} ${atual.saasPlans === 1 ? 'plano' : 'planos'}`} detalhe="assinaturas vigentes (trial, ativa ou em atraso) hoje" series={[porPlanoSerie]} dados={porPlano} formato={inteiro} className="lg:col-span-2">
        <GraficoCategorias dados={porPlano} serie={porPlanoSerie} formato={inteiro} />
      </ChartCard>
    </div>
  )
}
