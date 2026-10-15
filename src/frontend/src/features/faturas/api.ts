import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPost, apiPut } from '@/lib/http'

/** Mensalidade barbearia → plataforma (cobrança do SaaS, não é nota fiscal). */

export type BillingType = 'PIX' | 'BOLETO' | 'CREDIT_CARD'
/** Forma disponível numa cobrança: as três ou UNDEFINED (o pagador escolhe). */
export type AvailableMethod = BillingType | 'UNDEFINED'
export type InvoiceStatus = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded'
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'canceled' | 'expired' | 'incomplete'
export type RestrictionReason =
  | 'past_due_grace'
  | 'canceled_until_period_end'
  | 'past_due'
  | 'suspended_financial'
  | 'suspended_admin'
  | 'canceled'
  | 'expired'
  | 'incomplete'

export interface BillingStatus {
  access: boolean
  reason: RestrictionReason | null
  graceEndsAt: string | null
  /** Vem do papel autenticado no servidor (não do perfil visual). */
  canManage: boolean
  /** Nome da matriz que paga a mensalidade desta unidade (null = paga a própria). */
  coberta?: string | null
}

export interface Invoice {
  id: string
  amount: string
  status: InvoiceStatus
  dueAt: string | null
  paidAt: string | null
  cancelledAt: string | null
  expiredAt: string | null
  refundedAt: string | null
  periodStart: string | null
  periodEnd: string | null
  /** Forma da emissão (fixa; null = registro antigo sem informação). */
  issuedMethod: AvailableMethod | null
  /** Forma disponível agora na cobrança (só em faturas abertas). */
  availableMethod: AvailableMethod | null
  /** Forma efetivamente usada — só o que o provedor confirmou. */
  paidMethod: BillingType | null
  paidCard: { brand: string | null; last4: string } | null
  invoiceUrl: string | null
  bankSlipUrl: string | null
  cardCharge: 'processing' | 'verifying' | 'failed' | null
  cardChargeError: string | null
  createdAt: string | null
  /** 'extra' = cobrança avulsa da AW Code (não é mensalidade). */
  purpose?: 'subscription' | 'extra'
  description?: string | null
  planName?: string | null
  /** null = cobrança extra (não pertence a contrato). */
  currentContract?: boolean | null
  history?: InvoiceEvent[]
}

export interface InvoiceEvent {
  type: string
  fromMethod: AvailableMethod | null
  toMethod: AvailableMethod | null
  card: { brand: string | null; last4: string } | null
  actor: string
  message: string | null
  at: string | null
}

export interface PaymentInstructions {
  available: boolean
  pix?: { qrCode: string | null; copyPaste: string; expiresAt: string | null } | null
  boleto?: { digitableLine: string; url: string | null } | null
}

export interface InvoiceDetail extends Invoice {
  instructions: PaymentInstructions
}

export interface PaymentMethod {
  preferred: BillingType
  card: { brand: string | null; last4: string | null } | null
  authorizedAt: string | null
}

export interface BillingProfile {
  complete: boolean
  name: string | null
  email: string | null
  /** Sempre mascarado pelo servidor. */
  document: string | null
  hasDocument: boolean
  postalCode: string | null
  addressNumber: string | null
  phone: string | null
}

export interface BillingOverview {
  access: boolean
  restriction: { access: boolean; reason: RestrictionReason | null; graceEndsAt: string | null }
  subscription: {
    id: string
    status: SubscriptionStatus
    trialEndsAt: string | null
    currentPeriodStart: string | null
    currentPeriodEnd: string | null
    gracePeriodEndsAt: string | null
    cancelledAt: string | null
    nextDueAt: string | null
    recurrenceReady: boolean
    setupIssue: 'pending' | 'missing_billing_data' | 'provider_error' | null
    /** Rebaixamento agendado para o fim do período pago. */
    scheduledChange?: { planId: string; planName: string | null; effectiveAt: string | null } | null
  } | null
  plan: {
    id: string
    nome: string
    preco: string
    /** O que a barbearia paga por período (valor combinado com a AW Code, se houver). */
    valorCobrado?: string
    valorCombinado?: boolean
    billingInterval: 'monthly' | 'yearly'
    free: boolean
  } | null
  paymentMethod: PaymentMethod
  billingProfile: BillingProfile
  /** Filial paga pela matriz da rede: a mensalidade e as faturas ficam no painel da matriz. */
  coberta?: { matrizNome: string | null } | null
  /** Matriz: unidades cuja mensalidade está incluída na dela. */
  unidadesCobertas?: string[]
}

export interface InvoicePage {
  data: Invoice[]
  meta: { currentPage: number; lastPage: number; perPage: number; total: number }
}

export interface BillingProfileInput {
  name: string
  email: string
  cpfCnpj: string
  postalCode: string
  addressNumber: string
  phone: string
}

export interface CardInput {
  number: string
  holderName: string
  expiryMonth: string
  expiryYear: string
  ccv: string
}

export interface PaymentMethodInput {
  billingType: BillingType
  consent?: boolean
  card?: CardInput
}

export interface PayInput {
  method: BillingType
  consent?: boolean
  /** Cartão só para esta fatura (não é salvo nem vira o da assinatura). */
  card?: CardInput
}

export interface PayResult {
  /** ready = instruções PIX/boleto prontas; paid/verifying/failed = cartão. */
  state: 'ready' | 'paid' | 'verifying' | 'failed'
  message: string
  instructions?: PaymentInstructions
  invoice: Invoice
}

/** Bloqueio da troca de plano decidido pelo servidor (código + texto para o dono). */
export interface PlanBlocker {
  code: 'price_on_request' | 'over_limit' | 'missing_billing_data' | string
  message: string
}

/** Plano oferecido na troca, com o efeito calculado para esta barbearia. */
export interface PlanOption {
  id: string
  nome: string
  /** null = sob consulta. */
  preco: string | null
  priceOnRequest: boolean
  billingInterval: 'monthly' | 'yearly'
  maxBarbers: number | null
  maxUsers: number | null
  maxClients: number | null
  maxWhatsappMessages: number | null
  /** Recursos do plano (online_payments, custom_whatsapp, advanced_reports…). */
  features: string[]
  current: boolean
  /** Plano atual com valor combinado com a AW Code: o valor cobrado de fato. */
  chargedPrice?: string | null
  /** Escolher este plano agenda a troca para o fim do período já pago. */
  schedules: boolean
  blockers: PlanBlocker[]
  /** Recursos do plano atual que este não tem. */
  losses: string[]
  notices: string[]
  /** Quando a troca vale e como fica a cobrança. */
  effect: string
}

export interface PlanOptions {
  currentPlanId: string | null
  /** Troca indisponível agora (mensalidade em atraso, suspensa…). */
  blocked: { reason: string; message: string } | null
  billingComplete: boolean
  /** Rebaixamento já agendado (só dá para cancelar antes de escolher outro). */
  scheduled: { planId: string; nome: string; effectiveAt: string } | null
  plans: PlanOption[]
}

export const billingKeys = {
  status: ['billing-status'] as const,
  overview: ['billing'] as const,
  plans: ['billing-plans'] as const,
  invoices: (page: number) => ['billing-invoices', page] as const,
  invoice: (id: string) => ['billing-invoice', id] as const,
}

/** Situação de acesso (qualquer membro da equipe). Sem polling: reavalia em foco/evento. */
export function useBillingStatus(enabled: boolean) {
  return useQuery({
    queryKey: billingKeys.status,
    queryFn: () => apiGet<BillingStatus>('/api/billing/status'),
    enabled,
    staleTime: 30_000,
    retry: 1,
    // Volta de outra aba (ex.: pagou pelo link da fatura): reavalia o acesso.
    refetchOnWindowFocus: true,
  })
}

export function useBillingOverview() {
  return useQuery({
    queryKey: billingKeys.overview,
    queryFn: () => apiGet<BillingOverview>('/api/billing'),
    refetchOnWindowFocus: true,
  })
}

export function useInvoices(page: number) {
  return useQuery({
    queryKey: billingKeys.invoices(page),
    queryFn: () => apiGet<InvoicePage>(`/api/billing/invoices?page=${page}`),
    placeholderData: keepPreviousData,
  })
}

/**
 * Detalhe + instruções. `acompanhar` consulta de novo a cada 10s enquanto a
 * fatura está aberta na tela (o servidor limita a consulta ao provedor a 1 a
 * cada 30s); quem chama desliga ao fechar ou ao estourar o tempo.
 */
export function useInvoice(id: string | null, acompanhar: boolean) {
  return useQuery({
    queryKey: billingKeys.invoice(id ?? ''),
    queryFn: () => apiGet<InvoiceDetail>(`/api/billing/invoices/${id}`),
    enabled: !!id,
    refetchInterval: (q) => {
      const st = q.state.data?.status
      return acompanhar && (st === 'pending' || st === 'expired') ? 10_000 : false
    },
  })
}

/** Planos para a troca: só busca com o diálogo aberto (o efeito depende do uso atual). */
export function useBillingPlans(enabled: boolean) {
  return useQuery({
    queryKey: billingKeys.plans,
    queryFn: () => apiGet<PlanOptions>('/api/billing/plans'),
    enabled,
    staleTime: 0,
  })
}

/**
 * Troca o plano da plataforma. Recursos e limites do plano afetam várias telas
 * (pagamento online, WhatsApp, equipe, relatórios): recarrega tudo.
 */
export function useChangePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (saasPlanId: string) =>
      apiPost<{ message: string; effect: string; scheduled: boolean }>('/api/billing/plan', { saasPlanId }),
    meta: { erroTratado: true },
    onSuccess: () => qc.invalidateQueries(),
  })
}

/** Desiste do rebaixamento agendado (o plano atual continua). */
export function useCancelScheduledPlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiDelete('/api/billing/plan/scheduled'),
    onSuccess: () => qc.invalidateQueries(),
  })
}

/** Recarrega tudo o que depende da situação financeira (inclui liberar o painel). */
function useInvalidarBilling() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: billingKeys.overview }),
      qc.invalidateQueries({ queryKey: billingKeys.status }),
      qc.invalidateQueries({ queryKey: ['billing-invoices'] }),
      qc.invalidateQueries({ queryKey: ['billing-invoice'] }),
    ])
}

export function useUpdateBillingProfile() {
  const invalidar = useInvalidarBilling()
  return useMutation({
    mutationFn: (input: BillingProfileInput) =>
      apiPut<{ message: string; billingProfile: BillingProfile }>('/api/billing/profile', input),
    meta: { erroTratado: true },
    onSuccess: () => invalidar(),
  })
}

export function useUpdatePaymentMethod() {
  const invalidar = useInvalidarBilling()
  return useMutation({
    mutationFn: (input: PaymentMethodInput) =>
      apiPost<{ message: string; paymentMethod: PaymentMethod }>('/api/billing/payment-method', input),
    meta: { erroTratado: true },
    onSuccess: () => invalidar(),
  })
}

/** Escolher como pagar UMA fatura (só ela; a preferência da assinatura não muda). */
export function usePayInvoice(id: string | null) {
  const invalidar = useInvalidarBilling()
  return useMutation({
    mutationFn: (input: PayInput) => apiPost<PayResult>(`/api/billing/invoices/${id}/pay`, input),
    meta: { erroTratado: true },
    onSettled: () => invalidar(),
  })
}
