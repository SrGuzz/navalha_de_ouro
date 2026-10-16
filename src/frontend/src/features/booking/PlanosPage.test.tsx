import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { PlanosPage } from './PlanosPage'

const cliente = {
  id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', clienteDesde: '2023-01-01',
  visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0,
}

function plano(id: string, nome: string, precoMensal: number, assinantesAtivos = 0, extra: object = {}) {
  return {
    id, nome, precoMensal, ciclo: 'mensal', assinantesAtivos,
    servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 2 }],
    ...extra,
  }
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function renderPage(responses: { planos: unknown[] | 'erro'; assinaturas?: unknown[]; vendePlanos?: boolean; vinculoDeRede?: unknown; impedePlanoLocal?: boolean; rede?: () => Response | Promise<Response> }) {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    if (url.includes('/api/planos')) {
      if (responses.planos === 'erro') return new Response(JSON.stringify({ message: 'x' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
      return json(responses.planos)
    }
    if (url.includes('/api/assinantes')) return json(responses.assinaturas ?? [])
    if (url.includes('/api/rede/vinculo')) return responses.rede ? responses.rede() : json({ vinculo: responses.vinculoDeRede ?? null, podeVincular: !responses.vinculoDeRede, motivo: null, impedePlanoLocal: responses.impedePlanoLocal ?? !!responses.vinculoDeRede })
    if (url.includes('/api/barbearia')) return json({ nome: 'Barbearia', regras: { vendePlanos: responses.vendePlanos ?? true } })
    return json([])
  }))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/planos']}>
        <PlanosPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PlanosPage', () => {
  beforeEach(() => useAuthStore.setState({ clienteToken: null, cliente: null }))
  afterEach(() => vi.unstubAllGlobals())

  it('lista todos os planos com serviços, ilimitado e benefícios extras', async () => {
    renderPage({
      planos: [
        plano('p1', 'Plano Barba', 99),
        plano('p2', 'Plano Clube', 159, 0, {
          servicosIncluidos: [{ servicoId: 's2', servicoNome: 'Barba', quantidade: 'ilimitado' }],
          beneficiosExtras: '10% em produtos',
        }),
        plano('p3', 'Plano Premium', 229),
        plano('p4', 'Plano Família', 299),
      ],
    })

    expect(await screen.findByText('Plano Família')).toBeInTheDocument()
    expect(screen.getByText('Plano Barba')).toBeInTheDocument()
    expect(screen.getByText('Plano Premium')).toBeInTheDocument()
    expect(screen.getByText(/Ilimitado\s+Barba/)).toBeInTheDocument()
    expect(screen.getByText(/10% em produtos/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Assinar' })).toHaveLength(4)
  })

  it('mostra o plano atual primeiro e oferece troca nos demais', async () => {
    useAuthStore.setState({ clienteToken: 'token', cliente })
    renderPage({
      planos: [plano('p1', 'Plano Barba', 99), plano('p2', 'Plano Clube', 159), plano('p3', 'Plano Premium', 229)],
      assinaturas: [{ id: 'sub-1', clienteId: 'c1', clienteNome: 'Thiago', planoId: 'p3', planoNome: 'Plano Premium', status: 'ativo', usoCicloLabel: '', proximaCobranca: '' }],
    })

    expect(await screen.findByText('SEU PLANO ATUAL')).toBeInTheDocument()
    const botoes = screen.getAllByRole('button', { name: /Plano atual|Trocar para este plano/ })
    expect(botoes[0]).toHaveTextContent('✓ Plano atual')
    expect(screen.getAllByRole('button', { name: 'Trocar para este plano' })).toHaveLength(2)
  })

  it('marca como mais popular só o plano com mais assinantes', async () => {
    renderPage({ planos: [plano('p1', 'Plano Barba', 99, 1), plano('p2', 'Plano Clube', 159, 5), plano('p3', 'Plano Premium', 229, 2)] })

    const selo = await screen.findByText('MAIS POPULAR')
    expect(selo.parentElement).toHaveTextContent('Plano Clube')
    expect(screen.getAllByText('MAIS POPULAR')).toHaveLength(1)
  })

  it('sem assinantes ou com empate, nenhum plano recebe o selo', async () => {
    renderPage({ planos: [plano('p1', 'Plano Barba', 99, 2), plano('p2', 'Plano Clube', 159, 2)] })

    expect(await screen.findByText('Plano Clube')).toBeInTheDocument()
    expect(screen.queryByText('MAIS POPULAR')).not.toBeInTheDocument()
  })

  it('avisa quando a barbearia não tem planos', async () => {
    renderPage({ planos: [] })

    expect(await screen.findByText('Nenhum plano disponível')).toBeInTheDocument()
  })

  it('se não conseguir carregar, mostra erro com tentar de novo (não "sem planos")', async () => {
    renderPage({ planos: 'erro' })

    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
    expect(screen.queryByText('Nenhum plano disponível')).not.toBeInTheDocument()
  })
  it('sem venda de planos pelo app, quem não assina vê o aviso; quem assina continua vendo o seu plano', async () => {
    const { unmount } = renderPage({ planos: [plano('p1', 'Plano Ouro', 89.9)], vendePlanos: false })
    expect(await screen.findByText('Esta barbearia não está vendendo planos pelo app no momento.')).toBeInTheDocument()
    expect(screen.queryByText('Plano Ouro')).not.toBeInTheDocument()
    unmount()

    useAuthStore.setState({ clienteToken: 't', cliente: { ...cliente, planoId: 'p1' } as never })
    renderPage({ planos: [plano('p1', 'Plano Ouro', 89.9)], vendePlanos: false })
    expect(await screen.findByText('Plano Ouro')).toBeInTheDocument()
  })

  it('com plano de outra unidade da rede vinculado, não oferece assinar plano local', async () => {
    useAuthStore.setState({ clienteToken: 't', cliente })
    renderPage({
      planos: [plano('p1', 'Plano Barba', 99)],
      vinculoDeRede: { origemNome: 'Unidade Centro', planoNome: 'Clube Rede', status: 'ativo', motivo: null, fimDoCicloPago: null, servicos: [] },
    })

    const botao = await screen.findByRole('button', { name: 'Indisponível com plano da rede' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAttribute('title', 'Você já usa o Clube Rede da unidade Unidade Centro.')
    expect(screen.queryByRole('button', { name: 'Assinar' })).not.toBeInTheDocument()
  })

  it('GET pendente ou 500 mantém contratação bloqueada; retry conhecido libera', async () => {
    useAuthStore.setState({ clienteToken: 't', cliente })
    let responder!: (r: Response) => void
    let chamadas = 0
    renderPage({
      planos: [plano('p1', 'Plano Barba', 99)],
      rede: () => {
        chamadas++
        return chamadas === 1 ? new Promise((resolve) => { responder = resolve }) : json({ vinculo: null, podeVincular: true, motivo: null, impedePlanoLocal: false })
      },
    })
    expect(await screen.findByRole('button', { name: 'Verificando assinatura…' })).toBeDisabled()
    responder(new Response(JSON.stringify({ message: 'Não foi possível consultar a rede.' }), { status: 500, headers: { 'Content-Type': 'application/json' } }))
    const retry = await screen.findByRole('button', { name: 'Tentar novamente' })
    expect(screen.queryByRole('button', { name: 'Assinar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verificando assinatura…' })).toBeDisabled()
    await userEvent.setup().click(retry)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assinar' })).toBeEnabled())
    expect(chamadas).toBe(2)
  })

  it.each([true, false])('vínculo bloqueado respeita impedePlanoLocal=%s do servidor', async (impedePlanoLocal) => {
    useAuthStore.setState({ clienteToken: 't', cliente })
    renderPage({
      planos: [plano('p1', 'Plano Barba', 99)], impedePlanoLocal,
      vinculoDeRede: { origemNome: 'Centro', planoNome: 'Clube Rede', status: 'bloqueado', motivo: 'Ciclo encerrado.', fimDoCicloPago: null, servicos: [] },
    })
    const botao = await screen.findByRole('button', { name: impedePlanoLocal ? 'Indisponível com plano da rede' : 'Assinar' })
    if (impedePlanoLocal) expect(botao).toBeDisabled()
    else expect(botao).toBeEnabled()
  })
})
