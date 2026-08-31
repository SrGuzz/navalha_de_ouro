import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { whatsappOverview } from './api'
import { PageHeader, Pagination, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'
import { cn } from '@/lib/utils'

export function WhatsAppPage() {
  const [page, setPage] = useState(1)
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'whatsapp', page],
    queryFn: () => whatsappOverview({ page, perPage: 20 }),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader title="WhatsApp" subtitle="Monitoramento de mensagens por tenant (tokens nunca são exibidos)" />

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.data.length === 0 ? (
        <EmptyState>Nenhum tenant.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead><TableHead>Modo</TableHead><TableHead>Mensagens (mês)</TableHead>
                  <TableHead>Limite</TableHead><TableHead>Falhas</TableHead><TableHead>Conta própria</TableHead><TableHead>Última</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium text-ink">{t.nome}</TableCell>
                    <TableCell className="text-muted-foreground">{t.whatsappMode}</TableCell>
                    <TableCell className="tabular-nums text-ink">{t.mensagensNoMes}{t.limite ? ` / ${t.limite}` : ''}</TableCell>
                    <TableCell className="text-muted-foreground">{t.limite ?? '∞'}</TableCell>
                    <TableCell className={cn('tabular-nums', t.falhas > 0 ? 'text-red-400' : 'text-muted-foreground')}>{t.falhas}</TableCell>
                    <TableCell>
                      <Badge className={cn('border-0', t.contaPropriaConectada ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-500/15 text-zinc-400')}>
                        {t.contaPropriaConectada ? 'Conectada' : '—'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{t.ultimaMensagem ? formatDateShort(new Date(t.ultimaMensagem)) : '—'}</TableCell>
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
