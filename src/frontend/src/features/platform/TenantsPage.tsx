import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { listTenants } from './api'
import { PageHeader, StatusBadge, Pagination, EmptyState } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'

export function TenantsPage() {
  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)

  const params: Record<string, string | number> = { page, perPage: 20 }
  if (busca) params.busca = busca
  if (status !== 'all') params.status = status

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'tenants', params],
    queryFn: () => listTenants(params),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader title="Tenants" subtitle="Barbearias cadastradas na plataforma" />

      <div className="mb-4 flex flex-wrap gap-2">
        <Input
          placeholder="Buscar por nome ou subdomínio…"
          value={busca}
          onChange={(e) => { setBusca(e.target.value); setPage(1) }}
          className="h-9 w-72"
        />
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <SelectTrigger className="h-9 w-44"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            <SelectItem value="active">Ativo</SelectItem>
            <SelectItem value="inactive">Inativo</SelectItem>
            <SelectItem value="suspended">Suspenso</SelectItem>
            <SelectItem value="canceled">Cancelado</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isError ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      ) : data.data.length === 0 ? (
        <EmptyState>Nenhum tenant encontrado.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Subdomínio</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Domínio</TableHead>
                  <TableHead>WhatsApp</TableHead>
                  <TableHead>Criado em</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium text-ink">{t.nome}</TableCell>
                    <TableCell className="text-muted-foreground">{t.subdomain}</TableCell>
                    <TableCell><StatusBadge status={t.status} /></TableCell>
                    <TableCell>{t.domainProvisioning ? <StatusBadge status={t.domainProvisioning.status} /> : <span className="text-muted-2">Manual</span>}</TableCell>
                    <TableCell className="text-muted-foreground">{t.whatsappMode}</TableCell>
                    <TableCell className="text-muted-foreground">{t.criadoEm ? formatDateShort(new Date(t.criadoEm)) : '—'}</TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/platform/tenants/${t.id}`}>Detalhes</Link>
                      </Button>
                    </TableCell>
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
