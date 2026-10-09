import { apiGet, apiPost } from '@/lib/http'
import type { PhoneDiagnostic, PhoneVerificationConfig } from '@/lib/phoneVerification'
import type { AdminUser } from '@/store/auth-store'

export interface OnboardingPlan {
  id: string
  nome: string
  /** null quando o plano é sob consulta (valor combinado com cada empresa). */
  preco: string | null
  priceOnRequest: boolean
  billingInterval: string
  trialDays: number
  maxBarbers: number | null
  maxUsers: number | null
  /** Clientes que a barbearia pode ter (null = ilimitado). */
  maxClients?: number | null
  /** Mensagens de WhatsApp/mês pela conta da plataforma; null = ilimitado, 0 = não inclui. */
  maxWhatsappMessages?: number | null
  /** Plano com mais assinaturas em uso (destaque "Mais popular"). */
  popular?: boolean
  features: string[]
}

export function fetchPlans() {
  return apiGet<OnboardingPlan[]>('/api/onboarding/plans')
}

export function fetchTerms() {
  return apiGet<{ termsVersion: string; privacyVersion: string }>('/api/onboarding/terms')
}

export interface SubdomainCheck {
  subdomain: string
  available: boolean
  reason: string | null
}
export function checkSubdomain(subdomain: string) {
  return apiPost<SubdomainCheck>('/api/onboarding/subdomain/check', { subdomain })
}

/**
 * Checa o e-mail no servidor (formato RFC + DNS do domínio; 422 quando
 * inválido) e diz se ele já é de quem tem barbearia (nova unidade sem teste).
 */
export function checkEmail(email: string) {
  return apiPost<{ valid: boolean; jaTemBarbearia?: boolean }>('/api/onboarding/email/check', { email })
}

/** Envia o código de confirmação para o e-mail. 429 com `retryAfter` se ainda não pode reenviar. */
export function sendEmailCode(email: string) {
  return apiPost<{ message: string; resendAfter: number }>('/api/onboarding/email/send', { email })
}

/** Confere o código do e-mail; devolve o token que o cadastro exige. */
export function verifyEmailCode(email: string, code: string) {
  return apiPost<{ verified: boolean; verificationToken: string }>('/api/onboarding/email/verify', { email, code })
}

/** Provider ativo de verificação (fonte única no backend). */
export function fetchPhoneConfig() {
  return apiGet<PhoneVerificationConfig>('/api/onboarding/phone/config')
}

export function sendPhoneCode(telefone: string) {
  return apiPost<{ message: string }>('/api/onboarding/phone/send', { telefone })
}

export function reportPhoneDiagnostic(diagnostic: PhoneDiagnostic) {
  return apiPost<{ ok: boolean }>('/api/onboarding/phone/diagnostic', diagnostic)
}

/**
 * Confirma a verificação no backend. A credencial depende do provider: WhatsApp
 * envia { code }; Firebase envia { idToken }. O backend valida e devolve o token
 * de uso único.
 */
export function verifyPhone(telefone: string, credencial: { code?: string; idToken?: string }) {
  return apiPost<{ verified: boolean; verificationToken: string }>(
    '/api/onboarding/phone/verify',
    { telefone, ...credencial },
  )
}

export interface RegisterPayload {
  /** Senha opcional só para quem confirmou o e-mail com o Google. */
  owner: { nome: string; email: string; telefone: string; password?: string; password_confirmation?: string }
  barbearia: { nome: string; subdomain: string }
  saasPlanId: string
  verificationToken: string
  emailVerificationToken: string
  acceptedTerms: boolean
  termsVersion: string
  privacyVersion: string
  /** Planos pagos: preferência da mensalidade e documento do responsável. */
  billingType?: 'PIX' | 'BOLETO' | 'CREDIT_CARD'
  billingDocument?: string
}
export interface RegisterResponse {
  mode: 'handoff' | 'provisioning'
  tenant: { id: string; nome: string; subdomain: string }
  handoffToken?: string
  redirectUrl?: string
  provisioningToken?: string
}
export function registerTenant(payload: RegisterPayload) {
  return apiPost<RegisterResponse>('/api/onboarding/register', payload)
}

export type ProvisioningStepState = 'done' | 'current' | 'pending' | 'failed'
export interface ProvisioningStep {
  key: string
  label: string
  description: string
  state: ProvisioningStepState
  /** Subetapa em andamento (só na etapa atual). */
  detail: string | null
}
export interface ProvisioningStatus {
  status: string
  statusLabel: string
  ready: boolean
  failed: boolean
  /** A última tentativa não passou e o sistema vai tentar de novo sozinho. */
  retrying: boolean
  tenant: { nome: string; subdomain: string }
  domain: string
  steps: ProvisioningStep[]
  loginUrl: string | null
  siteUrl: string | null
  startedAt: string | null
  completedAt: string | null
  updatedAt: string | null
}
export function fetchProvisioningStatus(token: string) {
  return apiGet<ProvisioningStatus>(`/api/onboarding/provisioning/${encodeURIComponent(token)}`)
}

/** Troca o código de handoff pela sessão do owner (executado no destino). */
export function exchangeHandoff(code: string) {
  return apiPost<{ token: string; user: AdminUser }>('/api/onboarding/handoff', { code })
}

/** Endereço da barbearia → link do login do painel (404 quando não existe). */
export function buscarBarbearia(subdomain: string) {
  return apiGet<{ nome: string; loginUrl: string }>(`/api/onboarding/barbearias/${encodeURIComponent(subdomain)}`)
}

/** Envia por e-mail o link do painel das barbearias desse e-mail (resposta sempre igual). */
export function lembrarAcesso(email: string) {
  return apiPost<{ message: string }>('/api/onboarding/lembrar-acesso', { email })
}

/** O celular já é de quem tem barbearia? (então a nova unidade não tem teste grátis) */
export function checkPhone(telefone: string) {
  return apiPost<{ valid: boolean; jaTemBarbearia?: boolean }>('/api/onboarding/phone/check', { telefone })
}

/** O CPF/CNPJ já é responsável por outra barbearia? */
export function checkDocument(documento: string) {
  return apiPost<{ valid: boolean; jaTemBarbearia?: boolean }>('/api/onboarding/document/check', { documento })
}

/** Troca o código do retorno do Google pelo nome e e-mail já confirmado (uso único). */
export function googleHandoff(code: string) {
  return apiPost<{ nome: string; email: string; emailVerificationToken: string }>('/api/onboarding/google/handoff', { code })
}
