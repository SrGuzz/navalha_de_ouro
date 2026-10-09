import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Barbearia, Usuario, FidelidadeConfig } from '@/types/domain'

export function useBarbearia(enabled = true) {
  return useQuery({ queryKey: ['barbearia'], queryFn: () => apiGet<Barbearia>('/api/barbearia'), enabled })
}

export function useUpdateBarbearia() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Barbearia>) => apiPatch<Barbearia>('/api/barbearia', patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['barbearia'] }),
  })
}

export interface UsuarioPayload {
  nome: string
  email: string
  perfil: Usuario['perfil']
  barbeiroId?: string | null
  /** Em branco na edição = mantém a senha atual. */
  senha?: string | null
}

export function useUsuarios() {
  return useQuery({ queryKey: ['usuarios'], queryFn: () => apiGet<Usuario[]>('/api/usuarios') })
}

export function useCreateUsuario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: UsuarioPayload) => apiPost<Usuario>('/api/usuarios', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
  })
}

export function useUpdateUsuario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: UsuarioPayload }) =>
      apiPatch<Usuario>(`/api/usuarios/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
  })
}

// -- Prontidão do tenant (Primeiros passos, derivada dos dados no backend) -----

export interface TenantReadiness {
  checks: {
    profile_configured: boolean
    has_active_service: boolean
    has_active_barber: boolean
    schedule_configured: boolean
    whatsapp_ready: boolean
    payment_ready: boolean
    booking_ready: boolean
  }
  bookingReady: boolean
  completed: boolean
}

export function useTenantReadiness() {
  return useQuery({
    queryKey: ['tenant-readiness'],
    queryFn: () => apiGet<TenantReadiness>('/api/tenant/readiness'),
  })
}

// -- Regras de agendamento (persistidas em colunas do tenant) ------------------

export interface AppointmentSettings {
  minAdvanceMinutes: number
  maxAdvanceDays: number
  slotMinutes: number
  allowCancellation: boolean
  cancellationLimitHours: number
  allowReschedule: boolean
  allowNoPreference: boolean
  requireVerifiedPhone: boolean
}

export function useAppointmentSettings() {
  return useQuery({
    queryKey: ['config-agendamento'],
    queryFn: () => apiGet<AppointmentSettings>('/api/configuracoes/agendamento'),
  })
}

export function useFidelidadeSettings() {
  return useQuery({
    queryKey: ['config-fidelidade'],
    queryFn: () => apiGet<FidelidadeConfig>('/api/configuracoes/fidelidade'),
  })
}

export function useUpdateFidelidadeSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<FidelidadeConfig>) => apiPatch<FidelidadeConfig>('/api/configuracoes/fidelidade', patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config-fidelidade'] })
      qc.invalidateQueries({ queryKey: ['barbearia'] })
    },
  })
}

export function useUpdateAppointmentSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<AppointmentSettings>) =>
      apiPatch<AppointmentSettings>('/api/configuracoes/agendamento', patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config-agendamento'] })
      qc.invalidateQueries({ queryKey: ['tenant-readiness'] })
    },
  })
}

// -- Pagamento online ----------------------------------------------------------

export interface PaymentSettings {
  onlinePaymentEnabled: boolean
  requireDeposit: boolean
  depositType: 'fixed' | 'percent' | null
  depositValue: string
  autoConfirmAfterPayment: boolean
  paymentExpirationMinutes: number
  /** O plano SaaS da barbearia inclui pagamento online? */
  onlinePaymentAllowedByPlan?: boolean
  /** Estado da conta de recebimento — sem nenhum segredo. */
  hasActiveAccount: boolean
  membershipPlanChangePolicy: 'preserve_existing' | 'update_existing'
}

export function usePaymentSettings() {
  return useQuery({
    queryKey: ['config-pagamento'],
    queryFn: () => apiGet<PaymentSettings>('/api/configuracoes/pagamento'),
  })
}

export function useUpdatePaymentSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<PaymentSettings>) =>
      apiPatch<PaymentSettings>('/api/configuracoes/pagamento', patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config-pagamento'] })
      qc.invalidateQueries({ queryKey: ['tenant-readiness'] })
    },
  })
}

// -- WhatsApp ------------------------------------------------------------------

export interface WhatsAppSettings {
  mode: 'platform' | 'tenant'
  /** Envio ativo de fato (credenciais da central ou conta própria ativa). */
  configured?: boolean
  canUseCustom: boolean
  account: { status: string; phoneNumber: string | null; displayName: string | null } | null
  usage: { used: number; limit: number | null }
  recentErrors: number
}

export function useWhatsAppSettings() {
  return useQuery({
    queryKey: ['config-whatsapp'],
    queryFn: () => apiGet<WhatsAppSettings>('/api/configuracoes/whatsapp'),
  })
}

export function useUpdateWhatsAppSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: { mode: 'platform' | 'tenant' }) =>
      apiPatch<WhatsAppSettings>('/api/configuracoes/whatsapp', patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config-whatsapp'] })
      qc.invalidateQueries({ queryKey: ['tenant-readiness'] })
    },
  })
}

// -- Proteção contra faltas ------------------------------------------------------

export interface ProtecaoFaltasConfig {
  /** Quem paga sinal online para agendar: ninguém, todos ou quem já faltou. */
  sinalObrigatorio: 'nao' | 'todos' | 'faltosos'
  faltasParaSinal: number
  /** null = não bloqueia automaticamente. */
  faltasParaBloqueio: number | null
  /** Cancelamento depois do prazo: recusado ou permitido retendo o sinal. */
  cancelamentoTardio: 'bloquear' | 'reter_sinal'
  /** Somente leitura: prazo das Regras de agendamento. */
  cancellationLimitHours: number
  pagamentoOnlineAtivo: boolean
}

export function useProtecaoFaltas() {
  return useQuery({
    queryKey: ['config-protecao'],
    queryFn: () => apiGet<ProtecaoFaltasConfig>('/api/configuracoes/protecao'),
  })
}

export function useUpdateProtecaoFaltas() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<ProtecaoFaltasConfig>) => apiPatch<ProtecaoFaltasConfig>('/api/configuracoes/protecao', patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['config-protecao'] }),
  })
}
