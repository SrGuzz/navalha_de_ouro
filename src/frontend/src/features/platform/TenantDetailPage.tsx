import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Ban, PlayCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  activateTenant, cancelExtraInvoice, changeTenantPlan, createExtraInvoice, getTenant, getTenantBilling, grantTrial, listPlans, retryTenantProvisioning,
  setContractedPrice, subscribeTenantPlan, suspendTenant, type TenantDetail, type UsagePair,
} from './api'
import { PageHeader, StatusBadge, Money } from './components'
import { QueryError } from '@/components/shared/QueryError'
import { formatBRL, formatDateShort } from '@/lib/format'
import { mensagemErro } from '@/lib/http'

/** "1.299,90", "129,90", "129.90" ou "12.500" (milhar) → número; vazio ou inválido → null. */
function lerValor(texto: string): number | null {
  const t = texto.trim()
  if (t === '') return null
  // Sem vírgula, ponto seguido de grupos de 3 dígitos é milhar (12.500 = doze mil e quinhentos).
  const semVirgula = /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : semVirgula)
  return Number.isFinite(n) ? n : null
}

const STATUS_EXTRA: Record<string, string> = {
  pending: 'Em aberto', paid: 'Paga', expired: 'Vencida', cancelled: 'Cancelada', refunded: 'Estornada',
}

/**
 * Cobrança extra avulsa (consultoria, implantação…): o dono paga em Faturas.
 * Não renova o período nem bloqueia o painel quando vence.
 */
function CobrancasExtras({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['platform', 'tenant', tenantId, 'billing'], queryFn: () => getTenantBilling(tenantId) })
  const extras = (data?.invoices ?? []).filter((i) => i.purpose === 'extra')
  const [valor, setValor] = useState('')
  const [descricao, setDescricao] = useState('')
  const [vencimento, setVencimento] = useState('')
  const atualizar = () => qc.invalidateQueries({ queryKey: ['platform', 'tenant', tenantId, 'billing'] })
  const emitir = useMutation({
    mutationFn: () => createExtraInvoice(tenantId, { valor: lerValor(valor) ?? 0, descricao: descricao.trim(), vencimento }),
    onSuccess: (r) => {
      toast.success(r.emitida ? 'Cobrança extra emitida. O dono já pode pagar em Faturas.' : 'Cobrança registrada. Estamos confirmando com o Asaas.')
      setValor('')
      setDescricao('')
      setVencimento('')
      atualizar()
    },
    meta: { erroTratado: true },
  })
  const [paraCancelar, setParaCancelar] = useState<(typeof extras)[number] | null>(null)
  const cancelar = useMutation({
    mutationFn: (id: string) => cancelExtraInvoice(id),
    onSuccess: () => { toast.success('Cobrança extra cancelada.'); setParaCancelar(null); atualizar() },
  })
  const numero = lerValor(valor)
  const pronto = numero !== null && descricao.trim().length >= 5 && vencimento !== ''

  return (
    <div className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Cobrança extra</div>
      <div className="space-y-2">
        <label htmlFor="extra-descricao" className="block text-[12px] text-muted-foreground">Descrição (o dono vê)</label>
        <Input id="extra-descricao" value={descricao} onChange={(e) => setDescricao(e.target.value.slice(0, 255))} placeholder="Ex.: Consultoria de implantação" className="h-9" />
        <div className="flex gap-2">
          <div className="flex-1">
            <label htmlFor="extra-valor" className="mb-1 block text-[12px] text-muted-foreground">Valor (R$)</label>
            <Input id="extra-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="450,00" className="h-9" />
          </div>
          <div className="flex-1">
            <label htmlFor="extra-vencimento" className="mb-1 block text-[12px] text-muted-foreground">Vencimento</label>
            <Input id="extra-vencimento" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} className="h-9" />
          </div>
        </div>
        <p className="text-[11.5px] text-muted-2">Não renova o período nem bloqueia o painel se vencer.</p>
        {emitir.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(emitir.error)}</p>}
        <Button size="sm" disabled={!pronto || emitir.isPending} onClick={() => emitir.mutate()}>
          {emitir.isPending ? 'Emitindo…' : pronto ? `Emitir cobrança de ${formatBRL(numero ?? 0)}` : 'Emitir cobrança'}
        </Button>
      </div>

      {extras.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-border pt-3 text-[12.5px]">
          {extras.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-ink">{x.description ?? 'Cobrança extra'}</div>
                <div className="text-muted-foreground">
                  {formatBRL(Number(x.amount))}
                  {x.dueAt && ` · vence ${formatDateShort(new Date(x.dueAt))}`}
                  {' · '}
                  {x.emitida === false && x.status === 'pending' ? 'confirmando com o Asaas' : (STATUS_EXTRA[x.status] ?? x.status)}
                </div>
              </div>
              {(x.status === 'pending' || x.status === 'expired') && (
                <Button size="sm" variant="ghost" disabled={cancelar.isPending} onClick={() => setParaCancelar(x)} aria-label={`Cancelar ${x.description ?? 'cobrança extra'}`}>
                  Cancelar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={paraCancelar !== null}
        onOpenChange={(aberto) => !aberto && setParaCancelar(null)}
        title="Cancelar esta cobrança extra?"
        description={paraCancelar
          ? `${paraCancelar.description ?? 'Cobrança extra'} · ${formatBRL(Number(paraCancelar.amount))}. A cobrança é apagada no Asaas e o link deixa de valer para o dono. Para cobrar de novo, será preciso emitir outra.`
          : ''}
        confirmLabel={cancelar.isPending ? 'Cancelando…' : 'Cancelar cobrança'}
        onConfirm={() => paraCancelar && cancelar.mutate(paraCancelar.id)}
        pending={cancelar.isPending}
        closeOnConfirm={false}
      />
    </div>
  )
}

/**
 * Valor combinado com a barbearia: substitui o preço do plano nas próximas
 * cobranças ainda não emitidas (as já emitidas ficam no valor anterior).
 */
function ValorCombinado({ tenantId, sub, onSalvo }: { tenantId: string; sub: NonNullable<TenantDetail['subscription']>; onSalvo: () => void }) {
  const [valor, setValor] = useState(sub.precoCombinado ? String(sub.precoCombinado).replace('.', ',') : '')
  const [motivo, setMotivo] = useState('')
  const salvar = useMutation({
    mutationFn: (novo: number | null) => setContractedPrice(tenantId, novo, motivo.trim()),
    onSuccess: (_d, novo) => {
      toast.success(novo === null ? 'Voltou ao preço do plano.' : 'Valor combinado salvo.')
      setMotivo('')
      onSalvo()
    },
    meta: { erroTratado: true },
  })
  const numero = lerValor(valor)
  const motivoOk = motivo.trim().length >= 5

  return (
    <div className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="mb-3 text-[11.5px] tracking-wide text-muted-2 uppercase">Valor combinado</div>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between"><span className="text-muted-foreground">Preço do plano</span><span className="text-ink">{sub.precoCatalogo ? formatBRL(Number(sub.precoCatalogo)) : '—'}</span></div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Cobrado</span>
          <span className="font-semibold text-ink">
            {sub.valorCobrado ? formatBRL(Number(sub.valorCobrado)) : '—'}
            {sub.precoCombinado && <span className="ml-1.5 text-[11px] font-normal text-gold">combinado</span>}
          </span>
        </div>
        {sub.precoCombinadoMotivo && <p className="text-[12px] text-muted-foreground">Motivo: {sub.precoCombinadoMotivo}</p>}
      </div>

      <div className="mt-3 space-y-2 border-t border-border pt-3">
        <label htmlFor="valor-combinado" className="block text-[12px] text-muted-foreground">Novo valor por período (R$)</label>
        <Input id="valor-combinado" inputMode="decimal" placeholder="Ex.: 149,90" value={valor} onChange={(e) => setValor(e.target.value)} className="h-9" />
        <label htmlFor="motivo-valor" className="block text-[12px] text-muted-foreground">Motivo (fica no histórico)</label>
        <Textarea id="motivo-valor" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value.slice(0, 500))} placeholder="Ex.: contrato de 12 meses com desconto" />
        <p className="text-[11.5px] text-muted-2">Vale para as próximas cobranças ainda não emitidas. Cobranças já emitidas ficam no valor anterior.</p>
        {salvar.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(salvar.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={numero === null || !motivoOk || salvar.isPending} onClick={() => numero !== null && salvar.mutate(numero)}>
            Salvar valor
          </Button>
          {sub.precoCombinado && (
            <Button size="sm" variant="outline" disabled={!motivoOk || salvar.isPending} onClick={() => salvar.mutate(null)}>
              Voltar ao preço do plano
            </Button>
          )}
        </div>
      </div>

      {(sub.historicoPreco?.length ?? 0) > 0 && (
        <div className="mt-3 border-t border-border pt-3">
          <div className="mb-1.5 text-[12px] text-muted-foreground">Histórico</div>
          <ul className="space-y-1.5 text-[12px]">
            {sub.historicoPreco!.map((h, i) => (
              <li key={i} className="text-muted-foreground">
                <span className="text-ink">{h.para === null ? 'Preço do plano' : formatBRL(Number(h.para))}</span>
                {h.em && ` · ${formatDateShort(new Date(h.em))}`}
                {h.motivo && ` · ${h.motivo}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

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
  const [modal, setModal] = useState<'suspender' | 'reativar' | null>(null)
  const [motivo, setMotivo] = useState('')
  const [trocaComValor, setTrocaComValor] = useState(false)
  const [valorNaTroca, setValorNaTroca] = useState('')
  const [motivoNaTroca, setMotivoNaTroca] = useState('')
  const temAssinatura = Boolean(tenant?.subscription)
  const temValorCombinado = Boolean(tenant?.subscription?.precoCombinado)
  // Sem escolha manual, o seletor reflete o plano atual do tenant.
  const planoAtual = tenant?.subscription?.saasPlanId ?? tenant?.saasPlanId ?? ''
  const planoSel = planoEscolhido || planoAtual
  const nomePlanoAtual = plans?.find((p) => p.id === planoAtual)?.nome

  const invalidate = () => qc.invalidateQueries({ queryKey: ['platform', 'tenant', id] })

  // Os modais só fecham quando o servidor confirma; em erro ficam abertos com o aviso.
  const suspender = useMutation({
    mutationFn: () => suspendTenant(id, motivo.trim() || undefined),
    onSuccess: () => { toast.success('Barbearia suspensa. O acesso foi bloqueado.'); setModal(null); setMotivo(''); invalidate() },
  })
  const ativar = useMutation({
    mutationFn: () => activateTenant(id),
    onSuccess: () => { toast.success('Barbearia reativada.'); setModal(null); invalidate() },
  })
  const alterarAssinatura = useMutation({
    mutationFn: () => {
      if (!temAssinatura) return subscribeTenantPlan(id, planoSel)
      const valor = lerValor(valorNaTroca)
      return changeTenantPlan(id, planoSel, valor !== null ? { precoCombinado: valor, motivo: motivoNaTroca.trim() } : undefined)
    },
    onSuccess: () => {
      toast.success(temAssinatura ? 'Plano alterado.' : 'Plano contratado.')
      setTrocaComValor(false)
      setValorNaTroca('')
      setMotivoNaTroca('')
      invalidate()
    },
  })
  const estenderTrial = useMutation({ mutationFn: () => grantTrial(id, planoSel, Number(trialDias)), onSuccess: () => { toast.success('Trial concedido/estendido.'); invalidate() } })
  const reprovisionar = useMutation({
    mutationFn: () => retryTenantProvisioning(id),
    onSuccess: () => { toast.success(tenant?.domainProvisioning ? 'Provisionamento reenviado para a fila.' : 'Provisionamento do domínio iniciado.'); invalidate() },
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

      {tenant.status === 'suspended' && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-red/40 bg-red/10 p-3.5 text-[13px] text-red-soft">
          <Ban className="size-4.5 shrink-0" />
          <span className="flex-1">
            <b className="font-semibold">Barbearia suspensa.</b> Vitrine, painel, logins e agendamentos estão bloqueados. Dados e assinatura foram mantidos.
          </span>
          <Button size="sm" variant="outline" onClick={() => setModal('reativar')}>Reativar</Button>
        </div>
      )}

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
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Rede</span>
              {tenant.organization ? (
                <Link to={`/platform/redes/${tenant.organization.id}`} className="truncate text-ink hover:text-gold">
                  {tenant.organization.nome}{tenant.organization.matriz ? ' (matriz)' : ''}
                </Link>
              ) : (
                <span className="text-muted-2">Independente</span>
              )}
            </div>
            {tenant.cobertaPor && (
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Mensalidade</span>
                <span className="truncate text-ink">Paga pela matriz {tenant.cobertaPor.nome}</span>
              </div>
            )}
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
            {tenant.usage.clients && <UsageBar label="Clientes" usage={tenant.usage.clients} />}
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
              <Button className="w-full" variant="outline" onClick={() => setModal('reativar')} disabled={ativar.isPending}>
                <PlayCircle className="size-4" />
                Reativar tenant
              </Button>
            ) : (
              <Button
                className="w-full border-red/40 text-red-soft hover:bg-red/10 hover:text-red-soft"
                variant="outline"
                onClick={() => setModal('suspender')}
                disabled={suspender.isPending}
              >
                <Ban className="size-4" />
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
                <Button
                  size="sm"
                  className="flex-1"
                  disabled={!planoSel || (temAssinatura && planoSel === planoAtual) || alterarAssinatura.isPending}
                  onClick={() => (temValorCombinado ? setTrocaComValor(true) : alterarAssinatura.mutate())}
                >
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

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {tenant.subscription && (
          <ValorCombinado key={tenant.subscription.id + (tenant.subscription.precoCombinado ?? '')} tenantId={id} sub={tenant.subscription} onSalvo={invalidate} />
        )}
        <CobrancasExtras tenantId={id} />
      </div>

      <ConfirmDialog
        open={trocaComValor}
        onOpenChange={(aberto) => !aberto && setTrocaComValor(false)}
        title="Trocar o plano desta barbearia?"
        description={`Hoje ela paga um valor combinado (${tenant.subscription?.precoCombinado ? formatBRL(Number(tenant.subscription.precoCombinado)) : ''}). No plano novo, o valor combinado deixa de valer: informe um novo valor combinado ou deixe em branco para cobrar o preço do plano.`}
        confirmLabel={alterarAssinatura.isPending ? 'Trocando…' : 'Trocar plano'}
        onConfirm={() => alterarAssinatura.mutate()}
        pending={alterarAssinatura.isPending}
        closeOnConfirm={false}
        destructive={false}
      >
        <div className="space-y-2">
          <label htmlFor="valor-na-troca" className="block text-[12.5px] text-muted-foreground">Valor combinado no plano novo (opcional)</label>
          <Input id="valor-na-troca" inputMode="decimal" placeholder="Em branco = preço do plano" value={valorNaTroca} onChange={(e) => setValorNaTroca(e.target.value)} />
          {lerValor(valorNaTroca) !== null && (
            <>
              <label htmlFor="motivo-na-troca" className="block text-[12.5px] text-muted-foreground">Motivo</label>
              <Textarea id="motivo-na-troca" rows={2} value={motivoNaTroca} onChange={(e) => setMotivoNaTroca(e.target.value.slice(0, 500))} />
            </>
          )}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={modal === 'suspender'}
        onOpenChange={(aberto) => !aberto && setModal(null)}
        title={`Suspender ${tenant.nome}?`}
        description="A vitrine, o painel da equipe, o login dos clientes e os agendamentos online ficam bloqueados na hora. Dados, histórico e assinatura são mantidos e você pode reativar quando quiser."
        confirmLabel={suspender.isPending ? 'Suspendendo…' : 'Suspender barbearia'}
        onConfirm={() => suspender.mutate()}
        pending={suspender.isPending}
        closeOnConfirm={false}
      >
        <div>
          <label htmlFor="motivo-suspensao" className="mb-1.5 block text-[12.5px] text-muted-foreground">
            Motivo (opcional, fica na auditoria)
          </label>
          <Textarea
            id="motivo-suspensao"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value.slice(0, 500))}
            placeholder="Ex.: inadimplência, pedido do dono, uso indevido…"
            rows={3}
            disabled={suspender.isPending}
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={modal === 'reativar'}
        onOpenChange={(aberto) => !aberto && setModal(null)}
        title={`Reativar ${tenant.nome}?`}
        description="A vitrine, o painel e os agendamentos voltam a funcionar imediatamente para clientes e equipe."
        confirmLabel={ativar.isPending ? 'Reativando…' : 'Reativar barbearia'}
        onConfirm={() => ativar.mutate()}
        pending={ativar.isPending}
        closeOnConfirm={false}
        destructive={false}
      />
    </div>
  )
}
