import { ApiError } from '@/lib/http'
import { authIsCurrent, authLocksAvailable, authSnapshot, useAuthStore, type AuthSnapshot } from '@/store/auth-store'
import { isApexDomain, isPlatformDomain } from '@/lib/domain'
import { ehHostDeRede } from '@/lib/contextoDoHost'

export const DOCS = { iniciar: '/admin/rede/iniciar.html', autorizar: '/admin/rede/autorizar.html', retorno: '/admin/rede/retorno.html' } as const
export const INTENT_KEY = 'navalha:rede-intent'
export const PENDING_KEY = 'navalha:rede-pending'
const SECRET = /^[A-Za-z0-9_-]{43}$/
export interface StoredSnapshot { revision: number; credentialHash: string; userId: string | null }
export interface Intent { intencao: string; destinoUnidadeId: string; origem: string; destino: string; snapshot: StoredSnapshot; expires: number }
export interface Pending { state: string; verifier: string; transacaoId: string; origem: string; snapshot: StoredSnapshot; userId: string | null; expires: number; consuming: boolean }

export function supported(): boolean {
  try {
    if (!authLocksAvailable() || !crypto?.getRandomValues || !crypto?.subtle || !window.isSecureContext) return false
    sessionStorage.setItem('navalha:storage-check', '1'); sessionStorage.removeItem('navalha:storage-check')
    localStorage.setItem('navalha:storage-check', '1'); localStorage.removeItem('navalha:storage-check')
    return true
  } catch { return false }
}
export function randomSecret(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function challenge(verifier: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function storeSnapshot(snapshot: AuthSnapshot): Promise<StoredSnapshot> {
  return { revision: snapshot.revision, credentialHash: await challenge(snapshot.token ?? ''), userId: useAuthStore.getState().admin?.id == null ? null : String(useAuthStore.getState().admin!.id) }
}
export async function restoreSnapshot(stored: StoredSnapshot): Promise<AuthSnapshot> {
  const current = authSnapshot('admin')
  if (current.revision !== stored.revision || await challenge(current.token ?? '') !== stored.credentialHash || !authIsCurrent(current)) throw new Error('Sua sessão mudou. Entre novamente.')
  return current
}
export function canonical(raw: string, path: string, origin?: string): URL {
  const u = new URL(raw)
  if (u.username || u.password || u.pathname !== path || (origin && u.origin !== origin)) throw new Error('Endereço de acesso inválido.')
  if ((path === DOCS.autorizar || path === DOCS.retorno) && u.search) throw new Error('Endereço de acesso inválido.')
  const local = u.hostname === 'localhost' || u.hostname.endsWith('.localhost') || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('Endereço de acesso inválido.')
  return u
}
export async function prepareSwitch(unit: { id: string; url: string; acesso?: { iniciarUrl: string | null } }): Promise<string> {
  if (!supported()) throw new Error('Este navegador não suporta a troca segura. Entre pelo endereço da unidade.')
  const snapshot = authSnapshot('admin')
  const admin = useAuthStore.getState().admin
  if (!authIsCurrent(snapshot) || !admin || !['dono', 'gerente'].includes(admin.perfil)) throw new Error('Sua sessão mudou. Entre novamente.')
  const panel = canonical(unit.url, '/admin')
  const start = canonical(unit.acesso?.iniciarUrl ?? '', DOCS.iniciar, panel.origin)
  if (start.hash || [...start.searchParams.keys()].some((key) => key !== 'origemUnidadeId') || start.searchParams.getAll('origemUnidadeId').length !== 1 || !start.searchParams.get('origemUnidadeId')) throw new Error('Endereço de acesso inválido.')
  const intencao = randomSecret()
  const stored = await storeSnapshot(snapshot)
  if (!authIsCurrent(snapshot)) throw new Error('Sua sessão mudou. Entre novamente.')
  const intent: Intent = { intencao, destinoUnidadeId: unit.id, origem: location.origin, destino: panel.origin, snapshot: stored, expires: Date.now() + 60_000 }
  sessionStorage.setItem(INTENT_KEY, JSON.stringify(intent))
  start.hash = new URLSearchParams({ intencao, origem: location.origin }).toString()
  return start.href
}
export function readRecord<T>(key: string): T {
  const raw = sessionStorage.getItem(key)
  if (!raw) throw new Error('Esta troca não pertence a esta aba ou já foi encerrada. Volte à unidade de origem.')
  return JSON.parse(raw) as T
}
export function secret(params: URLSearchParams, key: string): string {
  const value = params.get(key) ?? ''
  if (params.getAll(key).length !== 1 || !SECRET.test(value)) throw new Error('A solicitação de troca é inválida ou expirou.')
  return value
}
export async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  if (navigator.onLine === false) throw new Error('Sem conexão. A troca não foi concluída. Volte à unidade de origem e tente novamente online.')
  const res = await fetch(path, { method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(res.status, data.message || 'A troca não foi concluída. Volte à unidade de origem e tente novamente.', data.errors, data.code)
  }
  return res.status === 204 ? undefined as T : res.json() as Promise<T>
}
export async function discard(token: string): Promise<void> { await post('/api/auth/rede/descartar', {}, token).catch(() => undefined) }
export function allowedHost(): boolean { return !ehHostDeRede() && !isApexDomain() && !isPlatformDomain() }
