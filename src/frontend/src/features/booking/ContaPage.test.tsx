import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ContaPage } from './ContaPage'

const cliente = {
  id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', email: 't@x.com',
  clienteDesde: '2023-01-01', visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0, temSenha: true,
}
const agendamentoFuturo = {
  id: 'a1', clienteId: 'c1', clienteNome: 'Thiago Prado', servicoId: 's1', servicoNome: 'Corte',
  barbeiroId: 'b1', data: '2099-01-01', inicioMin: 600, duracaoMin: 30, status: 'agendado', pago: false, assinante: false,
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function stub(barbearia: unknown = [], assinantes: unknown[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = String(input)
      if (url.includes('/api/agendamentos')) return json([agendamentoFuturo])
      if (url.includes('/api/clientes/')) return json(cliente)
      if (url.includes('/api/assinantes')) return json(assinantes)
      if (url.includes('/api/avaliacoes')) return json([])
      if (url.includes('/api/barbeiros')) return json([])
      if (url.includes('/api/barbearia')) return json(barbearia)
      return json([])
    }),
  )
}

function renderConta() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/conta']}>
        <ContaPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ContaPage (perfil)', () => {
  beforeEach(() => seedAuthState({ clienteToken: 't', cliente }))
  afterEach(() => vi.unstubAllGlobals())

  it('mostra os dados do cliente', async () => {
    stub()
    renderConta()

    expect(await screen.findByText('Meus dados')).toBeInTheDocument()
    expect(screen.getByText('Olá, Thiago')).toBeInTheDocument()
    expect(screen.getByText('Assinaturas e cartões')).toBeInTheDocument()
  })

  it('NÃO exibe mais a lista de agendamentos no perfil (foi para /agendamentos)', async () => {
    stub()
    renderConta()

    expect(await screen.findByText('Meus dados')).toBeInTheDocument()
    expect(screen.queryByText('Próximo agendamento')).toBeNull()
    expect(screen.queryByText('Meus agendamentos')).toBeNull()
    // Sem cards de agendamento → nenhum botão "Cancelar" (o do form só surge ao editar).
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
  })

  it('quem trocou de plano vê o uso do plano ativo, não o da assinatura cancelada', async () => {
    const base = { clienteId: 'c1', clienteNome: 'Thiago Prado', contractedBenefits: [], paymentMethod: null }
    stub([], [
      { ...base, id: 'as-velha', planoId: 'p1', planoNome: 'Plano Premium', status: 'cancelado', usoCiclo: null },
      {
        ...base, id: 'as-nova', planoId: 'p2', planoNome: 'Plano Clube', status: 'ativo',
        usoCiclo: { inicio: '2026-10-20', fim: '2026-11-19', itens: [{ servicoNome: 'Barba Completa', usados: 1, limite: 2 }] },
      },
    ])
    renderConta()

    expect(await screen.findByText('Meu plano')).toBeInTheDocument()
    expect(screen.getByText('1 de 2 usados')).toBeInTheDocument()
    expect(screen.getByText(/Assinante — Plano Clube/)).toBeInTheDocument()
  })

  it('cartão fidelidade usa a meta configurada pela barbearia', async () => {
    stub({ id: 'x', nome: 'B', horarios: [], fidelidade: { ativa: true, meta: 5 } })
    renderConta()

    expect(await screen.findByText('Meus dados')).toBeInTheDocument()
    expect(await screen.findByText('2 / 5')).toBeInTheDocument()
  })

  it('sem programa de fidelidade, o cartão não aparece', async () => {
    stub({ id: 'x', nome: 'B', horarios: [], fidelidade: { ativa: false, meta: 10 } })
    renderConta()

    expect(await screen.findByText('Meus dados')).toBeInTheDocument()
    await screen.findByText('Créditos')
    expect(screen.queryByText('Fidelidade')).toBeNull()
  })
})
