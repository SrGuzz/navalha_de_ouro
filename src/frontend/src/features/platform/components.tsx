import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl text-ink">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

const TONE: Record<string, string> = {
  active: 'bg-emerald-500/15 text-emerald-400',
  trialing: 'bg-sky-500/15 text-sky-400',
  past_due: 'bg-amber-500/15 text-amber-400',
  suspended: 'bg-red-500/15 text-red-400',
  canceled: 'bg-zinc-500/15 text-zinc-400',
  cancelled: 'bg-zinc-500/15 text-zinc-400',
  expired: 'bg-zinc-500/15 text-zinc-400',
  inactive: 'bg-zinc-500/15 text-zinc-400',
  paid: 'bg-emerald-500/15 text-emerald-400',
  pending: 'bg-amber-500/15 text-amber-400',
  failed: 'bg-red-500/15 text-red-400',
  queued: 'bg-amber-500/15 text-amber-400',
  creating_subdomain: 'bg-sky-500/15 text-sky-400',
  configuring_dns: 'bg-sky-500/15 text-sky-400',
  verifying_dns: 'bg-sky-500/15 text-sky-400',
  assigning_service: 'bg-sky-500/15 text-sky-400',
  waiting_tls: 'bg-violet-500/15 text-violet-400',
}

const ROTULO: Record<string, string> = {
  active: 'Ativo', trialing: 'Trial', past_due: 'Vencido', suspended: 'Suspenso',
  canceled: 'Cancelado', cancelled: 'Cancelado', expired: 'Expirado', inactive: 'Inativo',
  paid: 'Paga', pending: 'Pendente', failed: 'Falhou',
  queued: 'Na fila', creating_subdomain: 'Criando subdomínio', configuring_dns: 'Configurando DNS',
  verifying_dns: 'Verificando DNS', assigning_service: 'Vinculando aplicação', waiting_tls: 'Aguardando HTTPS',
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge className={cn('border-0 font-medium', TONE[status] ?? 'bg-zinc-500/15 text-zinc-300')}>
      {ROTULO[status] ?? status}
    </Badge>
  )
}

export function Pagination({ page, lastPage, total, onPage }: { page: number; lastPage: number; total: number; onPage: (p: number) => void }) {
  if (total === 0) return null
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
      <span>{total} registro(s)</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</Button>
        <span className="tabular-nums">{page} / {Math.max(lastPage, 1)}</span>
        <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>Próxima</Button>
      </div>
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">{children}</div>
}

export function Money({ value }: { value: string | number }) {
  const n = typeof value === 'string' ? parseFloat(value) : value
  return <>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number.isFinite(n) ? n : 0)}</>
}
