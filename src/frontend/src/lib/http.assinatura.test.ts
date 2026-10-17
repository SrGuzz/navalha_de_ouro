import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, SUBSCRIPTION_INACTIVE_EVENT, apiGet, assinaturaInativa, mensagemErro } from './http'
import { useAuthStore } from '@/store/auth-store'

function resposta(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/**
 * 403 da mensalidade (`subscription_inactive`) é diferente de 403 de permissão
 * e de 401: preserva o código, avisa o painel e NÃO derruba a sessão.
 */
describe('http — assinatura inativa', () => {
  beforeEach(() => {
    seedAuthState({ adminToken: 'tok', admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' } })
    window.history.pushState({}, '', '/admin/agenda')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('preserva o código, dispara o evento e mantém a sessão', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta(403, { message: 'Assinatura inativa.', code: 'subscription_inactive' })))
    const ouvinte = vi.fn()
    window.addEventListener(SUBSCRIPTION_INACTIVE_EVENT, ouvinte)

    const erro = (await apiGet('/api/agendamentos').catch((e: unknown) => e)) as ApiError

    window.removeEventListener(SUBSCRIPTION_INACTIVE_EVENT, ouvinte)
    expect(erro).toBeInstanceOf(ApiError)
    expect(erro.code).toBe('subscription_inactive')
    expect(assinaturaInativa(erro)).toBe(true)
    expect(ouvinte).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().adminToken).toBe('tok')
    expect(mensagemErro(erro)).toMatch(/Regularize em Faturas/)
  })

  it('403 de permissão continua sendo "sem permissão" e não dispara o evento', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta(403, { message: 'Seu perfil não tem acesso a este recurso.' })))
    const ouvinte = vi.fn()
    window.addEventListener(SUBSCRIPTION_INACTIVE_EVENT, ouvinte)

    const erro = await apiGet('/api/billing').catch((e) => e)

    window.removeEventListener(SUBSCRIPTION_INACTIVE_EVENT, ouvinte)
    expect(assinaturaInativa(erro)).toBe(false)
    expect(ouvinte).not.toHaveBeenCalled()
    // Sem o código da mensalidade: mostra o motivo escrito pelo backend.
    expect(mensagemErro(erro)).toBe('Seu perfil não tem acesso a este recurso.')
  })
})
