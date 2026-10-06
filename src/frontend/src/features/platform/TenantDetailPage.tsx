import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  activateTenant, changeTenantPlan, getTenant, grantTrial, listPlans, retryTenantProvisioning, subscribeTenantPlan, suspendTenant, type UsagePair,
} from './api'
import { PageHeader, StatusBadge, Money } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatDateShort } from '@/lib/format'

function UsageBar({ label, usage }: { label: string; usage: UsagePair }) {
  const pct = usage.limit ? Math.min(100, Math.round((usage.used / Math.max(usage.limit, 1)) * 100)) : 0
  return (
    <div>
      <div className="flex justify-between text-[12.5px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums text-ink">{usage.used} / {usage.limit ?? '∞'}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-white/10">
        <div className="h-1.5 rounded-full bg-gold" style={{ width: usage.limit ? `${pct}%` : '8%' }} />
      </div>
    </div>
  )
}

export function TenantDetailPage() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const { data: tenant, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['platform', 'tenant', id],
    queryFn: () => getTenant(id),
    refetchInterval: (query) => {
      const status = query.state.data?.domainProvisioning?.status
      return status && status !== 'active' && status !== 'failed' ? 5000 : false
    },
  })
  const { data: plans } = useQuery({ queryKey: ['platform', 'plans'], queryFn: listPlans })

  const [planoEscolhido, setPlanoSel] = useState('')
  const [trialDias, setTrialDias] = useState('14')
  const temAssinatura = Boolean(tenant?.subscription)
  // Sem escolha manual, o seletor reflete o plano atual do tenant.
  const planoAtual = tenant?.subscription?.saasPlanId ?? tenant?.saasPlanId ?? ''
  const planoSel = planoEscolhido || planoAtual
  const nomePlanoAtual = plans?.find((p) => p.id === planoAtual)?.nome

  const invalidate = () => qc.invalidateQueries({ queryKey: ['platform', 'tenant', id] })
  const onErr = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Erro na operação.')

  const suspender = useMutation({ mutationFn: () => suspendTenant(id), onSuccess: () => { toast.success('Tenant suspenso.'); invalidate() }, onError: onErr })
  const ativar = useMutation({ mutationFn: () => activateTenant(id), onSuccess: () => { toast.success('Tenant ativado.'); invalidate() }, onError: onErr })
  const alterarAssinatura = useMutation({
    mutationFn: () => temAssinatura ? changeTenantPlan(id, planoSel) : subscribeTenantPlan(id, planoSel),
    onSuccess: () => { toast.success(temAssinatura ? 'Plano alterado.' : 'Plano contratado.'); invalidate() },
    onError: onErr,
  })
  const estenderTrial = useMutation({ mutationFn: () => grantTrial(id, planoSel, Number(trialDias)), onSuccess: () => { toast.success('Trial concedido/estendido.'); invalidate() }, onError: onErr })
  const reprovisionar = useMutation({
    mutationFn: () => retryTenantProvisioning(id),
    onSuccess: () => { toast.success(tenant?.domainProvisioning ? 'Provisionamento reenviado para a fila.' : 'Provisionamento do domínio iniciado.'); invalidate() },
    onError: onErr,
  })

  if (isError) return <QueryError error={error} onRetry={() => refetch()} />
  if (isLoading || !tenant) return <div className="text-sm text-muted-foreground">Carregando…</div>

  return (
    <div>
      <PageHeader
        title={tenant.nome}
        subtitle={`${tenant.subdomain} · ${tenant.timezone}`}
        action={<Button asChild variant="outline" size="sm"><Link to="/platform/tenants">← Voltar</Link></Button>}
      />

      <div className="grid gap-4 md:grid-cols-3">
        {/* Situação */}
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Situação</div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Tenant</span><StatusBadge status={tenant.status} /></div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Assinatura</span>
              {tenant.subscription ? <StatusBadge status={tenant.subscription.status} /> : <span className="text-muted-2">—</span>}
            </div>
            <div className="flex justify-between"><span className="text-muted-foreground">Plano</span><span className="text-ink">{nomePlanoAtual ?? '—'}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Pagamentos online</span><span className="text-ink">{tenant.onlinePaymentEnabled ? 'Ativo' : 'Inativo'}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">WhatsApp</span><span className="text-ink">{tenant.whatsappMode}</span></div>
            {tenant.domainProvisioning && (
              <>
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Domínio</span><StatusBadge status={tenant.domainProvisioning.status} /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Tentativas</span><span className="text-ink">{tenant.domainProvisioning.attempts}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">E-mail de acesso</span><span className="text-ink">{tenant.domainProvisioning.notificationSentAt ? 'Enviado' : 'Pendente'}</span></div>
              </>
            )}
            {tenant.subscription?.trialEndsAt && (
              <div className="flex justify-between"><span className="text-muted-foreground">Trial até</span><span className="text-ink">{formatDateShort(new Date(tenant.subscription.trialEndsAt))}</span></div>
            )}
            {tenant.subscription?.currentPeriodEnd && (
              <div className="flex justify-between"><span className="text-muted-foreground">Período até</span><span className="text-ink">{formatDateShort(new Date(tenant.subscription.currentPeriodEnd))}</span></div>
            )}
          </div>
        </div>

        {/* Uso */}
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Uso / franquias</div>
          <div className="space-y-3">
            <UsageBar label="Usuários" usage={tenant.usage.users} />
            <UsageBar label="Barbeiros" usage={tenant.usage.barbers} />
            <UsageBar label="WhatsApp (mês)" usage={tenant.usage.whatsapp_messages} />
          </div>
        </div>

        {/* Ações */}
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Ações administrativas</div>
          <div className="space-y-3">
            {tenant.domainProvisioning && tenant.domainProvisioning.status !== 'active' && (
              <div className="rounded-lg border border-border bg-surface-1 p-3">
                <div className="text-xs text-muted-foreground">Provisionamento</div>
                <div className="mt-1 text-sm text-ink">{tenant.domainProvisioning.statusLabel}</div>
                {tenant.domainProvisioning.lastError && <div className="mt-2 break-words text-xs text-red-400">{tenant.domainProvisioning.lastError}</div>}
                {tenant.domainProvisioning.status === 'failed' && (
                  <Button className="mt-3 w-full" size="sm" variant="outline" disabled={reprovisionar.isPending} onClick={() => reprovisionar.mutate()}>
                    {reprovisionar.isPending ? 'Enviando…' : 'Tentar ativação novamente'}
                  </Button>
                )}
              </div>
            )}
            {!tenant.domainProvisioning && (
              <div className="rounded-lg border border-border bg-surface-1 p-3">
                <div className="text-xs text-muted-foreground">Domínio</div>
                <div className="mt-1 text-sm text-ink">Sem provisionamento automático</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Criada com a automação desligada. Provisionar cria o subdomínio no Northflank e o DNS na Cloudflare (o que já existir é mantido).
                </div>
                <Button className="mt-3 w-full" size="sm" variant="outline" disabled={reprovisionar.isPending} onClick={() => reprovisionar.mutate()}>
                  {reprovisionar.isPending ? 'Enviando…' : 'Provisionar domínio'}
                </Button>
              </div>
            )}
            {tenant.status === 'suspended' ? (
              <Button className="w-full" variant="outline" onClick={() => ativar.mutate()} disabled={ativar.isPending}>Reativar tenant</Button>
            ) : (
              <Button className="w-full" variant="outline" onClick={() => { if (confirm('Suspender este tenant? O acesso normal será bloqueado.')) suspender.mutate() }} disabled={suspender.isPending}>
                Suspender tenant
              </Button>
            )}

            <div className="border-t border-border pt-3">
              <div className="mb-1.5 text-[12px] text-muted-foreground">Plano</div>
              <Select value={planoSel} onValueChange={setPlanoSel}>
                <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Selecionar plano" /></SelectTrigger>
                <SelectContent>
                  {(plans ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.nome} — <Money value={p.preco} /></SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="mt-2 flex gap-2">
                <Button size="sm" className="flex-1" disabled={!planoSel || (temAssinatura && planoSel === planoAtual) || alterarAssinatura.isPending} onClick={() => alterarAssinatura.mutate()}>
                  {tenant.subscription ? 'Trocar plano' : 'Contratar plano'}
                </Button>
              </div>
              <div className="mt-3 flex items-end gap-2">
                <div className="flex-1">
                  <div className="mb-1.5 text-[12px] text-muted-foreground">Trial (dias)</div>
                  <Input type="number" value={trialDias} onChange={(e) => setTrialDias(e.target.value)} className="h-9" />
                </div>
                <Button size="sm" variant="outline" disabled={!planoSel || estenderTrial.isPending} onClick={() => estenderTrial.mutate()}>Conceder trial</Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
