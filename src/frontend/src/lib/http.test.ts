import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiDelete, apiGet, mensagemErro } from './http'
import { useAuthStore } from '@/store/auth-store'

function resposta(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/**
 * Regressão da Fase de estabilização: um 401 (token expirado/inválido) precisa
 * LIMPAR a sessão do contexto atual — senão os guards, que só checam a presença
 * da sessão, continuam deixando a página montar com um token morto (tela quebrada
 * / "logado" fantasma). Não deve limpar em erros de validação (422).
 */
describe('http — tratamento de 401 (sessão expirada)', () => {
  beforeEach(() => {
    useAuthStore.setState({
      adminToken: 'tok-a',
      admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' },
      clienteToken: null,
      cliente: null,
      platformToken: null,
      platform: null,
    })
    window.history.pushState({}, '', '/admin/agenda')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('limpa a sessão admin ao receber 401 (GET) e propaga o erro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta(401, { message: 'Não autenticado.' })))

    await expect(apiGet('/api/agendamentos')).rejects.toThrow('Não autenticado.')
    expect(useAuthStore.getState().admin).toBeNull()
    expect(useAuthStore.getState().adminToken).toBeNull()
  })

  it('limpa a sessão admin ao receber 401 também no DELETE', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta(401, { message: 'Não autenticado.' })))

    await expect(apiDelete('/api/servicos/1')).rejects.toThrow()
    expect(useAuthStore.getState().admin).toBeNull()
  })

  it('NÃO limpa a sessão em erro 422 (validação)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta(422, { message: 'Dados inválidos.' })))

    await expect(apiGet('/api/x')).rejects.toThrow('Dados inválidos.')
    expect(useAuthStore.getState().admin).not.toBeNull()
    expect(useAuthStore.getState().adminToken).toBe('tok-a')
  })

  it('escolhe a sessão pelo caminho: /platform limpa só o platform', async () => {
    useAuthStore.setState({
      platformToken: 'tok-p',
      platform: { id: 1, nome: 'P', email: 'p@x.com', tipo: 'platform_admin' },
    })
    window.history.pushState({}, '', '/platform/tenants')
    vi.stubGlobal('fetch', vi.fn(async () => resposta(401, { message: 'x' })))

    await expect(apiGet('/api/platform/tenants')).rejects.toThrow()
    expect(useAuthStore.getState().platform).toBeNull()
    expect(useAuthStore.getState().admin).not.toBeNull() // sessão de outro contexto intacta
  })
})

describe('mensagemErro — indisponibilidade (5xx)', () => {
  const GENERICO = 'Serviço temporariamente indisponível. Tente novamente em instantes.'

  it('503 com mensagem do backend mostra o motivo real (ex.: pagamento não configurado)', () => {
    const erro = new ApiError(503, 'A barbearia ainda não configurou uma conta de recebimento.')
    expect(mensagemErro(erro)).toBe('A barbearia ainda não configurou uma conta de recebimento.')
  })

  it('503 sem JSON (proxy/manutenção) continua no texto genérico', () => {
    expect(mensagemErro(new ApiError(503, 'Erro 503'))).toBe(GENERICO)
    expect(mensagemErro(new ApiError(503, 'Service Unavailable'))).toBe(GENERICO)
    expect(mensagemErro(new ApiError(503, '   '))).toBe(GENERICO)
  })

  it('500/502/504 nunca expõem a mensagem do servidor', () => {
    expect(mensagemErro(new ApiError(500, 'SQLSTATE[08006] detalhe interno'))).toBe(GENERICO)
    expect(mensagemErro(new ApiError(502, 'Bad Gateway'))).toBe(GENERICO)
    expect(mensagemErro(new ApiError(504, 'Gateway Timeout'))).toBe(GENERICO)
  })

  it('503 real ponta a ponta: o corpo JSON do backend chega à mensagem', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta(503, { message: 'O recebimento por cartão ainda não está habilitado para esta barbearia.' })))
    const erro = await apiGet('/api/x').catch((e) => e)
    expect(mensagemErro(erro)).toBe('O recebimento por cartão ainda não está habilitado para esta barbearia.')
    vi.unstubAllGlobals()
  })
})
