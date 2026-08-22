import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfiguracoesPage } from './ConfiguracoesPage'

const settings = {
  minAdvanceMinutes: 0,
  maxAdvanceDays: 60,
  slotMinutes: 30,
  allowCancellation: true,
  cancellationLimitHours: 2,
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
})
