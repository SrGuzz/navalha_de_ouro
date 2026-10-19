import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Barbearia, Usuario, FidelidadeConfig } from '@/types/domain'

export function useBarbearia(enabled = true) {
  return useQuery({ queryKey: ['barbearia'], queryFn: () => apiGet<Barbearia>('/api/barbearia'), enabled })
}

/** Busca de CEP (ViaCEP pelo servidor): rua, bairro, cidade e UF. */
export function buscarCep(cep: string) {
  return apiGet<{ cep: string; logradouro: string; bairro: string; cidade: string; uf: string }>(
    `/api/cep/${cep.replace(/\D/g, '')}`,
  )
}

export function useUpdateBarbearia() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Barbearia>) => apiPatch<Barbearia>('/api/barbearia', patch),
    // O formulário de dados mostra os erros do endereço nos próprios campos.
    onSuccess: (dados) => {
      if (dados) qc.setQueryData(['barbearia'], dados)
      return qc.invalidateQueries({ queryKey: ['barbearia'] })
    },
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

/** Desativa ou reativa o acesso de alguém da equipe (derruba as sessões ao desativar). */
export function useAcessoUsuario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ativo }: { id: string; ativo: boolean }) => apiPatch<Usuario>(`/api/usuarios/${id}/acesso`, { ativo }),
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
  /** Quanto tempo antes do horário sai o lembrete pelo WhatsApp (minutos). */
  reminderLeadMinutes: number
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

// -- Aparência do site ---------------------------------------------------------

/** Tema da galeria (Configurações › Aparência do site). */
export interface TemaDoSite {
  id: string
  nome: string
  tema: 'escuro' | 'claro' | 'automatico'
  /** null = dourado padrão. */
  corDestaque: string | null
  /** Tema padrão (o visual original): nome e cor fixos, só o modo muda — em qualquer plano; não exclui. */
  padrao: boolean
}

export interface AparenciaConfig {
  /** O que está publicado no site. */
  tema: 'escuro' | 'claro' | 'automatico'
  /** null = dourado padrão. */
  corDestaque: string | null
  /** O plano da barbearia inclui personalizar o visual (Pro). */
  permitido: boolean
  /** Tema da galeria que está no site ('padrao' = Tema padrão). */
  ativoId: string
  /** Quantos temas cabem na galeria, contando o Tema padrão. */
  limite: number
  /** O Tema padrão primeiro, depois os personalizados. */
  temas: TemaDoSite[]
}

export type DadosTema = Pick<TemaDoSite, 'nome' | 'tema' | 'corDestaque'>

export function useAparencia() {
  return useQuery({
    queryKey: ['config-aparencia'],
    queryFn: () => apiGet<AparenciaConfig>('/api/configuracoes/aparencia'),
  })
}

/** Toda ação da galeria devolve a galeria inteira; o site lê a aparência de /api/barbearia. */
function useAcaoDaGaleria<V, R extends AparenciaConfig>(acao: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: acao,
    onSuccess: (dados) => {
      qc.setQueryData(['config-aparencia'], dados)
      qc.invalidateQueries({ queryKey: ['barbearia'] })
    },
  })
}

/** Salva um tema novo (não aplica no site). */
export function useCriarTema() {
  return useAcaoDaGaleria((dados: DadosTema) =>
    apiPost<AparenciaConfig & { criadoId: string }>('/api/configuracoes/aparencia/temas', dados),
  )
}

/** Salva as mudanças de um tema (mesmo o ativo: o site só muda ao aplicar). */
export function useSalvarTema() {
  return useAcaoDaGaleria(({ id, ...dados }: DadosTema & { id: string }) =>
    apiPatch<AparenciaConfig>(`/api/configuracoes/aparencia/temas/${id}`, dados),
  )
}

/** Salva o modo do Tema padrão (escuro, claro ou automático); não aplica no site. */
export function useSalvarTemaPadrao() {
  return useAcaoDaGaleria((tema: TemaDoSite['tema']) => apiPatch<AparenciaConfig>('/api/configuracoes/aparencia/padrao', { tema }))
}

/** Coloca o tema no site ('padrao' = Tema padrão, no modo salvo dele). */
export function useAplicarTema() {
  return useAcaoDaGaleria((temaId: string) => apiPost<AparenciaConfig>('/api/configuracoes/aparencia/aplicar', { temaId }))
}

/** Exclui um tema; se estava no site, o site volta ao Tema padrão. */
export function useExcluirTema() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/configuracoes/aparencia/temas/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['config-aparencia'] })
      qc.invalidateQueries({ queryKey: ['barbearia'] })
    },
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
  depositType: 'fixed' | 'percentage' | null
  depositValue: string
  autoConfirmAfterPayment: boolean
  paymentExpirationMinutes: number
  /** O plano SaaS da barbearia inclui pagamento online? */
  onlinePaymentAllowedByPlan?: boolean
  /** Estado da conta de recebimento — sem nenhum segredo. */
  hasActiveAccount: boolean
  membershipPlanChangePolicy: 'preserve_existing' | 'update_existing'
  /** Ambiente do Asaas desta instalação: de qual conta tirar a chave. */
  asaasEnvironment?: 'sandbox' | 'production'
  /** Conta Asaas conectada (só dados para o dono reconhecê-la). */
  account?: PaymentAccountInfo | null
  /**
   * Venda de planos de assinatura pelo app e, fechada, o motivo: o plano da
   * plataforma sem pagamento online, sem conta conectada ou sem cartão.
   */
  planSales?: { open: boolean; reason: 'plan' | 'no_account' | 'no_card' | null }
}

export interface PaymentAccountInfo {
  provider: string
  name: string | null
  email: string | null
  environment: 'sandbox' | 'production' | null
  pix: boolean
  cartao: boolean
  /** Aviso automático de pagamento cadastrado na conta da barbearia. */
  webhook: boolean
  connectedAt: string | null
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

/** Conecta (ou troca) a conta Asaas do dono. O diálogo mostra o erro no campo. */
export function useConnectPaymentAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (apiKey: string) => apiPost<PaymentSettings>('/api/configuracoes/pagamento/conta', { apiKey }),
    meta: { erroTratado: true },
    onSuccess: (dados) => {
      qc.setQueryData(['config-pagamento'], dados)
      qc.invalidateQueries({ queryKey: ['tenant-readiness'] })
    },
  })
}

/** Formas aceitas na conta conectada. */
export function useUpdatePaymentAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: { pix?: boolean; cartao?: boolean }) =>
      apiPatch<PaymentSettings>('/api/configuracoes/pagamento/conta', patch),
    onSuccess: (dados) => {
      qc.setQueryData(['config-pagamento'], dados)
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
