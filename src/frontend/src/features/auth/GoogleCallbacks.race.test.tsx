import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { seedAuthState } from '@/test/auth-fixture'
import { useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'
import type { Cliente } from '@/types/domain'
import { AdminGoogleCallbackPage } from './AdminGoogleCallbackPage'
import { GoogleCallbackPage } from './GoogleCallbackPage'

const h = vi.hoisted(() => ({navigate: vi.fn(), adminMe: vi.fn(), clienteMe: vi.fn()}))
vi.mock('react-router-dom', async (original) => ({...await original<typeof import('react-router-dom')>(), useNavigate: () => h.navigate}))
vi.mock('./api', () => ({meAdminComToken: h.adminMe, meClienteComToken: h.clienteMe}))
const admin = {id: 1, nome: 'Gestor', email: 'g@test.com', perfil: 'dono' as const}
const cliente = {id: 'c1', nome: 'Cliente', telefoneVerificado: true} as Cliente
function deferred() {
  let resolve!: (value: unknown) => void, reject!: (error: Error) => void
  const promise = new Promise((yes, no) => {resolve = yes; reject = no})
  return {promise, resolve, reject}
}
beforeEach(() => {
  h.navigate.mockReset(); h.adminMe.mockReset(); h.clienteMe.mockReset()
  seedAuthState({adminToken: null, admin: null, clienteToken: null, cliente: null})
  useSessionStore.setState({perfil: 'recepcao'})
})
afterEach(() => vi.unstubAllGlobals())

describe.each(['admin', 'cliente'] as const)('callback Google %s', (context) => {
  function mount() {
    window.history.replaceState(null, '', `${context === 'admin' ? '/admin/entrar' : '/entrar'}#token=callback-antigo`)
    const qc = new QueryClient()
    qc.setQueryData(['private'], 'cache atual')
    const clear = vi.spyOn(qc, 'clear')
    const view = render(<StrictMode><QueryClientProvider client={qc}>{context === 'admin' ? <AdminGoogleCallbackPage /> : <GoogleCallbackPage />}</QueryClientProvider></StrictMode>)
    return {qc, clear, ...view}
  }
  const me = () => context === 'admin' ? h.adminMe : h.clienteMe
  const profile = () => context === 'admin' ? admin : cliente
  async function loginNew() {
    if (context === 'admin') await useAuthStore.getState().setAdmin('novo', {...admin, id: 2})
    else await useAuthStore.getState().setCliente('novo', {...cliente, id: 'c2'})
  }
  it.each(['success', 'error'] as const)('/me antigo %s após login novo não limpa cache, navega ou injeta perfil', async (result) => {
    const pending = deferred(); me().mockReturnValue(pending.promise)
    const {qc, clear} = mount()
    await act(loginNew)
    await act(async () => { if (result === 'success') pending.resolve(profile()); else pending.reject(new Error('Sessão inválida')) })
    expect(clear).not.toHaveBeenCalled()
    expect(qc.getQueryData(['private'])).toBe('cache atual')
    expect(h.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState()[`${context}Token`]).toBe('novo')
    expect(useSessionStore.getState().perfil).toBe('recepcao')
  })
  it('logout durante /me impede restauração tardia', async () => {
    const pending = deferred(); me().mockReturnValue(pending.promise)
    const {clear} = mount()
    await act(async () => { if (context === 'admin') await useAuthStore.getState().clearAdmin(); else await useAuthStore.getState().clearCliente() })
    await act(async () => pending.resolve(profile()))
    expect(useAuthStore.getState()[`${context}Token`]).toBeNull()
    expect(clear).not.toHaveBeenCalled(); expect(h.navigate).not.toHaveBeenCalled()
  })
  it.each(['success', 'error'] as const)('/me %s após unmount não altera sessão/cache/navegação', async (result) => {
    const pending = deferred(); me().mockReturnValue(pending.promise)
    const {unmount, clear} = mount(); unmount()
    await act(async () => { if (result === 'success') pending.resolve(profile()); else pending.reject(new Error('Sessão inválida')) })
    expect(useAuthStore.getState()[`${context}Token`]).toBeNull()
    expect(clear).not.toHaveBeenCalled(); expect(h.navigate).not.toHaveBeenCalled()
  })
  it('unmount enquanto aguarda Web Lock é revalidado dentro do CAS', async () => {
    const pending = deferred(); me().mockReturnValue(pending.promise)
    let release!: () => void
    vi.stubGlobal('navigator', {locks: {request: vi.fn((_name, _options, fn) => new Promise((resolve) => {release = () => resolve(fn())}))}})
    const {unmount, clear} = mount()
    await act(async () => pending.resolve(profile()))
    await waitFor(() => expect(release).toBeTypeOf('function'))
    unmount()
    await act(async () => release())
    expect(useAuthStore.getState()[`${context}Token`]).toBeNull()
    expect(clear).not.toHaveBeenCalled(); expect(h.navigate).not.toHaveBeenCalled()
  })
  it('StrictMode confirma uma vez e aplica efeitos só ao commit vigente', async () => {
    me().mockResolvedValue(profile())
    const {clear} = mount()
    await waitFor(() => expect(h.navigate).toHaveBeenCalled())
    expect(me()).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState()[`${context}Token`]).toBe('callback-antigo')
  })
})
