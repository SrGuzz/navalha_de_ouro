import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfiguracoesPage } from './ConfiguracoesPage'

const settings = {
  minAdvanceMinutes: 0,
  maxAdvanceDays: 60,
  slotMinutes: 30,
  allowCancellation: true,
  cancellationLimitHours: 2,
  reminderLeadMinutes: 1440,
  allowReschedule: true,
  allowNoPreference: true,
  requireVerifiedPhone: false,
}

let escritas: Array<{ method: string; url: string; body: Record<string, unknown> }> = []

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ConfiguracoesPage />
    </QueryClientProvider>,
  )
}

describe('Configurações > Regras de agendamento (persistidas)', () => {
  beforeEach(() => {
    escritas = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const url = String(input)
        if (method !== 'GET') {
          escritas.push({ method, url, body: JSON.parse(String(init?.body ?? '{}')) })
          return new Response(JSON.stringify(settings), { headers: { 'Content-Type': 'application/json' } })
        }
        if (url.includes('/api/configuracoes/agendamento')) {
          return new Response(JSON.stringify(settings), { headers: { 'Content-Type': 'application/json' } })
        }
        if (url.includes('/api/barbearia')) {
          return new Response(JSON.stringify({ id: 'x', nome: 'X', horarios: [] }), {
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  it('carrega as regras do backend e salva a alteração de intervalo', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Regras de agendamento' }))

    // Muda o intervalo de horários para 20 min e salva.
    await waitFor(() => expect(screen.getByRole('button', { name: '20 min' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '20 min' }))
    await user.click(screen.getByRole('button', { name: 'Salvar regras' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('PATCH')
    expect(escritas[0].url).toContain('/api/configuracoes/agendamento')
    expect(escritas[0].body.slotMinutes).toBe(20)
  })

  it('escolhe quanto tempo antes sai o lembrete pelo WhatsApp', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Regras de agendamento' }))
    const lembrete = await screen.findByRole('group', { name: 'Antecedência do lembrete' })
    expect(within(lembrete).getByRole('button', { name: '1 dia antes' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(lembrete).getByRole('button', { name: '2h antes' }))
    await user.click(screen.getByRole('button', { name: 'Salvar regras' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body.reminderLeadMinutes).toBe(120)
  })

  it('altera os interruptores e persiste o novo valor', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Regras de agendamento' }))
    const remarcacao = await screen.findByRole('switch', { name: 'Permitir remarcação' })
    expect(remarcacao).toBeChecked()

    await user.click(remarcacao)
    expect(remarcacao).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Salvar regras' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Salvar regras' }))
    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body.allowReschedule).toBe(false)
  })

  // P2: um 422 no salvar NÃO pode deixar o valor recusado aparentando estar
  // salvo. A UI deve voltar ao último valor confirmado pelo backend (slot 30).
  it('em erro 422 no salvar, reverte para o valor do backend (sem estado fantasma)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const url = String(input)
        if (method !== 'GET') {
          return new Response(JSON.stringify({ message: 'Valor inválido.' }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.includes('/api/configuracoes/agendamento')) {
          return new Response(JSON.stringify(settings), { headers: { 'Content-Type': 'application/json' } })
        }
        if (url.includes('/api/barbearia')) {
          return new Response(JSON.stringify({ id: 'x', nome: 'X', horarios: [] }), { headers: { 'Content-Type': 'application/json' } })
        }
        return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Regras de agendamento' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '20 min' })).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '20 min' }))
    expect(screen.getByRole('button', { name: 'Salvar regras' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Salvar regras' }))

    // Após o 422: rascunho descartado (Salvar desabilitado) e o valor volta a 30.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar regras' })).toBeDisabled())
    // "30 min" existe no intervalo (1º) e na antecedência; o slot é o primeiro.
    expect(screen.getAllByRole('button', { name: '30 min' })[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '20 min' })).toHaveAttribute('aria-pressed', 'false')
  })
})
