import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, MENSAGEM_SEM_CONEXAO, apiDelete, apiGet, apiPatch, apiPost, mensagemErro } from './http'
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
    seedAuthState({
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
    seedAuthState({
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

describe('mensagemErro — textos do servidor', () => {
  it('usa o motivo escrito pelo backend em 403/404/409', () => {
    expect(mensagemErro(new ApiError(403, 'Você só pode alterar a sua própria conta.'))).toBe('Você só pode alterar a sua própria conta.')
    expect(mensagemErro(new ApiError(404, 'Não encontramos o que você procurou. Ele pode ter sido removido.'))).toMatch(/pode ter sido removido/)
    expect(mensagemErro(new ApiError(409, 'Este horário acabou de ser ocupado.'))).toBe('Este horário acabou de ser ocupado.')
  })

  it('texto padrão do framework (em inglês) nunca aparece', () => {
    expect(mensagemErro(new ApiError(404, 'No query results for model [App\Models\Agendamento] 01JA'))).toBe('Não encontramos o que você procura.')
    expect(mensagemErro(new ApiError(403, 'This action is unauthorized.'))).toBe('Você não tem permissão para acessar isto.')
    expect(mensagemErro(new ApiError(429, 'Too Many Attempts.'))).toMatch(/^Muitas tentativas/)
    expect(mensagemErro(new ApiError(418, 'Erro 418'))).toBe('Não foi possível concluir. Tente novamente.')
  })

  it('erro fora da API: rede, resposta inválida e erro do próprio app', () => {
    expect(mensagemErro(new TypeError('Failed to fetch'))).toMatch(/verifique sua internet/i)
    expect(mensagemErro(new SyntaxError('Unexpected token <'))).toMatch(/indisponível/)
    expect(mensagemErro(new Error('Resposta de cadastro inválida.'))).toBe('Resposta de cadastro inválida.')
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

/**
 * PWA offline: escritas (agendar, pagar, assinar, alterar conta) nunca saem
 * nem ficam guardadas para reenvio sem conexão — falham na hora, com mensagem
 * clara, e a tela não pode tratar a ação como concluída.
 */
describe('http — escrita sem conexão', () => {
  function definirOnline(online: boolean) {
    Object.defineProperty(window.navigator, 'onLine', { value: online, configurable: true })
  }
  afterEach(() => {
    definirOnline(true)
    vi.unstubAllGlobals()
  })

  it('POST, PATCH e DELETE offline falham sem tocar na rede', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    definirOnline(false)

    for (const chamada of [
      () => apiPost('/api/agendamentos', { horario: '15:00' }),
      () => apiPatch('/api/clientes/me', { nome: 'X' }),
      () => apiDelete('/api/assinaturas/1'),
    ]) {
      const erro = await chamada().catch((e: unknown) => e)
      expect(erro).toBeInstanceOf(ApiError)
      expect((erro as ApiError).status).toBe(0)
      expect(mensagemErro(erro)).toBe(MENSAGEM_SEM_CONEXAO)
    }
    expect(fetchSpy).not.toHaveBeenCalled()

    // A conexão voltar não reenvia nada sozinho.
    definirOnline(true)
    window.dispatchEvent(new Event('online'))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('leituras (GET) seguem para a rede normalmente', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(resposta(200, { ok: true }))
    vi.stubGlobal('fetch', fetchSpy)
    await expect(apiGet('/api/barbearia')).resolves.toEqual({ ok: true })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})
