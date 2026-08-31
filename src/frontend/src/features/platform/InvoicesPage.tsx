import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { listInvoices } from './api'
import { PageHeader, StatusBadge, Pagination, EmptyState, Money } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'

export function InvoicesPage() {
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const params: Record<string, string | number> = { page, perPage: 20 }
  if (status !== 'all') params.status = status

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'invoices', params],
    queryFn: () => listInvoices(params),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader
        title="Faturas SaaS"
        subtitle="Cobranças da PLATAFORMA (barbearia → plataforma). O status vem do provider — não é editável aqui."
      />

      <div className="mb-4">
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            <SelectItem value="pending">Pendente</SelectItem>
            <SelectItem value="paid">Paga</SelectItem>
            <SelectItem value="expired">Expirada</SelectItem>
            <SelectItem value="cancelled">Cancelada</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.data.length === 0 ? (
        <EmptyState>Nenhuma fatura encontrada.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead><TableHead>Valor</TableHead><TableHead>Status</TableHead>
                  <TableHead>Vencimento</TableHead><TableHead>Pago em</TableHead><TableHead>Provider</TableHead><TableHead>ID remoto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium text-ink">{i.tenantNome ?? i.tenantId}</TableCell>
                    <TableCell><Money value={i.amount} /></TableCell>
                    <TableCell><StatusBadge status={i.status} /></TableCell>
                    <TableCell className="text-muted-foreground">{i.dueAt ? formatDateShort(new Date(i.dueAt)) : '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{i.paidAt ? formatDateShort(new Date(i.paidAt)) : '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{i.provider}</TableCell>
                    <TableCell className="font-mono text-[11px] text-muted-2">{i.providerPaymentId ?? '—'}</TableCell>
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
