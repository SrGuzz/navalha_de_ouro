import { create } from 'zustand'
import type { Cliente, Perfil } from '@/types/domain'
import type { TemaSite } from '@/lib/tema'

/** Usuário do painel administrativo (retornado pelo /api/auth/login). */
export interface AdminUser {
  id: string | number
  nome: string
  email: string
  perfil: Perfil
  barbeiroId?: string | null
  /** Modo do painel desta pessoa (escuro, claro ou automático). */
  temaPainel?: TemaSite
}

/** Super Admin da plataforma (retornado pelo /api/platform/auth/login). */
export interface PlatformUser {
  id: string | number
  nome: string
  email: string
  tipo: string
}

export type AuthContext = 'admin' | 'cliente' | 'platform'
export interface AuthSnapshot { context: AuthContext; token: string | null; revision: number; generation: number; deadline?: number }
interface AuthState {
  /** Sessão do painel (admin/equipe). */
  adminToken: string | null
  admin: AdminUser | null
  /** Sessão da área do cliente. */
  clienteToken: string | null
  cliente: Cliente | null
  /** Sessão da PLATAFORMA (super admin). */
  platformToken: string | null
  platform: PlatformUser | null
  revisions: Record<AuthContext, number>
  setAdmin: (token: string, admin: AdminUser, expected?: AuthSnapshot, accept?: () => boolean) => Promise<boolean>
  clearAdmin: (expected?: AuthSnapshot) => Promise<boolean>
  setCliente: (token: string, cliente: Cliente, expected?: AuthSnapshot, accept?: () => boolean) => Promise<boolean>
  clearCliente: (expected?: AuthSnapshot) => Promise<boolean>
  setPlatform: (token: string, platform: PlatformUser, expected?: AuthSnapshot) => Promise<boolean>
  clearPlatform: (expected?: AuthSnapshot) => Promise<boolean>
}

type Saved = Pick<AuthState, 'adminToken' | 'admin' | 'clienteToken' | 'cliente' | 'platformToken' | 'platform' | 'revisions'>
export const AUTH_KEY = 'navalha-auth'
export const AUTH_LOCK = 'navalha-auth-writer'
export const AUTH_CHANGED = 'navalha:auth-changed'
const contexts: AuthContext[] = ['admin', 'cliente', 'platform']
const generations = { admin: 0, cliente: 0, platform: 0 }
const empty = (): Saved => ({ adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null, revisions: { admin: 0, cliente: 0, platform: 0 } })

function readSaved(): Saved {
  const raw = localStorage.getItem(AUTH_KEY)
  if (!raw) return empty()
  const saved = JSON.parse(raw).state as Partial<Saved>
  return { ...empty(), ...saved, revisions: { ...empty().revisions, ...saved.revisions } }
}
function initial(): Saved { try { return readSaved() } catch { return empty() } }

// No persist middleware: hydration is READ ONLY. All writes merge the WHOLE
// authoritative record under one origin-local lock, including customer/platform.
export const useAuthStore = create<AuthState>(() => ({
  ...initial(),
  setAdmin: (token, user, expected, accept) => write('admin', token, user, expected, accept),
  clearAdmin: (expected) => clear('admin', expected),
  setCliente: (token, user, expected, accept) => write('cliente', token, user, expected, accept),
  clearCliente: (expected) => clear('cliente', expected),
  setPlatform: (token, user, expected) => write('platform', token, user, expected),
  clearPlatform: (expected) => clear('platform', expected),
}))

function announce(context: AuthContext): void {
  generations[context]++
  if (context === 'admin') {
    try { sessionStorage.removeItem('navalha:rede-intent'); sessionStorage.removeItem('navalha:rede-pending') } catch { /* switching requires accessible storage */ }
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGED, { detail: { context } }))
}
function adopt(saved: Saved): void {
  const old = useAuthStore.getState()
  for (const context of contexts) {
    if (old[`${context}Token`] !== saved[`${context}Token`] || old.revisions[context] !== saved.revisions[context]) announce(context)
  }
  useAuthStore.setState(saved)
}
export function hydrateAuth(): void { adopt(initial()) }
if (typeof window !== 'undefined') window.addEventListener('storage', (event) => {
  if (event.key === AUTH_KEY || event.key === null) hydrateAuth()
})

export function authSnapshot(context: AuthContext): AuthSnapshot {
  const state = useAuthStore.getState()
  return { context, token: state[`${context}Token`], revision: state.revisions[context], generation: generations[context] }
}
function sameSaved(snapshot: AuthSnapshot, saved: Saved): boolean {
  return saved[`${snapshot.context}Token`] === snapshot.token && saved.revisions[snapshot.context] === snapshot.revision
    && generations[snapshot.context] === snapshot.generation
    && (snapshot.deadline === undefined || Date.now() < snapshot.deadline)
}
export function authIsCurrent(snapshot: AuthSnapshot): boolean {
  const state = useAuthStore.getState()
  if (!sameSaved(snapshot, state)) return false
  try { return sameSaved(snapshot, readSaved()) } catch { return false }
}
export function authLocksAvailable(): boolean { return typeof navigator !== 'undefined' && !!navigator.locks?.request }
let localWriter: Promise<unknown> = Promise.resolve()
export function withAuthLock<T>(fn: () => T): Promise<T> {
  if (authLocksAvailable()) return navigator.locks.request(AUTH_LOCK, { mode: 'exclusive' }, fn)
  // Existing local login remains usable in older browsers; continuous switching
  // explicitly requires Web Locks and never uses this compatibility path.
  const result = localWriter.then(fn, fn)
  localWriter = result.catch(() => undefined)
  return result
}
async function write(context: AuthContext, token: string | null, user: AdminUser | Cliente | PlatformUser | null, expected?: AuthSnapshot, accept?: () => boolean): Promise<boolean> {
  return withAuthLock(() => {
    const saved = readSaved()
    if ((expected && !sameSaved(expected, saved)) || (accept && !accept())) return false
    const next = { ...saved, [`${context}Token`]: token, [context]: user, revisions: { ...saved.revisions, [context]: saved.revisions[context] + 1 } } as Saved
    localStorage.setItem(AUTH_KEY, JSON.stringify({ state: next, version: 0 }))
    adopt(next)
    return true
  })
}
/** The pending transaction is rechecked inside the same lock as the durable CAS. */
export function commitNetworkAdmin(token: string, user: AdminUser, expected: AuthSnapshot, accept: () => boolean): Promise<boolean> {
  return write('admin', token, user, expected, accept)
}
/** Preferences do not create a new identity epoch or overwrite a newer session. */
export function patchAdmin(expected: AuthSnapshot, patch: Partial<AdminUser>): Promise<boolean> {
  return withAuthLock(() => {
    const saved = readSaved()
    if (!sameSaved(expected, saved) || !saved.admin) return false
    const next = { ...saved, admin: { ...saved.admin, ...patch } }
    localStorage.setItem(AUTH_KEY, JSON.stringify({ state: next, version: 0 }))
    adopt(next)
    return true
  })
}
/** Updating the current customer's profile preserves booking and identity epoch. */
export function patchCliente(expected: AuthSnapshot, cliente: Cliente): Promise<boolean> {
  return withAuthLock(() => {
    const saved = readSaved()
    if (expected.context !== 'cliente' || !sameSaved(expected, saved) || !saved.cliente || String(saved.cliente.id) !== String(cliente.id)) return false
    const next = { ...saved, cliente }
    localStorage.setItem(AUTH_KEY, JSON.stringify({ state: next, version: 0 }))
    adopt(next)
    return true
  })
}
function clear(context: AuthContext, expected = authSnapshot(context)): Promise<boolean> {
  // Close views and invalidate callbacks immediately; durable tombstone is
  // committed before callers await push cleanup / server logout.
  if (sameSaved(expected, useAuthStore.getState())) {
    announce(context)
    useAuthStore.setState({ [`${context}Token`]: null, [context]: null })
    expected = { ...expected, generation: generations[context] }
  }
  return write(context, null, null, expected)
}

export function authContext(path = window.location.pathname): AuthContext {
  return path.startsWith('/platform') ? 'platform' : path.startsWith('/admin') ? 'admin' : 'cliente'
}

/**
 * Token Bearer para anexar às requisições. Admin e cliente têm sessões
 * separadas; escolhemos pela rota atual — tudo sob /admin usa o token do admin,
 * o restante (área do cliente) usa o token do cliente.
 */
export function getAuthToken(): string | null {
  const { adminToken, clienteToken, platformToken } = useAuthStore.getState()
  const path = typeof window !== 'undefined' ? window.location.pathname : ''
  if (path.startsWith('/platform')) return platformToken
  if (path.startsWith('/admin')) return adminToken
  return clienteToken
}
