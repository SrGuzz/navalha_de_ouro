import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AgendamentosPage } from './AgendamentosPage'
import { useBookingStore } from './store'

const h = vi.hoisted(() => ({success: vi.fn()}))
vi.mock('sonner', () => ({toast: {success: h.success, info: vi.fn()}}))

const cliente = { id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', clienteDesde: '2023-01-01', visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0 }
const base = { clienteId: 'c1', clienteNome: 'Thiago Prado', servicoId: 's1', barbeiroId: 'b1', duracaoMin: 30, status: 'agendado', pago: false, assinante: false }

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function fakeFetch(agendamentos: unknown[], onPatch: (url: string) => Response) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (method === 'PATCH' && url.includes('/api/agendamentos/')) return onPatch(url)
    if (url.includes('/api/agendamentos')) return json(agendamentos)
    if (url.includes('/api/barbearia')) return json({ id: 't', nome: 'Barbearia X', endereco: 'Rua Y, 10', horarios: [] })
    if (url.includes('/api/barbeiros')) return json([{ id: 'b1', nome: 'Bruno', iniciais: 'BR', cor: '#000', especialidades: '', notaMedia: 4.9, avaliacoes: 1, horario: '', diasTrabalho: [0, 1, 2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140, ativo: true }])
    return json([])
  })
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/agendamentos']}>
        <AgendamentosPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AgendamentosPage', () => {
  beforeEach(() => {
    h.success.mockReset()
    seedAuthState({ clienteToken: 't', cliente })
    useBookingStore.getState().reset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('em 422 no cancelar: o agendamento permanece e o PATCH é tentado uma única vez', async () => {
    let patchCount = 0
    vi.stubGlobal('fetch', fakeFetch(
      [{ ...base, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600 }],
      () => {
        patchCount++
        return new Response(JSON.stringify({ message: 'Cancelamento fora do prazo permitido.' }), { status: 422, headers: { 'Content-Type': 'application/json' } })
      },
    ))
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText('Corte')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    await waitFor(() => expect(patchCount).toBe(1))
    expect(await screen.findByText('Corte')).toBeInTheDocument()
    expect(screen.queryByText('Cancelado')).toBeNull()
  })

  it.each([
    ['requested', 'Estorno solicitado'], ['pending', 'Aguardando confirmação do estorno'],
    ['completed', 'Estorno concluído'], ['failed', 'Estorno falhou'],
  ])('cancelamento usa o estado %s retornado pelo servidor', async (refundStatus, label) => {
    const a = {...base, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600, pago: true, formaPagamento: 'pix'}
    vi.stubGlobal('fetch', fakeFetch([a], () => json({...a, status: 'cancelado', refundStatus})))
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', {name: 'Cancelar'}))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Cancelar'}))
    await waitFor(() => expect(h.success).toHaveBeenCalledWith(expect.stringContaining(label)))
  })

  it('cancela qualquer futuro direto (não só o mais próximo)', async () => {
    let patchedUrl = ''
    vi.stubGlobal('fetch', fakeFetch(
      [
        { ...base, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600 },
        { ...base, id: 'a2', servicoNome: 'Barba', data: '2099-02-01', inicioMin: 660 },
      ],
      (url) => {
        patchedUrl = url
        return json({ ...base, id: 'a2', servicoNome: 'Barba', status: 'cancelado' })
      },
    ))
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText('Barba')).toBeInTheDocument()
    // Um "Cancelar" por card (Próximos), na ordem asc por data: a1 (Corte), a2 (Barba).
    const botoes = screen.getAllByRole('button', { name: 'Cancelar' })
    expect(botoes).toHaveLength(2)

    await user.click(botoes[1])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Barba/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    await waitFor(() => expect(patchedUrl).toContain('/api/agendamentos/a2'))
  })

  it('separa Próximos de Passados nas abas', async () => {
    vi.stubGlobal('fetch', fakeFetch(
      [
        { ...base, id: 'a1', servicoNome: 'Corte Futuro', data: '2099-01-01', inicioMin: 600 },
        { ...base, id: 'a0', servicoNome: 'Corte Antigo', data: '2000-01-01', inicioMin: 600, status: 'concluido' },
      ],
      () => json({}),
    ))
    const user = userEvent.setup()
    renderPage()

    // Aba Próximos (default) mostra o futuro, não o passado.
    expect(await screen.findByText('Corte Futuro')).toBeInTheDocument()
    expect(screen.queryByText('Corte Antigo')).toBeNull()

    // Passados mostra o histórico (sem ação de cancelar).
    await user.click(screen.getByRole('button', { name: 'Passados' }))
    expect(await screen.findByText('Corte Antigo')).toBeInTheDocument()
    expect(screen.queryByText('Corte Futuro')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
  })

  it('usa a identidade dourada nas ações do agendamento', async () => {
    vi.stubGlobal('fetch', fakeFetch(
      [{ ...base, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600 }],
      () => json({}),
    ))
    renderPage()

    expect(await screen.findByRole('button', { name: 'Reagendar' })).toHaveClass('bg-gold')
    expect(screen.getByRole('button', { name: 'Ver local' })).toHaveClass('border-gold/50', 'text-gold')
  })

  it('inicia o reagendamento no passo de data e horário com o id existente', async () => {
    vi.stubGlobal('fetch', fakeFetch(
      [{ ...base, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600 }],
      () => json({}),
    ))
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Reagendar' }))

    expect(useBookingStore.getState()).toMatchObject({
      step: 3,
      reagendamentoId: 'a1',
      servicoId: 's1',
      barbeiroId: 'b1',
      dia: '2099-01-01',
      horario: undefined,
    })
  })
  it('PIX pendente: oferece "Pagar agora com PIX" e retoma a cobrança do mesmo horário', async () => {
    vi.stubGlobal('fetch', fakeFetch(
      [
        { ...base, id: 'a1', servicoNome: 'Corte', data: '2099-01-01', inicioMin: 600, status: 'aguardando_pagamento', formaPagamento: 'pix' },
        { ...base, id: 'a2', servicoNome: 'Barba', data: '2099-01-02', inicioMin: 660, formaPagamento: 'local' },
      ],
      () => json({}),
    ))
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Corte')
    const botoes = screen.getAllByRole('button', { name: 'Pagar agora com PIX' })
    expect(botoes).toHaveLength(1) // só o horário com PIX pendente
    await user.click(botoes[0])

    const st = useBookingStore.getState()
    expect(st.agendamentoCriadoId).toBe('a1')
    expect(st.formaPagamento).toBe('pix')
    expect(st.horario).toBe('10:00')
  })
})
