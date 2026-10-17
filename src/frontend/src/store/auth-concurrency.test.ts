import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_KEY, AUTH_LOCK, authSnapshot, commitNetworkAdmin, hydrateAuth, patchAdmin, patchCliente, useAuthStore } from './auth-store'
import { apiGet } from '@/lib/http'
import { queryClient } from '@/lib/query-client'
import { useBookingStore } from '@/features/booking/store'
import type { Cliente } from '@/types/domain'

const user = {id: 1, nome: 'Gestor', email: 'g@example.test', perfil: 'dono' as const}
const cliente = {id: 'c', nome: 'Cliente'} as Cliente
let tail: Promise<unknown>
beforeEach(() => {
  localStorage.clear(); tail = Promise.resolve()
  useAuthStore.setState({adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null, revisions: {admin: 0, cliente: 0, platform: 0}})
  window.history.replaceState(null, '', '/admin')
  vi.stubGlobal('navigator', {onLine: true, locks: {request: vi.fn((name, _options, fn) => {
    expect(name).toBe(AUTH_LOCK)
    const next = tail.then(fn); tail = next.catch(() => undefined); return next
  })}})
})
afterEach(() => { vi.unstubAllGlobals(); queryClient.clear() })

describe('writer compartilhado e respostas atrasadas', () => {
  it('duas abas com snapshots velhos preservam os três contextos sob o mesmo lock', async () => {
    await useAuthStore.getState().setPlatform('platform', {id: 9, nome: 'AW Code', email: 'p@example.test', tipo: 'platform_admin'})
    // A second module instance represents another JS realm, sharing durable
    // localStorage and the origin-local lock rather than Zustand memory.
    vi.resetModules()
    const other = await import('./auth-store')
    await Promise.all([useAuthStore.getState().setAdmin('admin', user), other.useAuthStore.getState().setCliente('cliente', cliente)])
    const saved = JSON.parse(localStorage.getItem(AUTH_KEY)!).state
    expect(saved).toMatchObject({adminToken: 'admin', clienteToken: 'cliente', platformToken: 'platform'})
    hydrateAuth()
    expect(useAuthStore.getState().adminToken).toBe('admin')
  })
  it('logout fecha a view imediatamente e grava tombstone antes do próximo await externo', async () => {
    await useAuthStore.getState().setAdmin('old', user)
    const before = authSnapshot('admin')
    const cleared = useAuthStore.getState().clearAdmin(before)
    expect(useAuthStore.getState().adminToken).toBeNull()
    await cleared
    expect(JSON.parse(localStorage.getItem(AUTH_KEY)!).state.revisions.admin).toBeGreaterThan(before.revision)
    expect(await commitNetworkAdmin('late', user, before, () => true)).toBe(false)
  })
  it('CAS revalida pending e prazo dentro do lock curto', async () => {
    const before = authSnapshot('admin')
    expect(await commitNetworkAdmin('late', user, before, () => false)).toBe(false)
    expect(await commitNetworkAdmin('late', user, {...before, deadline: Date.now() - 1}, () => true)).toBe(false)
    expect(useAuthStore.getState().adminToken).toBeNull()
  })
  it('401 antigo usa o contexto/token de envio e não apaga login novo', async () => {
    await useAuthStore.getState().setAdmin('old', user)
    let resolve!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn((_path, options) => {
      expect(options.headers.Authorization).toBe('Bearer old')
      return new Promise<Response>((r) => {resolve = r})
    }))
    const request = apiGet('/api/test').catch((e) => e)
    await useAuthStore.getState().setAdmin('new', user)
    window.history.replaceState(null, '', '/conta')
    resolve(new Response(JSON.stringify({message: 'Expirou'}), {status: 401}))
    await request
    expect(useAuthStore.getState().adminToken).toBe('new')
  })
  it('preferência tardia não modifica outra conta nem muda o epoch', async () => {
    await useAuthStore.getState().setAdmin('old', user)
    const before = authSnapshot('admin')
    expect(await patchAdmin(before, {temaPainel: 'claro'})).toBe(true)
    expect(authSnapshot('admin').revision).toBe(before.revision)
    await useAuthStore.getState().setAdmin('new', {...user, id: 2})
    expect(await patchAdmin(before, {temaPainel: 'escuro'})).toBe(false)
    expect(useAuthStore.getState().admin?.id).toBe(2)
  })
  it('perfil da mesma pessoa preserva epoch e booking; outra pessoa ou logout recusam patch', async () => {
    await useAuthStore.getState().setCliente('cliente', cliente)
    const before = authSnapshot('cliente')
    useBookingStore.setState({servicoId: 's1', barbeiroId: 'b1', dia: '2026-10-20', horario: '10:00', formaPagamento: 'pix'})
    expect(await patchCliente(before, {...cliente, cpf: '11144477735'})).toBe(true)
    expect(authSnapshot('cliente')).toEqual(before)
    expect(useBookingStore.getState()).toMatchObject({servicoId: 's1', barbeiroId: 'b1', dia: '2026-10-20', horario: '10:00', formaPagamento: 'pix'})
    expect(await patchCliente(before, {...cliente, id: 'outra'})).toBe(false)
    await useAuthStore.getState().clearCliente()
    expect(await patchCliente(before, {...cliente, cpf: '11144477735'})).toBe(false)
    expect(useAuthStore.getState().clienteToken).toBeNull()
  })
  it('storage event invalida cache e booking antes de adotar outra identidade', async () => {
    await useAuthStore.getState().setAdmin('old', user)
    queryClient.setQueryData(['private'], {name: 'Pessoa antiga'})
    useBookingStore.setState({servicoId: 'antigo'})
    const state = useAuthStore.getState()
    localStorage.setItem(AUTH_KEY, JSON.stringify({state: {...state, adminToken: 'new', admin: {...user, id: 2}, revisions: {...state.revisions, admin: state.revisions.admin + 1}}}))
    window.dispatchEvent(new StorageEvent('storage', {key: AUTH_KEY}))
    expect(queryClient.getQueryData(['private'])).toBeUndefined()
    expect(useBookingStore.getState().servicoId).toBeUndefined()
    expect(useAuthStore.getState().admin?.id).toBe(2)
  })
  it('callback de mutação antigo não repopula cache depois do logout', async () => {
    await useAuthStore.getState().setAdmin('old', user)
    let resolve!: (value: string) => void
    const mutation = queryClient.getMutationCache().build(queryClient, {mutationFn: () => new Promise<string>((r) => {resolve = r}), onSuccess: (value) => {queryClient.setQueryData(['private'], value)}})
    const work = mutation.execute(undefined).catch((e) => e)
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
    await useAuthStore.getState().clearAdmin()
    resolve('antigo')
    await work
    expect(queryClient.getQueryData(['private'])).toBeUndefined()
  })
})
