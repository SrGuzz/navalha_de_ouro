import { useAuthStore, authContext, authSnapshot, authIsCurrent, type AuthSnapshot } from '@/store/auth-store'

// Base da API. Vazio (padrão) = caminhos relativos interceptados pelo MSW em dev.
// Defina VITE_API_URL (ex.: http://localhost:8000) para consumir o backend
// Laravel real; nesse caso o MSW é desligado (ver main.tsx).
const API_BASE = import.meta.env.VITE_API_URL ?? ''

function url(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path
}

/** Junta o header de autenticação (quando há sessão) aos headers informados. */
function comAuth(snapshot: AuthSnapshot, headers: Record<string, string> = {}): Record<string, string> {
  const token = snapshot.token
  return token ? { ...headers, Authorization: `Bearer ${token}` } : headers
}

/**
 * Erro de API com o STATUS HTTP preservado. Sem isto o app não conseguia
 * distinguir 401/403/422/429/500 (só tinha a mensagem) — necessário para tratar
 * conflito de agendamento (409/422), sem permissão (403), rate limit (429) etc.
 * Estende Error, então `instanceof Error` e `.message` continuam válidos.
 */
export class ApiError extends Error {
  readonly status: number
  readonly errors?: Record<string, string[]>
  /** Código de domínio do backend (ex.: `subscription_inactive`), quando houver. */
  readonly code?: string

  constructor(status: number, message: string, errors?: Record<string, string[]>, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errors = errors
    this.code = code
  }
}

/** 403 da mensalidade em aberto — distinto de "sem permissão" (403) e de sessão expirada (401). */
export const SUBSCRIPTION_INACTIVE = 'subscription_inactive'
/** Disparado quando a API recusa por assinatura inativa: o painel reavalia o acesso. */
export const SUBSCRIPTION_INACTIVE_EVENT = 'saas:subscription-inactive'

export function assinaturaInativa(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.code === SUBSCRIPTION_INACTIVE
}

/**
 * Mensagem amigável e DIFERENCIADA por tipo de erro (P6): validação, sem
 * permissão, conflito, rate limit, indisponibilidade, inesperado. Usa o status
 * do ApiError; erros de rede (sem status) caem no genérico de conexão.
 */
export function mensagemErro(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 401:
        return 'Sua sessão expirou. Entre novamente.'
      case 403:
        if (error.code === SUBSCRIPTION_INACTIVE) {
          return 'A mensalidade da barbearia está pendente. Regularize em Faturas para voltar a usar o painel.'
        }
        // O motivo escrito pelo backend ("Você só pode alterar a sua própria
        // conta.") explica mais que o genérico.
        return mensagemDoBackend(error) ?? 'Você não tem permissão para acessar isto.'
      case 404:
        return mensagemDoBackend(error) ?? 'Não encontramos o que você procura.'
      case 409:
        return mensagemDoBackend(error) ?? 'Isto conflita com o estado atual. Atualize e tente de novo.'
      case 422:
        return error.message || 'Alguns dados são inválidos.'
      case 429: {
        // Mensagem própria do backend (ex.: "Aguarde 42 segundos para pedir
        // outro código.") é mais útil que o genérico; o texto padrão do
        // framework ("Too Many Attempts.") não.
        const doBackend = mensagemDoBackend(error)
        return doBackend && !/too many attempts/i.test(doBackend)
          ? doBackend
          : 'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.'
      }
      case 503:
        // O backend usa 503 para "recurso não configurado" com mensagem
        // específica e segura (ex.: "A barbearia ainda não configurou uma conta
        // de recebimento."). Sem ela, o usuário só via o genérico e não sabia o
        // motivo. Proxy/manutenção (sem JSON) continua no texto genérico.
        return mensagemDoBackend(error) ?? INDISPONIVEL
      case 500:
      case 502:
      case 504:
        return INDISPONIVEL
    }
    return mensagemDoBackend(error) ?? 'Não foi possível concluir. Tente novamente.'
  }
  // Falha de rede do fetch ("Failed to fetch") e resposta que não é JSON não
  // têm texto útil; erros lançados pelo próprio app já vêm em português.
  if (error instanceof TypeError) return 'Não foi possível conectar. Verifique sua internet e tente novamente.'
  if (error instanceof SyntaxError) return INDISPONIVEL
  if (error instanceof Error && error.message.trim()) return error.message
  return 'Não foi possível concluir. Tente novamente.'
}

const INDISPONIVEL = 'Serviço temporariamente indisponível. Tente novamente em instantes.'

/**
 * Mensagem escrita pelo backend, ou null quando só há o texto padrão (`Erro 503`,
 * gerado quando a resposta não tem JSON) ou o genérico do framework.
 */
function mensagemDoBackend(error: ApiError): string | null {
  const msg = error.message.trim()
  if (!msg || /^Erro \d{3}$/.test(msg) || TEXTOS_PADRAO_DO_FRAMEWORK.test(msg)) return null
  return msg
}

/** Textos padrão (em inglês) do Laravel/proxy: nunca chegam à tela. */
const TEXTOS_PADRAO_DO_FRAMEWORK =
  /^(Service Unavailable|Server Error|Not Found|Forbidden|Unauthorized|Unauthenticated\.?|This action is unauthorized\.?|Too Many Attempts\.?|Method Not Allowed|Bad Gateway|Gateway Timeout|No query results for model.*)$/i

async function toError(res: Response): Promise<ApiError> {
  // Extrai a mensagem e o bag de validação do corpo (Laravel: { message, errors });
  // cai para um texto genérico se a resposta não tiver JSON.
  let message = `Erro ${res.status}`
  let errors: Record<string, string[]> | undefined
  let code: string | undefined
  try {
    const body = (await res.json()) as { message?: string; errors?: Record<string, string[]>; code?: unknown }
    if (body?.message) message = body.message
    if (body?.errors) errors = body.errors
    if (typeof body?.code === 'string') code = body.code
  } catch {
    // resposta sem corpo JSON
  }
  return new ApiError(res.status, message, errors, code)
}

/**
 * 401 = token expirado/inválido. Limpa a sessão do CONTEXTO atual (o token é
 * escolhido por caminho — ver getAuthToken). Como os guards assinam essa sessão
 * no store, limpá-la faz o guard re-renderizar e redirecionar para o login certo
 * — sem navegação forçada nem loop (o próprio login usa 422, não 401). Nunca
 * mexe em sessões de outro contexto.
 */
async function limparSessaoPorContexto(snapshot: AuthSnapshot): Promise<void> {
  if (!authIsCurrent(snapshot)) return
  const s = useAuthStore.getState()
  if (snapshot.context === 'platform') await s.clearPlatform(snapshot)
  else if (snapshot.context === 'admin') await s.clearAdmin(snapshot)
  else await s.clearCliente(snapshot)
}

/** Avisa o painel (sem navegar daqui): ele decide entre área restrita e aviso à equipe. */
function avisarAssinaturaInativa(erro: ApiError): void {
  if (typeof window === 'undefined' || erro.status !== 403 || erro.code !== SUBSCRIPTION_INACTIVE) return
  window.dispatchEvent(new CustomEvent(SUBSCRIPTION_INACTIVE_EVENT))
}

async function falhar(res: Response, snapshot: AuthSnapshot): Promise<never> {
  if (res.status === 401) await limparSessaoPorContexto(snapshot)
  const erro = await toError(res)
  if (authIsCurrent(snapshot)) avisarAssinaturaInativa(erro)
  throw erro
}

async function handle<T>(res: Response, snapshot: AuthSnapshot): Promise<T> {
  if (!res.ok) return falhar(res, snapshot)
  if (!authIsCurrent(snapshot)) throw new ApiError(409, 'A sessão mudou. Atualize a tela para continuar.', undefined, 'auth_context_changed')
  if (res.status === 204) return undefined as T
  const body = (await res.json()) as T
  if (!authIsCurrent(snapshot)) throw new ApiError(409, 'A sessão mudou. Atualize a tela para continuar.', undefined, 'auth_context_changed')
  return body
}

export function apiGet<T>(path: string): Promise<T> {
  const snapshot = authSnapshot(authContext())
  return fetch(url(path), { headers: comAuth(snapshot) }).then((r) => handle<T>(r, snapshot))
}

export const MENSAGEM_SEM_CONEXAO =
  'Sem conexão com a internet. A ação não foi enviada — tente de novo quando a conexão voltar.'

/**
 * Escritas (agendar, pagar, assinar, alterar conta…) exigem rede. Offline,
 * falham na hora com status 0 — nunca ficam guardadas para reenvio, e a tela
 * não pode tratar a ação como concluída.
 */
function semConexao(): ApiError | null {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return new ApiError(0, MENSAGEM_SEM_CONEXAO)
  return null
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  const offline = semConexao()
  if (offline) return Promise.reject(offline)
  const snapshot = authSnapshot(authContext())
  return fetch(url(path), {
    method: 'POST',
    headers: comAuth(snapshot, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r, snapshot))
}

export function apiPut<T>(path: string, body: unknown): Promise<T> {
  const offline = semConexao()
  if (offline) return Promise.reject(offline)
  const snapshot = authSnapshot(authContext())
  return fetch(url(path), {
    method: 'PUT',
    headers: comAuth(snapshot, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r, snapshot))
}

export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const offline = semConexao()
  if (offline) return Promise.reject(offline)
  const snapshot = authSnapshot(authContext())
  return fetch(url(path), {
    method: 'PATCH',
    headers: comAuth(snapshot, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r, snapshot))
}

export async function apiDelete(path: string): Promise<void> {
  const offline = semConexao()
  if (offline) throw offline
  const snapshot = authSnapshot(authContext())
  const res = await fetch(url(path), { method: 'DELETE', headers: comAuth(snapshot) })
  if (!res.ok) await falhar(res, snapshot)
  if (!authIsCurrent(snapshot)) throw new ApiError(409, 'A sessão mudou.', undefined, 'auth_context_changed')
}
