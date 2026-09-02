import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { ContaPage } from './ContaPage'

const cliente = {
  id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', email: 't@x.com',
  clienteDesde: '2023-01-01', visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0, temSenha: true,
}
const proximo = {
  id: 'a1', clienteId: 'c1', clienteNome: 'Thiago Prado', servicoId: 's1', servicoNome: 'Corte',
  barbeiroId: 'b1', data: '2099-01-01', inicioMin: 600, duracaoMin: 30, status: 'agendado', pago: false, assinante: false,
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

let patchCount = 0

function stub(patchStatus: number) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (method === 'PATCH' && url.includes('/api/agendamentos/')) {
        patchCount++
        return new Response(JSON.stringify({ message: 'Cancelamento fora do prazo permitido.' }), {
          status: patchStatus,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/agendamentos')) return json([proximo])
      if (url.includes('/api/clientes/')) return json(cliente)
      if (url.includes('/api/assinantes')) return json([])
      if (url.includes('/api/avaliacoes')) return json([])
      if (url.includes('/api/barbeiros')) return json([{ id: 'b1', nome: 'Bruno', iniciais: 'BR', cor: '#000', especialidades: '', notaMedia: 4.9, avaliacoes: 1, horario: '', diasTrabalho: [0, 1, 2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140, ativo: true }])
      if (url.includes('/api/servicos')) return json([{ id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false }])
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

describe('ContaPage — cancelamento rejeitado pelo backend (P3)', () => {
  beforeEach(() => {
    patchCount = 0
    useAuthStore.setState({ clienteToken: 't', cliente })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('em 422/403 no cancelar: agendamento permanece, sem cancelamento fantasma, PATCH uma única vez', async () => {
    stub(422)
    const user = userEvent.setup()
    renderConta()

    // Card do próximo agendamento aparece.
    expect(await screen.findByText('Próximo agendamento')).toBeInTheDocument()

    // Abre o diálogo de cancelamento (botão "Cancelar" do card).
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    const dialog = await screen.findByRole('dialog')

    // Confirma o cancelamento (botão "Cancelar" dentro do diálogo).
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    // O PATCH foi tentado uma única vez (o diálogo fecha após confirmar).
    await waitFor(() => expect(patchCount).toBe(1))

    // Não houve cancelamento fantasma: o agendamento continua ativo (card presente),
    // e nenhuma linha "Cancelado" aparece.
    expect(await screen.findByText('Próximo agendamento')).toBeInTheDocument()
    expect(screen.queryByText('Cancelado')).toBeNull()
  })
  // Isolamento de cache do cliente é coberto pelo login-clears em
  // src/app/cache-isolation.test.tsx (garantia forte: a sessão que ENTRA começa
  // com cache limpo, sem repopulação de corrida no logout).
})

describe('ContaPage — cancelar qualquer futuro, não só o mais próximo', () => {
  const maisProximo = { ...proximo, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600 }
  const futuroSeguinte = { ...proximo, id: 'a2', servicoNome: 'Barba', data: '2099-02-01', inicioMin: 660 }
  let patchedUrl = ''

  function stubDois() {
    patchedUrl = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'PATCH' && url.includes('/api/agendamentos/')) {
          patchedUrl = url
          return json({ ...futuroSeguinte, status: 'cancelado' })
        }
        if (url.includes('/api/agendamentos')) return json([maisProximo, futuroSeguinte])
        if (url.includes('/api/clientes/')) return json(cliente)
        if (url.includes('/api/assinantes')) return json([])
        if (url.includes('/api/avaliacoes')) return json([])
        if (url.includes('/api/barbeiros')) return json([{ id: 'b1', nome: 'Bruno', iniciais: 'BR', cor: '#000', especialidades: '', notaMedia: 4.9, avaliacoes: 1, horario: '', diasTrabalho: [0, 1, 2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140, ativo: true }])
        if (url.includes('/api/servicos')) return json([{ id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false }])
        return json([])
      }),
    )
  }

  beforeEach(() => {
    useAuthStore.setState({ clienteToken: 't', cliente })
    stubDois()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('o futuro seguinte (não o mais próximo) tem ação de cancelar e cancela a si mesmo', async () => {
    const user = userEvent.setup()
    renderConta()

    // O mais próximo (a1) vira o destaque; o seguinte (a2) aparece na lista.
    expect(await screen.findByText('Próximo agendamento')).toBeInTheDocument()
    expect(await screen.findByText('Barba')).toBeInTheDocument()

    // Há dois botões "Cancelar": o do destaque (a1) e o da linha do a2 — antes o
    // a2 não tinha ação nenhuma. O da linha vem depois do destaque no DOM.
    const botoes = screen.getAllByRole('button', { name: 'Cancelar' })
    expect(botoes).toHaveLength(2)

    await user.click(botoes[1])
    const dialog = await screen.findByRole('dialog')
    // O diálogo descreve o a2 (Barba), não o mais próximo (Corte).
    expect(within(dialog).getByText(/Barba/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    // O PATCH foi para o a2 — cancelou o futuro seguinte diretamente, sem
    // precisar cancelar o mais próximo antes.
    await waitFor(() => expect(patchedUrl).toContain('/api/agendamentos/a2'))
  })
})
