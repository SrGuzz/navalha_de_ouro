import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { AdminUser } from '@/store/auth-store'
import type { Cliente } from '@/types/domain'
import type { PhoneDiagnostic, PhoneVerificationConfig, VerifyResult } from '@/lib/phoneVerification'
import { encerrarPushDaSessao } from '@/pwa/push'
import { authSnapshot, useAuthStore } from '@/store/auth-store'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

export interface AdminLoginResposta {
  token: string
  user: AdminUser
}

export interface ClienteLoginResposta {
  token: string
  cliente: Cliente
}

export interface CadastroClientePayload {
  nome: string
  email: string
  telefone: string
  cpf: string
  password: string
  verificationToken: string
  emailVerificationToken: string
}

/** Login do painel (equipe) — e-mail + senha. */
export function loginAdmin(email: string, senha: string) {
  return apiPost<AdminLoginResposta>('/api/auth/login', { email, password: senha })
}

/**
 * Confirma uma sessão administrativa sem depender da rota atual. Isso é
 * importante na página pública, onde o cliente e o admin podem ter tokens
 * diferentes armazenados ao mesmo tempo.
 */
export async function meAdminComToken(token: string): Promise<AdminUser> {
  const res = await fetch(`${API_BASE}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (!res.ok) throw new Error('Sessão administrativa inválida.')
  return (await res.json()) as AdminUser
}

/** Login da área do cliente — e-mail OU telefone + senha. */
export function loginCliente(identificador: string, senha: string) {
  return apiPost<ClienteLoginResposta>('/api/auth/cliente/login', { identificador, password: senha })
}

/** Confirma explicitamente o vínculo Google com a senha da conta existente. */
export function vincularGoogleCliente(codigo: string, identificador: string, senha: string) {
  return apiPost<ClienteLoginResposta>('/api/auth/cliente/google/vincular', { codigo, identificador, password: senha })
}

/** Checa o e-mail do cadastro (formato RFC, DNS e se já há conta nesta barbearia). 422 quando inválido. */
export function checkEmailCliente(email: string) {
  return apiPost<{ valid: boolean }>('/api/auth/cliente/email/check', { email })
}

/** Envia o código de confirmação para o e-mail do cadastro. */
export function sendEmailCodeCliente(email: string) {
  return apiPost<{ message: string; resendAfter: number }>('/api/auth/cliente/email/send', { email })
}

/** Confere o código do e-mail; devolve o token que o cadastro exige. */
export function verifyEmailCodeCliente(email: string, code: string) {
  return apiPost<{ verified: boolean; verificationToken: string }>('/api/auth/cliente/email/verify', { email, code })
}

/** Auto-cadastro do cliente — cria a conta e já devolve o token. */
export function registrarCliente(payload: CadastroClientePayload) {
  return apiPost<ClienteLoginResposta>('/api/auth/cliente/registrar', payload)
}

export interface AtualizarPerfilPayload {
  nome: string
  email: string
  telefone?: string | null
  /** Só dígitos; enviado quando o cliente completa/edita o CPF. */
  cpf?: string
  /** Em branco = mantém a senha atual. */
  password?: string
  /** Senha vigente — exigida pelo backend ao trocar a senha de uma conta que já tem uma. */
  senhaAtual?: string
  /** Obrigatório ao incluir, trocar ou confirmar um telefone ainda não verificado. */
  verificationToken?: string
}

/** O cliente edita os próprios dados (rota autenticada — usa o token da sessão). */
export function atualizarPerfilCliente(payload: AtualizarPerfilPayload) {
  return apiPatch<Cliente>('/api/auth/cliente/me', payload)
}

/** Provider/canal usados pela confirmação de telefone da conta do cliente. */
export function fetchPhoneVerificationConfig() {
  return apiGet<PhoneVerificationConfig>('/api/phone-verification/config')
}

export function sendPhoneVerificationCode(phone: string) {
  return apiPost<{ message: string }>('/api/phone-verification/send', { phone })
}

export function reportPhoneVerificationDiagnostic(diagnostic: PhoneDiagnostic) {
  return apiPost<{ ok: boolean }>('/api/phone-verification/diagnostic', diagnostic)
}

export function verifyPhoneVerificationCode(phone: string, credential: { code?: string; idToken?: string }) {
  return apiPost<VerifyResult>('/api/phone-verification/verify', { phone, ...credential })
}

export interface RedefinirSenhaPayload {
  email: string
  token: string
  password: string
}

/**
 * Resposta do "esqueci a senha" (igual exista ou não a conta). `jaEnviado`:
 * pedido repetido antes do intervalo, nenhum e-mail novo saiu e o link anterior
 * continua valendo. `reenviarEm`: segundos até poder pedir outro.
 */
export interface RespostaPedidoReset {
  message: string
  jaEnviado?: boolean
  reenviarEm?: number
}

/** "Esqueci a senha" — cliente: envia o link de redefinição por e-mail. */
export function solicitarResetSenhaCliente(email: string) {
  return apiPost<RespostaPedidoReset>('/api/auth/cliente/password/forgot', { email })
}

/** "Esqueci a senha" — cliente: define a nova senha a partir do token do e-mail. */
export function redefinirSenhaCliente(payload: RedefinirSenhaPayload) {
  return apiPost<{ message: string }>('/api/auth/cliente/password/reset', payload)
}

/** "Esqueci a senha" — painel (dono/equipe): envia o link por e-mail. */
export function solicitarResetSenhaAdmin(email: string) {
  return apiPost<RespostaPedidoReset>('/api/auth/password/forgot', { email })
}

/** "Esqueci a senha" — painel: define a nova senha a partir do token do e-mail. */
export function redefinirSenhaAdmin(payload: RedefinirSenhaPayload) {
  return apiPost<{ message: string }>('/api/auth/password/reset', payload)
}

/** Para onde o login com Google leva: área do cliente, painel da equipe ou cadastro de barbearia. */
export type DestinoGoogle = 'cliente' | 'equipe' | 'cadastro'

/** Diz se o login com Google está configurado no backend (.env preenchido). */
export function googleStatus(destino: DestinoGoogle = 'cliente') {
  return apiGet<{ ativo: boolean }>(destino === 'cadastro' ? '/api/onboarding/google/status' : '/api/auth/google/status')
}

/** URL (no backend) que inicia o OAuth do Google — navegação de página inteira. */
export function googleRedirectUrl(destino: DestinoGoogle = 'cliente'): string {
  if (destino === 'cadastro') return `${API_BASE}/api/onboarding/google/redirect`
  return `${API_BASE}/api/auth/google/redirect${destino === 'equipe' ? '?para=equipe' : ''}`
}

/** Busca a conta do cliente com um token específico (usado no retorno do Google). */
export async function meClienteComToken(token: string): Promise<Cliente> {
  const res = await fetch(`${API_BASE}/api/auth/cliente/me`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (!res.ok) throw new Error('Não foi possível carregar sua conta.')
  return (await res.json()) as Cliente
}

// O backend responde 204 no logout (sem corpo JSON); ignoramos qualquer falha
// porque a sessão local é limpa de qualquer forma pelo chamador.
/** Modo do painel de quem está logado (escuro, claro ou automático); vale em qualquer aparelho. */
export function salvarModoDoPainel(temaPainel: NonNullable<AdminUser['temaPainel']>) {
  return apiPatch<AdminUser>('/api/auth/me/preferencias', { temaPainel })
}

// Antes de encerrar o token, tira as notificações do app deste aparelho.
export async function logoutAdmin() {
  const snapshot = authSnapshot('admin')
  await useAuthStore.getState().clearAdmin(snapshot)
  // Push cleanup is auxiliary; a stalled browser/provider must not prevent
  // revoking the root/derived family on the server.
  void encerrarPushDaSessao(snapshot.token)
  if (snapshot.token) await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${snapshot.token}`, Accept: 'application/json', 'Content-Type': 'application/json' }, body: '{}', credentials: 'omit' }).catch(() => undefined)
}

export async function logoutCliente() {
  const snapshot = authSnapshot('cliente')
  await useAuthStore.getState().clearCliente(snapshot)
  await encerrarPushDaSessao(snapshot.token)
  if (snapshot.token) await fetch(`${API_BASE}/api/auth/cliente/logout`, { method: 'POST', headers: { Authorization: `Bearer ${snapshot.token}`, Accept: 'application/json', 'Content-Type': 'application/json' }, body: '{}', credentials: 'omit' }).catch(() => undefined)
}
