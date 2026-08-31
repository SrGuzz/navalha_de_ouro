import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { listSubscriptions } from './api'
import { PageHeader, StatusBadge, Pagination, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'

export function SubscriptionsPage() {
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const params: Record<string, string | number> = { page, perPage: 20 }
  if (status !== 'all') params.status = status

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'subs', params],
    queryFn: () => listSubscriptions(params),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader title="Assinaturas SaaS" subtitle="Assinaturas dos tenants na plataforma" />

      <div className="mb-4">
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            <SelectItem value="trialing">Trial</SelectItem>
            <SelectItem value="active">Ativa</SelectItem>
            <SelectItem value="past_due">Vencida</SelectItem>
            <SelectItem value="suspended">Suspensa</SelectItem>
            <SelectItem value="canceled">Cancelada</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.data.length === 0 ? (
        <EmptyState>Nenhuma assinatura encontrada.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead><TableHead>Plano</TableHead><TableHead>Status</TableHead>
                  <TableHead>Trial até</TableHead><TableHead>Período até</TableHead><TableHead>Grace até</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium text-ink">{s.tenantNome ?? s.tenantId}</TableCell>
                    <TableCell className="text-muted-foreground">{s.planoNome ?? '—'}</TableCell>
                    <TableCell><StatusBadge status={s.status} /></TableCell>
                    <TableCell className="text-muted-foreground">{s.trialEndsAt ? formatDateShort(new Date(s.trialEndsAt)) : '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{s.currentPeriodEnd ? formatDateShort(new Date(s.currentPeriodEnd)) : '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{s.gracePeriodEndsAt ? formatDateShort(new Date(s.gracePeriodEndsAt)) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={data.current_page} lastPage={data.last_page} total={data.total} onPage={setPage} />
        </>
      )}
    </div>
  )
}
