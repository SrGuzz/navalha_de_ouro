import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { listAudit } from './api'
import { PageHeader, Pagination, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'

export function AuditPage() {
  const [page, setPage] = useState(1)
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'audit', page],
    queryFn: () => listAudit({ page, perPage: 30 }),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader title="Auditoria" subtitle="Operações administrativas da plataforma" />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.data.length === 0 ? (
        <EmptyState>Nenhum registro de auditoria.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Quando</TableHead><TableHead>Ação</TableHead><TableHead>Alvo</TableHead><TableHead>Ator</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="text-muted-foreground whitespace-nowrap">{l.criadoEm ? new Date(l.criadoEm).toLocaleString('pt-BR') : '—'}</TableCell>
                    <TableCell className="font-mono text-[12px] text-ink">{l.action}</TableCell>
                    <TableCell className="text-muted-foreground">{l.targetType ? `${l.targetType}:${l.targetId}` : '—'}</TableCell>
                    <TableCell className="font-mono text-[11px] text-muted-2">{l.actorUserId ?? 'system'}</TableCell>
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
