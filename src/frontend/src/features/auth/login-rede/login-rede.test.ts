import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authSnapshot, useAuthStore } from '@/store/auth-store'
import { runLoginRede } from './bootstrap'
import { DOCS, INTENT_KEY, PENDING_KEY, canonical, challenge, post, prepareSwitch, randomSecret, storeSnapshot, type Pending } from './protocol'

vi.mock('@/lib/domain', () => ({ isApexDomain: () => false, isPlatformDomain: () => false }))
vi.mock('@/lib/contextoDoHost', () => ({ ehHostDeRede: () => false }))
const user = { id: 4, nome: 'Gestor B', email: 'b@example.test', perfil: 'gerente' as const }
const replace = vi.fn()
const json = (body: unknown) => new Response(JSON.stringify(body), {status: 200, headers: {'Content-Type': 'application/json'}})
function barrier<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}
async function pending(extra: Partial<Pending> = {}) {
  const record: Pending = { state: randomSecret(), verifier: randomSecret(), transacaoId: 'tx-1', origem: 'https://a.example.test', snapshot: await storeSnapshot(authSnapshot('admin')), userId: null, expires: Date.now() + 60_000, consuming: false, ...extra }
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(record))
  return record
}
function fragment(p: Pending) { return new URLSearchParams({transacaoId: p.transacaoId, state: p.state, codigo: 'c'.repeat(43)}).toString() }

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); replace.mockClear()
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('location', { origin: 'https://b.example.test', pathname: DOCS.retorno, search: '', replace })
  vi.stubGlobal('navigator', {onLine: true, locks: { request: vi.fn((_name, _opts, fn) => Promise.resolve().then(fn)) }})
  useAuthStore.setState({adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null, revisions: {admin: 0, cliente: 0, platform: 0}})
})
afterEach(() => vi.unstubAllGlobals())

describe('login contínuo, PKCE e conclusão local', () => {
  it('gera PKCE S256 de 32 bytes e não persiste Bearer no pending da aba', async () => {
    await useAuthStore.getState().setAdmin('bearer-fonte', user)
    vi.stubGlobal('location', {origin: 'https://a.example.test'})
    const next = await prepareSwitch({id: 'b', url: 'https://b.example.test/admin', acesso: {iniciarUrl: `https://b.example.test${DOCS.iniciar}?origemUnidadeId=a`}})
    expect(new URL(next).pathname).toBe(DOCS.iniciar)
    expect(sessionStorage.getItem(INTENT_KEY)).not.toContain('bearer-fonte')
    expect(randomSecret()).toHaveLength(43)
    expect(await challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
  it('valida /me antes do CAS e instala apenas o perfil local confirmado', async () => {
    const p = await pending()
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, options: RequestInit) => {
      calls.push(path)
      if (path.endsWith('/trocar')) { expect(options.credentials).toBe('omit'); expect(options.headers).not.toHaveProperty('Authorization'); return json({token: 'novo', user}) }
      expect(useAuthStore.getState().adminToken).toBeNull()
      expect(options.headers).toHaveProperty('Authorization', 'Bearer novo')
      return json({...user, nome: 'Confirmado por me', perfil: 'dono'})
    }))
    await runLoginRede(DOCS.retorno, fragment(p))
    expect(calls).toEqual(['/api/auth/rede/trocar', '/api/auth/me'])
    expect(useAuthStore.getState().admin).toMatchObject({nome: 'Confirmado por me', perfil: 'dono'})
    expect(replace).toHaveBeenCalledWith('/admin')
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull()
    await expect(runLoginRede(DOCS.retorno, fragment(p))).rejects.toThrow(/aba|encerrada/)
  })
  it.each(['state', 'expiry', 'consumed', 'missing'])('recusa %s antes de qualquer POST', async (mode) => {
    const p = await pending(mode === 'expiry' ? {expires: Date.now() - 1} : mode === 'consumed' ? {consuming: true} : {})
    if (mode === 'missing') sessionStorage.clear()
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    await expect(runLoginRede(DOCS.retorno, mode === 'state' ? fragment({...p, state: 'x'.repeat(43)}) : fragment(p))).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('não substitui outra pessoa; descarta explicitamente o novo PAT sem logout', async () => {
    await useAuthStore.getState().setAdmin('outra-conta', {...user, id: 99})
    const p = await pending({userId: '99'})
    const fetch = vi.fn(async (path: string) => path.endsWith('/trocar') ? json({token: 'rejeitado', user}) : new Response(null, {status: 204}))
    vi.stubGlobal('fetch', fetch)
    await expect(runLoginRede(DOCS.retorno, fragment(p))).rejects.toThrow(/outra conta/)
    expect(useAuthStore.getState().adminToken).toBe('outra-conta')
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/rede/descartar', expect.objectContaining({headers: expect.objectContaining({Authorization: 'Bearer rejeitado'})}))
    expect(replace).not.toHaveBeenCalled()
  })
  it('logout vence resposta tardia de troca e o PAT emitido é descartado', async () => {
    const p = await pending(); const response = barrier<Response>()
    const fetch = vi.fn((path: string) => path.endsWith('/trocar') ? response.promise : Promise.resolve(new Response(null, {status: 204})))
    vi.stubGlobal('fetch', fetch)
    const work = runLoginRede(DOCS.retorno, fragment(p))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await useAuthStore.getState().clearAdmin()
    response.resolve(json({token: 'tardio', user}))
    await expect(work).rejects.toThrow(/sessão mudou/)
    expect(useAuthStore.getState().adminToken).toBeNull()
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/rede/descartar', expect.objectContaining({headers: expect.objectContaining({Authorization: 'Bearer tardio'})}))
  })
  it('login em outra aba durante /me vence o commit pendente', async () => {
    const p = await pending(); const response = barrier<Response>()
    const fetch = vi.fn((path: string) => path.endsWith('/trocar') ? Promise.resolve(json({token: 'tardio', user})) : path.endsWith('/me') ? response.promise : Promise.resolve(new Response(null, {status: 204})))
    vi.stubGlobal('fetch', fetch)
    const work = runLoginRede(DOCS.retorno, fragment(p))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    await useAuthStore.getState().setAdmin('login-novo', {...user, id: 99})
    response.resolve(json(user))
    await expect(work).rejects.toThrow(/sessão mudou/)
    expect(useAuthStore.getState().adminToken).toBe('login-novo')
    expect(replace).not.toHaveBeenCalled()
  })
  it('offline não envia nem reenvia automaticamente ao reconectar', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('navigator', {onLine: false})
    await expect(post('/api/auth/rede/trocar', {})).rejects.toThrow(/Sem conexão/)
    window.dispatchEvent(new Event('online'))
    expect(fetch).not.toHaveBeenCalled()
  })
  it('sem Web Locks falha antes da navegação e sem pending', async () => {
    vi.stubGlobal('navigator', {onLine: true})
    await expect(prepareSwitch({id: 'b', url: 'https://b.example.test/admin'})).rejects.toThrow(/navegador/)
    expect(sessionStorage.getItem(INTENT_KEY)).toBeNull()
    expect(replace).not.toHaveBeenCalled()
  })
  it('recusa alias, outro origin e protocolo inseguro', () => {
    expect(() => canonical('https://a.example.test/admin/rede/retorno', DOCS.retorno)).toThrow()
    expect(() => canonical(`https://evil.test${DOCS.retorno}`, DOCS.retorno, 'https://a.example.test')).toThrow()
    expect(() => canonical(`http://a.example.test${DOCS.retorno}`, DOCS.retorno)).toThrow()
  })
})
