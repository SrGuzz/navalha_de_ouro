import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { SitePage } from './SitePage'

const cliente = {
  id: 'c1',
  nome: 'Thiago Prado',
  telefone: '(11) 98712-4432',
  clienteDesde: '2023-01-01',
  visitas: 3,
  faltas: 0,
  fidelidadeSelos: 2,
  creditos: 0,
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  })
}

function renderPage(responses?: {
  planos?: unknown[]
  assinaturas?: unknown[]
  servicos?: unknown[]
  maisUsados?: string[]
  pronto?: boolean
  destaques?: unknown[]
  barbearia?: Record<string, unknown>
}) {
  const fetchMock = vi.fn(async (input: string) => {
    const url = String(input)
    if (url.includes('/api/barbearia'))
      return json({
        id: 't1',
        nome: 'Navalha de Ouro',
        endereco: '',
        horarios: [],
        pronto: responses?.pronto ?? true,
        ...responses?.barbearia,
      })
    if (url.includes('/api/avaliacoes')) return json(responses?.destaques ?? [])
    if (url.includes('/api/servicos/mais-usados')) return json({ ids: responses?.maisUsados ?? [] })
    if (url.includes('/api/servicos')) return json(responses?.servicos ?? [])
    if (url.includes('/api/planos')) return json(responses?.planos ?? [])
    if (url.includes('/api/assinantes')) return json(responses?.assinaturas ?? [])
    if (new URL(url, 'http://localhost').pathname === '/api/rede/vinculo')
      return json({ vinculo: null, podeVincular: false, motivo: null, impedePlanoLocal: false })
    return json([])
  })
  vi.stubGlobal('fetch', fetchMock)

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<SitePage />} />
          <Route path="/servicos" element={<div>página de serviços</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

  return { ...view, fetchMock }
}

describe('SitePage', () => {
  beforeEach(() => useAuthStore.setState({ clienteToken: null, cliente: null }))
  afterEach(() => vi.unstubAllGlobals())

  it('oferece entrada na conta somente para visitante', () => {
    renderPage()

    expect(screen.getByText('Já é cliente?')).toBeInTheDocument()
    expect(screen.getByText('Entrar na minha conta')).toBeInTheDocument()
  })

  it('não mostra convite de login quando o cliente já está autenticado', () => {
    useAuthStore.setState({ clienteToken: 'token', cliente })
    renderPage()

    expect(screen.getByRole('button', { name: /Minha conta/i })).toBeInTheDocument()
    expect(screen.queryByText('Já é cliente?')).toBeNull()
    expect(screen.queryByText('Entrar na minha conta')).toBeNull()
  })

  it('marca a assinatura vigente como plano atual e não oferece nova contratação', async () => {
    useAuthStore.setState({ clienteToken: 'token', cliente })
    renderPage({
      planos: [
        {
          id: 'plano-ouro',
          nome: 'Clube Ouro',
          precoMensal: 129,
          ciclo: 'mensal',
          servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 2 }],
          assinantesAtivos: 1,
        },
      ],
      assinaturas: [
        {
          id: 'sub-1',
          clienteId: cliente.id,
          clienteNome: cliente.nome,
          planoId: 'plano-ouro',
          planoNome: 'Clube Ouro',
          status: 'ativo',
          usoCicloLabel: '0/2 serviços',
          proximaCobranca: '21/10/2026',
        },
      ],
    })

    expect(await screen.findByText('SEU PLANO ATUAL')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '✓ Plano atual' })).toHaveAttribute('aria-current', 'true')
    expect(screen.queryByRole('button', { name: 'Assinar' })).not.toBeInTheDocument()
  })

  it('oferece troca, em vez de nova assinatura, nos demais planos', async () => {
    useAuthStore.setState({ clienteToken: 'token', cliente })
    renderPage({
      planos: [
        {
          id: 'plano-prata',
          nome: 'Clube Prata',
          precoMensal: 89,
          ciclo: 'mensal',
          servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 1 }],
          assinantesAtivos: 1,
        },
        {
          id: 'plano-ouro',
          nome: 'Clube Ouro',
          precoMensal: 129,
          ciclo: 'mensal',
          servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 2 }],
          assinantesAtivos: 1,
        },
      ],
      assinaturas: [
        {
          id: 'sub-1',
          clienteId: cliente.id,
          clienteNome: cliente.nome,
          planoId: 'plano-prata',
          planoNome: 'Clube Prata',
          status: 'ativo',
          usoCicloLabel: '0/1 serviço',
          proximaCobranca: '21/10/2026',
        },
      ],
    })

    expect(await screen.findByRole('button', { name: 'Trocar para este plano' })).toBeEnabled()
  })

  it('não consulta assinatura privada para visitante', async () => {
    const { fetchMock } = renderPage()

    await screen.findByText('Já é cliente?')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/assinantes'))).toBe(false)
  })

  it('na home mostra só uma prévia dos planos e leva para a lista completa', async () => {
    const plano = (id: string, nome: string, assinantesAtivos: number) => ({
      id, nome, precoMensal: 99, ciclo: 'mensal', assinantesAtivos,
      servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 1 }],
    })
    renderPage({ planos: [plano('p1', 'Plano Barba', 0), plano('p2', 'Plano Clube', 0), plano('p3', 'Plano Premium', 4)] })

    // O mais popular sobe para a prévia; o excedente fica em /planos.
    expect(await screen.findByText('Plano Premium')).toBeInTheDocument()
    expect(screen.getByText('Plano Barba')).toBeInTheDocument()
    expect(screen.queryByText('Plano Clube')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver todos os 3 planos' })).toBeInTheDocument()
  })

  it('sem planos, não mostra a seção de assinatura', () => {
    renderPage({ planos: [] })

    expect(screen.queryByText('Planos de assinatura')).not.toBeInTheDocument()
  })

  it('na home mostra só os 5 serviços mais agendados e leva para o catálogo completo', async () => {
    const servicos = ['Corte', 'Barba', 'Sobrancelha', 'Pigmentação', 'Luzes', 'Hidratação', 'Relaxamento'].map((nome, i) => ({
      id: `s${i}`, nome, duracaoMin: 30, preco: 50, comissaoPct: 40, tipo: 'servico', ativo: true, cobrePorAssinatura: false,
    }))
    renderPage({ servicos, maisUsados: ['s6', 's5'] })

    // Os mais agendados sobem; o resto completa na ordem do catálogo.
    expect(await screen.findByText('Relaxamento')).toBeInTheDocument()
    expect(screen.getByText('Hidratação')).toBeInTheDocument()
    expect(screen.getByText('Corte')).toBeInTheDocument()
    expect(screen.getByText('Sobrancelha')).toBeInTheDocument()
    expect(screen.queryByText('Pigmentação')).not.toBeInTheDocument()
    expect(screen.queryByText('Luzes')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver todos os 7 serviços' })).toBeInTheDocument()
  })

  it('com poucos serviços e planos, ainda oferece "Ver todos" para as páginas completas', async () => {
    const user = userEvent.setup()
    renderPage({
      servicos: [{ id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 40, tipo: 'servico', ativo: true, cobrePorAssinatura: false }],
      planos: [{ id: 'p1', nome: 'Clube', precoMensal: 99, ciclo: 'mensal', assinantesAtivos: 0, servicosIncluidos: [] }],
    })

    expect(await screen.findByText('Corte')).toBeInTheDocument()
    await screen.findByText('Clube')
    // Links de verdade (os buscadores seguem): serviços e planos.
    const links = screen.getAllByRole('link', { name: 'Ver todos ›' })
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/servicos', '/planos'])
    expect(links).toHaveLength(2)
    expect(screen.queryByRole('link', { name: /Ver todos os/ })).not.toBeInTheDocument()

    await user.click(links[0])
    expect(await screen.findByText('página de serviços')).toBeInTheDocument()
  })
  it('barbearia ainda não configurada mostra "em preparação" em vez da vitrine', async () => {
    renderPage({ pronto: false })
    expect(await screen.findByText('Estamos preparando tudo para você agendar online. Volte em breve.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Agendar horário/ })).not.toBeInTheDocument()
  })

  it('com o ponto marcado pelo dono, o mapa e o "Como chegar" usam as coordenadas (iframe de sempre)', async () => {
    renderPage({ barbearia: { endereco: 'Praça da Sé, 100 - Sé, São Paulo - SP', localizacao: { lat: -23.55039, lng: -46.633911 } } })

    const mapa = await screen.findByTitle('Mapa — Praça da Sé, 100 - Sé, São Paulo - SP')
    expect(mapa.getAttribute('src')).toBe('https://www.google.com/maps?q=-23.550390%2C-46.633911&z=17&output=embed')
    const links = screen.getAllByRole('link', { name: /Como chegar/i })
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link.getAttribute('href')).toContain('destination=-23.550390%2C-46.633911')
    }
  })

  it('sem avaliações reais, não mostra depoimentos de exemplo', async () => {
    renderPage()
    expect((await screen.findAllByText('Navalha de Ouro')).length).toBeGreaterThan(0)
    expect(screen.queryByText('O que dizem os clientes')).not.toBeInTheDocument()
  })
})
