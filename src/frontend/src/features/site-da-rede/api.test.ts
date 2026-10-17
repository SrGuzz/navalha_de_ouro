import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/http'
import { useAuthStore } from '@/store/auth-store'
import { buscarDiretorio, lerDiretorio, redeIndisponivel, urlSegura } from './api'

describe('lerDiretorio (contrato GET /api/rede)', () => {
  it('mantém só os campos públicos do contrato, na ordem do servidor', () => {
    const lido = lerDiretorio({
      rede: { nome: 'Rede Premium', slug: 'rede-premium', id: 7, email: 'dono@x.com' },
      unidades: [
        { id: 'premium-centro', nome: 'Premium Centro', endereco: 'Rua A, 1', situacao: 'disponivel', url: 'https://premium-centro.awcode.com.br/', telefone: '31999', status: 'active' },
        { id: 'premium-sul', nome: 'Premium Sul', endereco: null, situacao: 'em_breve', url: null, booking_ready: false },
      ],
      clientes: [{ nome: 'Fulano' }],
    })
    expect(lido).toEqual({
      rede: { nome: 'Rede Premium', slug: 'rede-premium' },
      unidades: [
        { id: 'premium-centro', nome: 'Premium Centro', endereco: 'Rua A, 1', situacao: 'disponivel', url: 'https://premium-centro.awcode.com.br/' },
        { id: 'premium-sul', nome: 'Premium Sul', endereco: null, situacao: 'em_breve', url: null },
      ],
    })
  })

  it('"Em breve" nunca ganha link, mesmo se vier url', () => {
    const { unidades } = lerDiretorio({
      rede: { nome: 'R', slug: 'r' },
      unidades: [{ id: 'a', nome: 'A', endereco: null, situacao: 'em_breve', url: 'https://a.awcode.com.br/' }],
    })
    expect(unidades[0]).toMatchObject({ situacao: 'em_breve', url: null })
  })

  it('url perigosa ou relativa não vira link (a unidade fica sem ação)', () => {
    const { unidades } = lerDiretorio({
      rede: { nome: 'R', slug: 'r' },
      unidades: [
        { id: 'a', nome: 'A', endereco: null, situacao: 'disponivel', url: 'javascript:alert(1)' },
        { id: 'b', nome: 'B', endereco: null, situacao: 'disponivel', url: '/agendar' },
        { id: 'c', nome: 'C', endereco: null, situacao: 'disponivel', url: null },
      ],
    })
    expect(unidades.map((u) => [u.situacao, u.url])).toEqual([
      ['em_breve', null],
      ['em_breve', null],
      ['em_breve', null],
    ])
    expect(urlSegura('data:text/html,x')).toBeNull()
  })

  it('descarta unidade sem id/nome e recusa resposta sem rede', () => {
    const { unidades } = lerDiretorio({ rede: { nome: 'R', slug: 'r' }, unidades: [{ nome: 'Sem id' }, null, { id: 'x' }] })
    expect(unidades).toEqual([])
    expect(() => lerDiretorio({ unidades: [] })).toThrow(ApiError)
    expect(() => lerDiretorio(null)).toThrow(ApiError)
  })
})

describe('buscarDiretorio', () => {
  const fetchMock = vi.fn()

  beforeEach(async () => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await useAuthStore.getState().clearCliente()
  })

  it('pede /api/rede sem query, sem sessão e sem cookies', async () => {
    // Mesmo com um token salvo neste navegador, o diretório não o envia.
    await useAuthStore.getState().setCliente('token-secreto', { id: 'c1', nome: 'C' } as never)
    window.history.replaceState(null, '', '/?slug=outra-rede')
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ rede: { nome: 'R', slug: 'r' }, unidades: [] }), { status: 200 }))

    await expect(buscarDiretorio()).resolves.toEqual({ rede: { nome: 'R', slug: 'r' }, unidades: [] })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/rede')
    expect(init.credentials).toBe('omit')
    expect(JSON.stringify(init.headers)).not.toContain('token-secreto')
    expect(init.headers).not.toHaveProperty('Authorization')
    window.history.replaceState(null, '', '/')
  })

  it('404 vira "rede indisponível"; 401 não mexe em sessão nenhuma', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Rede não encontrada.' }), { status: 404 }))
    const erro = await buscarDiretorio().catch((e: unknown) => e)
    expect(redeIndisponivel(erro)).toBe(true)

    await useAuthStore.getState().setCliente('token', { id: 'c1', nome: 'C' } as never)
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    await expect(buscarDiretorio()).rejects.toMatchObject({ status: 401 })
    expect(useAuthStore.getState().clienteToken).toBe('token')
  })

  it('corpo que não é JSON vira erro tratável (não quebra a tela)', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }))
    await expect(buscarDiretorio()).rejects.toBeInstanceOf(ApiError)
  })
})
