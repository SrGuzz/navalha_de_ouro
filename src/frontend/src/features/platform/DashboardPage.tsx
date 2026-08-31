import { useQuery } from '@tanstack/react-query'
import { getDashboard } from './api'
import { PageHeader, StatCard, Money } from './components'
import { QueryError } from '@/components/shared/QueryError'

export function PlatformDashboardPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['platform', 'dashboard'], queryFn: getDashboard })

  return (
    <div>
      <PageHeader title="Visão geral" subtitle="Indicadores da plataforma" />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Tenants" value={data.tenants.total} hint={`${data.tenants.ativos} ativos`} />
            <StatCard label="Trials" value={data.subscriptions.trialing} />
            <StatCard label="Assinaturas ativas" value={data.subscriptions.active} />
            <StatCard label="MRR" value={<Money value={data.mrr} />} hint="receita recorrente estimada" />
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Past due" value={data.subscriptions.pastDue} />
            <StatCard label="Suspensos" value={data.subscriptions.suspended} />
            <StatCard label="Faturas pendentes" value={data.invoices.pending} />
            <StatCard label="Faturas pagas" value={data.invoices.paid} />
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Tenants inativos" value={data.tenants.inativos} />
            <StatCard label="Tenants suspensos" value={data.tenants.suspensos} />
            <StatCard label="Tenants cancelados" value={data.tenants.cancelados} />
            <StatCard label="Planos" value={data.saasPlans} />
          </div>
        </div>
      )}
    </div>
  )
}
