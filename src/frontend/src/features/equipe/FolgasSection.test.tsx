import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FolgasSection } from './FolgasSection'
import type { Barbeiro, ExcecaoAgenda } from '@/types/domain'

const rafael = {
  id: 'b1', nome: 'Rafael Torres', iniciais: 'RT', cor: '#C9A227', especialidades: 'Degradê', notaMedia: 5, avaliacoes: 1,
  horario: 'Ter–Sáb', diasTrabalho: [2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140, ativo: true,
} satisfies Barbeiro

const ferias = (data: string, id: string): ExcecaoAgenda => ({
  id, barbeiroId: 'b1', data, diaInteiro: true, inicioMin: null, fimMin: null, tipo: 'ferias', motivo: 'Viagem',
})

let excecoes: ExcecaoAgenda[] = []
let escritas: Array<{ method: string; url: string; body?: Record<string, unknown> }> = []

function stubFetch(resposta: Record<string, unknown> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') return new Response(JSON.stringify(excecoes), { headers: { 'Content-Type': 'application/json' } })
      escritas.push({ method, url: input, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (method === 'DELETE') return new Response(null, { status: 204 })
      return new Response(JSON.stringify({ ...ferias('2099-01-01', 'n1'), criadas: [], agendamentosAfetados: 0, ...resposta }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }),
  )
}

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <FolgasSection barbeiros={[rafael]} />
    </QueryClientProvider>,
  )
}

describe('FolgasSection', () => {
  beforeEach(() => {
    excecoes = []
    escritas = []
  })
  afterEach(() => vi.unstubAllGlobals())

  it('agrupa os dias seguidos de férias em um item e remove todos de uma vez', async () => {
    excecoes = [ferias('2099-07-07', 'e1'), ferias('2099-07-08', 'e2'), ferias('2099-07-09', 'e3')]
    stubFetch()
    const user = userEvent.setup()
    renderSection()

    expect(await screen.findByText('07/07/2099 a 09/07/2099')).toBeInTheDocument()
    expect(screen.getByText('Férias')).toBeInTheDocument()
    expect(screen.getByText('Rafael Torres')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remover Férias de Rafael Torres' }))
    await waitFor(() => expect(escritas.filter((e) => e.method === 'DELETE')).toHaveLength(3))
  })

  it('cadastra um feriado para a barbearia inteira', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderSection()

    expect(await screen.findByText(/Nenhuma folga ou feriado/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ Adicionar' }))
    const dialogo = await screen.findByRole('dialog')
    await user.selectOptions(within(dialogo).getByLabelText('Tipo'), 'feriado')
    await user.type(within(dialogo).getByLabelText('Observação (opcional)'), 'Carnaval')
    await user.click(within(dialogo).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ barbeiroId: null, tipo: 'feriado', diaInteiro: true, motivo: 'Carnaval' })
  })
})
