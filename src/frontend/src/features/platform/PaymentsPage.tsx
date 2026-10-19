import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { listPayments } from './api'
import { PageHeader, StatusBadge, Pagination, EmptyState, Money } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'
import { situacaoEstorno } from '@/lib/estorno'

export function PaymentsPage() {
  const [status, setStatus] = useState('all')
  const [refundStatus, setRefundStatus] = useState('all')
  const [page, setPage] = useState(1)
  const params: Record<string, string | number> = { page, perPage: 20 }
  if (status !== 'all') params.status = status
  if (refundStatus !== 'all') params.refundStatus = refundStatus

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'payments', params],
    queryFn: () => listPayments(params),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader
        title="Pagamentos dos clientes"
        subtitle="Cobranças CLIENTE → BARBEARIA (Fase E). Somente leitura — separado das faturas SaaS."
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            <SelectItem value="pending">Pendente</SelectItem>
            <SelectItem value="paid">Pago</SelectItem>
            <SelectItem value="failed">Falhou</SelectItem>
            <SelectItem value="expired">Expirado</SelectItem>
          </SelectContent>
        </Select>
        <Select value={refundStatus} onValueChange={(v) => { setRefundStatus(v); setPage(1) }}>
          <SelectTrigger aria-label="Estado do estorno" className="h-9 w-72"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os estornos</SelectItem>
            <SelectItem value="requested">Estorno solicitado</SelectItem>
            <SelectItem value="pending">Aguardando confirmação do estorno</SelectItem>
            <SelectItem value="completed">Estorno concluído</SelectItem>
            <SelectItem value="failed">Estorno falhou</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.data.length === 0 ? (
        <EmptyState>Nenhum pagamento encontrado.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead><TableHead>Cliente</TableHead><TableHead>Valor</TableHead>
                  <TableHead>Método</TableHead><TableHead>Status</TableHead><TableHead>Estorno</TableHead><TableHead>Provider</TableHead><TableHead>Data</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((p) => {
                  const estorno = situacaoEstorno(p, p.status)
                  return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium text-ink">{p.tenantNome ?? p.tenantId}</TableCell>
                    <TableCell className="text-muted-foreground">{p.clienteNome ?? '—'}</TableCell>
                    <TableCell><Money value={p.amount} /></TableCell>
                    <TableCell className="text-muted-foreground uppercase">{p.method}</TableCell>
                    <TableCell>{p.status === 'refunded' ? <span className="text-muted-foreground">{estorno?.confirmado ? 'Estornado' : 'Em verificação'}</span> : <StatusBadge status={p.status} />}</TableCell>
                    <TableCell>
                      {estorno ? <>
                        <span className={`rounded-full px-2 py-0.5 text-xs ${estorno.classe}`}>{estorno.rotulo}</span>
                        <div className="mt-1 text-xs text-muted-foreground">{estorno.descricao}</div>
                        {p.refundAmount != null && <div className="text-xs text-muted-foreground">Solicitado: <Money value={p.refundAmount} /></div>}
                        {Number(p.refundConfirmedAmount) > 0 && <div className="text-xs text-muted-foreground">Confirmado: <Money value={p.refundConfirmedAmount!} /></div>}
                        {p.refundCompletedAt && estorno.confirmado && <div className="text-xs text-muted-foreground">Confirmado em {formatDateShort(new Date(p.refundCompletedAt))}</div>}
                      </> : '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{p.provider}</TableCell>
                    <TableCell className="text-muted-foreground">{p.criadoEm ? formatDateShort(new Date(p.criadoEm)) : '—'}</TableCell>
                  </TableRow>
                )})}
              </TableBody>
            </Table>
          </div>
          <Pagination page={data.current_page} lastPage={data.last_page} total={data.total} onPage={setPage} />
        </>
      )}
    </div>
  )
}
