import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { useBookingStore } from './store'
import { ServicosClientePage } from './ServicosClientePage'

function servico(id: string, nome: string, extra: object = {}) {
  return { id, nome, duracaoMin: 30, preco: 50, comissaoPct: 40, tipo: 'servico', ativo: true, cobrePorAssinatura: false, ...extra }
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function renderPage(servicos: unknown[], maisUsados: string[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    if (url.includes('/api/servicos/mais-usados')) return json({ ids: maisUsados })
    if (url.includes('/api/servicos')) return json(servicos)
    return json([])
  }))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/servicos']}>
        <Routes>
          <Route path="/servicos" element={<ServicosClientePage />} />
          <Route path="/agendar" element={<div>tela do agendamento</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ServicosClientePage', () => {
  beforeEach(() => {
    useAuthStore.setState({ clienteToken: null, cliente: null })
    useBookingStore.getState().reset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('lista todos os ativos, dos mais agendados para os menos', async () => {
    renderPage(
      [servico('a', 'Corte'), servico('b', 'Barba'), servico('c', 'Sobrancelha'), servico('d', 'Luzes', { ativo: false })],
      ['c', 'a'],
    )

    await screen.findByText('Sobrancelha')
    const nomes = screen.getAllByRole('button').map((b) => b.textContent).filter((t) => t?.includes('min'))
    expect(nomes.map((t) => t?.split('30 min')[0].trim())).toEqual(['Sobrancelha', 'Corte', 'Barba'])
    expect(screen.queryByText('Luzes')).not.toBeInTheDocument()
  })

  it('tocar num serviço abre o agendamento com ele já escolhido', async () => {
    const user = userEvent.setup()
    renderPage([servico('a', 'Corte'), servico('b', 'Barba')])

    await user.click(await screen.findByRole('button', { name: /Barba/ }))

    expect(await screen.findByText('tela do agendamento')).toBeInTheDocument()
    expect(useBookingStore.getState().servicoId).toBe('b')
    expect(useBookingStore.getState().step).toBe(2)
  })

  it('com muitos serviços, busca pelo nome sem diferenciar acento', async () => {
    const user = userEvent.setup()
    renderPage(['Corte', 'Barba', 'Degradê', 'Sobrancelha', 'Pigmentação', 'Luzes', 'Hidratação'].map((n, i) => servico(`s${i}`, n)))

    const busca = await screen.findByRole('searchbox', { name: 'Buscar serviço' })
    await user.type(busca, 'degrade')
    expect(screen.getByText('Degradê')).toBeInTheDocument()
    expect(screen.queryByText('Corte')).not.toBeInTheDocument()

    await user.clear(busca)
    await user.type(busca, 'xyz')
    expect(screen.getByText(/Nenhum serviço encontrado/)).toBeInTheDocument()
  })

  it('com poucos serviços, não mostra a busca', async () => {
    renderPage([servico('a', 'Corte')])

    await screen.findByText('Corte')
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })
})
