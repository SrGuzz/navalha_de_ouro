import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost, apiPut } from '@/lib/http'

/** Mensalidade barbearia → plataforma (cobrança do SaaS, não é nota fiscal). */

export type BillingType = 'PIX' | 'BOLETO' | 'CREDIT_CARD'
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
  /** Forma prevista na emissão (null = a cobrança aceita qualquer forma). */
  expectedMethod: BillingType | null
  /** Forma efetivamente usada, informada pelo provedor. */
  paidMethod: BillingType | null
  invoiceUrl: string | null
  bankSlipUrl: string | null
  cardCharge: 'processing' | 'verifying' | 'failed' | null
  cardChargeError: string | null
  createdAt: string | null
  planName?: string | null
  currentContract?: boolean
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
  } | null
  plan: { id: string; nome: string; preco: string; billingInterval: 'monthly' | 'yearly'; free: boolean } | null
  paymentMethod: PaymentMethod
  billingProfile: BillingProfile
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

export interface PayResult {
  state: 'paid' | 'verifying' | 'failed'
  message: string
  invoice: Invoice
}

export const billingKeys = {
  status: ['billing-status'] as const,
  overview: ['billing'] as const,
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

export function usePayInvoiceWithCard() {
  const invalidar = useInvalidarBilling()
  return useMutation({
    mutationFn: (id: string) => apiPost<PayResult>(`/api/billing/invoices/${id}/pay-with-card`, {}),
    meta: { erroTratado: true },
    onSettled: () => invalidar(),
  })
}
