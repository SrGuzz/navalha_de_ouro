import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { PlatformUser } from '@/store/auth-store'
import type { DadosEstorno } from '@/types/domain'
import type { AvailableMethod, BillingType as SaasBillingType, InvoiceEvent, PaymentInstructions } from '@/features/faturas/api'

/** Estrutura do paginador do Laravel. */
export interface Paginated<T> {
  data: T[]
  current_page: number
  last_page: number
  per_page: number
  total: number
}

export interface UsagePair {
  used: number
  limit: number | null
}

// --- Auth ---
export function loginPlatform(email: string, senha: string) {
  return apiPost<{ token: string; user: PlatformUser }>('/api/platform/auth/login', { email, password: senha })
}

/** Revoga apenas o PAT capturado ao sair, sem tocar numa sessão posterior. */
export async function logoutPlatform(token: string): Promise<void> {
  await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/platform/auth/logout`, {
    method: 'POST', credentials: 'omit', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: '{}',
  }).catch(() => undefined)
}

// --- Dashboard ---
export interface DashboardData {
  tenants: { total: number; ativos: number; inativos: number; suspensos: number; cancelados: number }
  subscriptions: { total: number; trialing: number; active: number; pastDue: number; suspended: number; canceled: number }
  invoices: { pending: number; paid: number }
  saasPlans: number
  mrr: string
}
export type Granularidade = 'dia' | 'mes'

/** Séries do painel: eventos (histórico completo) e estado (fotos diárias; `null` = sem foto). */
export interface DashboardSeries {
  granularidade: Granularidade
  buckets: { chave: string; label: string }[]
  series: {
    tenantsNovos: number[]
    tenantsTotal: number[]
    trialsIniciados: number[]
    cancelamentos: number[]
    faturasEmitidas: number[]
    faturasPagas: number[]
    mrr: (number | null)[]
    assinaturasAtivas: (number | null)[]
    trials: (number | null)[]
    pastDue: (number | null)[]
    suspensas: (number | null)[]
    tenantsAtivos: (number | null)[]
    tenantsInativos: (number | null)[]
    tenantsSuspensos: (number | null)[]
    tenantsCancelados: (number | null)[]
  }
  /** Primeira foto diária registrada (antes disso, os gráficos de estado não têm dado). */
  historicoDesde: string | null
  atual: DashboardData
  porPlano: { plano: string; assinaturas: number }[]
}
export function getDashboardSeries(granularidade: Granularidade) {
  return apiGet<DashboardSeries>(`/api/platform/dashboard/series?granularidade=${granularidade}`)
}

// --- Tenants ---
export interface TenantRow {
  id: string
  nome: string
  slug: string | null
  subdomain: string
  status: string
  timezone: string
  whatsappMode: string
  saasPlanId: string | null
  criadoEm: string | null
  domainProvisioning: {
    status: string
    statusLabel: string
    attempts: number
    lastError: string | null
    startedAt: string | null
    completedAt: string | null
    failedAt: string | null
    notificationSentAt: string | null
  } | null
}
export interface TenantDetail extends TenantRow {
  onlinePaymentEnabled: boolean
  /** Rede à qual a barbearia pertence (null = independente). */
  organization?: { id: string; nome: string; matriz: boolean } | null
  /** Mensalidade paga pela matriz da rede (a assinatura própria fica vazia). */
  cobertaPor?: { id: string; nome: string } | null
  subscription: {
    id: string
    status: string
    saasPlanId: string
    trialEndsAt: string | null
    currentPeriodEnd: string | null
    gracePeriodEndsAt: string | null
    cancelledAt: string | null
    /** Preço de tabela do plano. */
    precoCatalogo?: string | null
    /** Valor combinado com a barbearia (null = preço do plano). */
    precoCombinado?: string | null
    precoCombinadoMotivo?: string | null
    precoCombinadoEm?: string | null
    /** O que a barbearia paga por período. */
    valorCobrado?: string
    historicoPreco?: { de: number | null; para: number | null; motivo: string | null; em: string | null }[]
  } | null
  usage: { users: UsagePair; barbers: UsagePair; clients?: UsagePair; whatsapp_messages: UsagePair }
}

export function listTenants(params: Record<string, string | number>) {
  const qs = new URLSearchParams(params as Record<string, string>).toString()
  return apiGet<Paginated<TenantRow>>(`/api/platform/tenants?${qs}`)
}
export function getTenant(id: string) {
  return apiGet<TenantDetail>(`/api/platform/tenants/${id}`)
}
export function suspendTenant(id: string, motivo?: string) {
  return apiPost<TenantRow>(`/api/platform/tenants/${id}/suspend`, motivo ? { motivo } : {})
}
export function activateTenant(id: string) {
  return apiPost<TenantRow>(`/api/platform/tenants/${id}/activate`, {})
}
export function retryTenantProvisioning(id: string) {
  return apiPost<TenantRow>(`/api/platform/tenants/${id}/provisioning/retry`, {})
}
export function changeTenantPlan(id: string, saasPlanId: string, combinado?: { precoCombinado: number; motivo: string }) {
  return apiPost(`/api/platform/tenants/${id}/subscription/change-plan`, { saasPlanId, ...combinado })
}
export interface TenantBillingInvoice {
  id: string
  amount: string
  status: string
  dueAt: string | null
  paidAt: string | null
  purpose?: 'subscription' | 'extra'
  description?: string | null
  /** false = envio ao Asaas ainda sem confirmação (conferido automaticamente). */
  emitida?: boolean
}
export function getTenantBilling(id: string) {
  return apiGet<{ invoices: TenantBillingInvoice[] }>(`/api/platform/tenants/${id}/billing`)
}
/** Cobrança extra avulsa: não renova período nem bloqueia o acesso. */
export function createExtraInvoice(id: string, payload: { valor: number; descricao: string; vencimento: string }) {
  return apiPost<{ id: string; status: string; emitida: boolean }>(`/api/platform/tenants/${id}/extra-invoices`, payload)
}
export function cancelExtraInvoice(invoiceId: string) {
  return apiPost<{ id: string; status: string }>(`/api/platform/saas-invoices/${invoiceId}/cancel-extra`, {})
}

/** Valor combinado com a barbearia; null volta ao preço do plano. Vale para as próximas cobranças. */
export function setContractedPrice(id: string, valor: number | null, motivo: string) {
  return apiPost(`/api/platform/tenants/${id}/subscription/contracted-price`, { valor, motivo })
}
export function subscribeTenantPlan(id: string, saasPlanId: string) {
  return apiPost(`/api/platform/tenants/${id}/subscription`, { saasPlanId })
}
export function grantTrial(id: string, saasPlanId: string, dias: number) {
  return apiPost(`/api/platform/tenants/${id}/subscription/grant-trial`, { saasPlanId, dias })
}

// --- Redes (organizações) ---
export interface OrganizationRow {
  id: string
  nome: string
  /** Endereço reservado para a rede; divide o mesmo espaço dos subdomínios das barbearias. */
  slug: string | null
  status: 'active' | 'disabled'
  matrizId: string | null
  matrizNome: string | null
  unidades: number
}
export interface OrganizationUnit {
  id: string
  nome: string
  subdomain: string
  status: string
  matriz: boolean
  /** A matriz paga a mensalidade da plataforma por esta unidade. */
  coberta?: boolean
  /** Situação da assinatura própria vigente (null = nenhuma). */
  assinaturaPropria?: string | null
}
export interface OrganizationDetail extends OrganizationRow {
  unidadesLista: OrganizationUnit[]
}
export function listOrganizations() {
  return apiGet<OrganizationRow[]>('/api/platform/organizations')
}
export function getOrganization(id: string) {
  return apiGet<OrganizationDetail>(`/api/platform/organizations/${id}`)
}
export function createOrganization(payload: { nome: string; slug?: string }) {
  return apiPost<OrganizationDetail>('/api/platform/organizations', payload)
}
export function updateOrganization(
  id: string,
  patch: { nome?: string; slug?: string | null; status?: OrganizationRow['status']; matrizId?: string | null },
) {
  return apiPatch<OrganizationDetail>(`/api/platform/organizations/${id}`, patch)
}
export function addOrganizationUnit(id: string, tenantId: string) {
  return apiPost<OrganizationDetail>(`/api/platform/organizations/${id}/units`, { tenantId })
}
export function removeOrganizationUnit(id: string, tenantId: string) {
  return apiDelete(`/api/platform/organizations/${id}/units/${tenantId}`)
}
/** A matriz passa a pagar a unidade (cobrir) ou deixa de pagar; nesse caso, o plano próprio dela. */
export function setUnitCoverage(id: string, tenantId: string, payload: { cobrir: true } | { cobrir: false; saasPlanId: string }) {
  return apiPost<OrganizationDetail>(`/api/platform/organizations/${id}/units/${tenantId}/cobertura`, payload)
}

/** Grupos de configurações que a AW Code copia da matriz para as unidades (pagamento, aparência, horários e catálogo ficam fora). */
export type GrupoDeConfiguracao = 'agendamento' | 'lembrete' | 'faltas' | 'fidelidade'
/** Valor efetivo de um campo, como a tela de Configurações mostra. */
export type ValorDeConfiguracao = number | boolean | string | null
export interface CopiaUnidade {
  id: string
  nome: string
  /** Prévia: 'diferencas' | 'igual'. Ao aplicar: 'aplicado' | 'sem_mudancas' | 'pulado' (havia diferença, mas tudo foi pulado). */
  resultado: 'diferencas' | 'igual' | 'aplicado' | 'sem_mudancas' | 'pulado'
  mudancas: { grupo: GrupoDeConfiguracao; campo: string; de: ValorDeConfiguracao; para: ValorDeConfiguracao }[]
  pulados: { grupo: GrupoDeConfiguracao; campo: string; motivo: string }[]
}
export interface CopiaDeConfiguracoes {
  previa: boolean
  matriz: { id: string; nome: string }
  grupos: GrupoDeConfiguracao[]
  unidades: CopiaUnidade[]
  /** Identifica a matriz, os valores dela nos grupos pedidos e a escolha. A cópia envia de volta a da prévia; se mudou, 422 (errors.versao). */
  versao: string
}
/** `previa: true` só compara (nada é gravado); `false` copia de verdade, com a `versao` da prévia confirmada. */
export function copyMatrixSettings(id: string, payload: { grupos: GrupoDeConfiguracao[]; unidades: string[]; previa: boolean; versao?: string }) {
  return apiPost<CopiaDeConfiguracoes>(`/api/platform/organizations/${id}/copiar-configuracoes`, payload)
}

/**
 * Donos atuais da matriz e quem já recebeu acesso ao relatório consolidado da rede.
 * Uma concessão ativa continua cadastrada mesmo quando a pessoa deixa de poder
 * usá-la (não é mais dona, a matriz mudou...): `elegivel` false + `motivo`.
 */
export interface AcessosConsolidado {
  donos: {
    userId: string
    nome: string
    email: string
    /** Concessão ativa (não revogada). */
    ativo: boolean
    concedidoEm: string | null
    /** Dono ativo da matriz atual de uma rede ativa: só assim o acesso vale. */
    elegivel: boolean
    motivo: string | null
  }[]
}
export function listConsolidatedAccess(id: string) {
  return apiGet<AcessosConsolidado>(`/api/platform/organizations/${id}/acessos-consolidado`)
}
export function grantConsolidatedAccess(id: string, userId: string) {
  return apiPost<AcessosConsolidado>(`/api/platform/organizations/${id}/acessos-consolidado`, { userId })
}
export function revokeConsolidatedAccess(id: string, userId: string) {
  return apiDelete(`/api/platform/organizations/${id}/acessos-consolidado/${encodeURIComponent(userId)}`)
}

// --- Plans ---
export interface PlanRow {
  id: string
  nome: string
  slug: string | null
  /** Valor de cobrança. Em plano sob consulta não aparece no site nem no cadastro. */
  preco: string
  priceOnRequest: boolean
  billingInterval: string
  trialDays: number
  maxBarbers: number | null
  maxUsers: number | null
  /** Clientes que a barbearia pode ter no plano (null = ilimitado). */
  maxClients: number | null
  maxWhatsappMessages: number | null
  allowCustomWhatsapp: boolean
  allowOnlinePayments: boolean
  features: string[]
  ativo: boolean
}
export function listPlans() {
  return apiGet<PlanRow[]>('/api/platform/saas-plans')
}
export function createPlan(body: Record<string, unknown>) {
  return apiPost<PlanRow>('/api/platform/saas-plans', body)
}
export function updatePlan(id: string, body: Record<string, unknown>) {
  return apiPatch<PlanRow>(`/api/platform/saas-plans/${id}`, body)
}
export function togglePlan(id: string) {
  return apiPost<PlanRow>(`/api/platform/saas-plans/${id}/toggle`, {})
}

// --- Subscriptions ---
export interface SubscriptionRow {
  id: string
  tenantId: string
  tenantNome: string | null
  saasPlanId: string
  planoNome: string | null
  status: string
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  gracePeriodEndsAt: string | null
  cancelledAt: string | null
}
export function listSubscriptions(params: Record<string, string | number>) {
  const qs = new URLSearchParams(params as Record<string, string>).toString()
  return apiGet<Paginated<SubscriptionRow>>(`/api/platform/saas-subscriptions?${qs}`)
}

// --- Invoices ---
export interface InvoiceRow {
  id: string
  tenantId: string
  tenantNome: string | null
  amount: string
  status: string
  provider: string
  providerPaymentId: string | null
  dueAt: string | null
  paidAt: string | null
  invoiceUrl: string | null
  /** Forma da emissão, disponível agora e efetivamente paga (só do provedor). */
  issuedMethod: AvailableMethod | null
  availableMethod: AvailableMethod | null
  paidMethod: SaasBillingType | null
  paidCard: { brand: string | null; last4: string } | null
  cardCharge: 'processing' | 'verifying' | 'failed' | null
  cardChargeError: string | null
}
export interface InvoiceDetailRow extends InvoiceRow {
  history: InvoiceEvent[]
  instructions: PaymentInstructions
}
export function listInvoices(params: Record<string, string | number>) {
  const qs = new URLSearchParams(params as Record<string, string>).toString()
  return apiGet<Paginated<InvoiceRow>>(`/api/platform/saas-invoices?${qs}`)
}
export function getInvoice(id: string) {
  return apiGet<InvoiceDetailRow>(`/api/platform/saas-invoices/${id}`)
}
/** Disponibiliza PIX ou boleto na fatura (mesma cobrança; preferência da assinatura intacta). */
export function offerInvoiceMethod(id: string, method: 'PIX' | 'BOLETO') {
  return apiPost<{ state: string; message: string; instructions?: PaymentInstructions; invoice: InvoiceRow }>(
    `/api/platform/saas-invoices/${id}/payment-method`,
    { method },
  )
}

// --- Client payments (observability) ---
export interface PaymentRow extends DadosEstorno {
  id: string
  tenantId: string
  tenantNome: string | null
  clienteNome: string | null
  agendamentoId: string | null
  amount: string
  method: string
  status: string
  provider: string
  criadoEm: string | null
}
export function listPayments(params: Record<string, string | number>) {
  const qs = new URLSearchParams(params as Record<string, string>).toString()
  return apiGet<Paginated<PaymentRow>>(`/api/platform/payments?${qs}`)
}

// --- WhatsApp ---
export interface WhatsAppTenantRow {
  id: string
  nome: string
  whatsappMode: string
  mensagensNoMes: number
  limite: number | null
  falhas: number
  ultimaMensagem: string | null
  contaPropriaConectada: boolean
}
export function whatsappOverview(params: Record<string, string | number>) {
  const qs = new URLSearchParams(params as Record<string, string>).toString()
  return apiGet<Paginated<WhatsAppTenantRow>>(`/api/platform/whatsapp/overview?${qs}`)
}

// --- Platform admins ---
export interface AdminRow {
  id: string
  nome: string
  email: string
  ativo: boolean
  criadoEm: string | null
}
export function listAdmins() {
  return apiGet<AdminRow[]>('/api/platform/platform-admins')
}
export function createAdmin(body: { nome: string; email: string; password: string }) {
  return apiPost<AdminRow>('/api/platform/platform-admins', body)
}
export function toggleAdmin(id: string) {
  return apiPost<AdminRow>(`/api/platform/platform-admins/${id}/toggle`, {})
}

// --- Audit ---
export interface AuditRow {
  id: string
  actorUserId: string | null
  action: string
  targetType: string | null
  targetId: string | null
  metadata: Record<string, unknown> | null
  criadoEm: string | null
}
export function listAudit(params: Record<string, string | number>) {
  const qs = new URLSearchParams(params as Record<string, string>).toString()
  return apiGet<Paginated<AuditRow>>(`/api/platform/audit-logs?${qs}`)
}
