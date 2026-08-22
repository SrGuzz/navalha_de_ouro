import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PrimeirosPassosPage } from './PrimeirosPassosPage'

type Checks = Record<string, boolean>

function stubReadiness(checks: Checks) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({ checks, bookingReady: checks.booking_ready, completed: checks.booking_ready }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  )
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PrimeirosPassosPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const TUDO_FALSE: Checks = {
  profile_configured: false,
  schedule_configured: false,
  has_active_service: false,
  has_active_barber: false,
  whatsapp_ready: false,
  payment_ready: false,
  booking_ready: false,
}

describe('Primeiros passos (data-driven)', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()))
  afterEach(() => vi.unstubAllGlobals())

  it('marca como feito o que a prontidão diz estar pronto', async () => {
    stubReadiness({ ...TUDO_FALSE, has_active_service: true, schedule_configured: true })
    renderPage()

    // O passo de serviços aparece como concluído; barbeiros, não.
    await waitFor(() =>
      expect(screen.getByLabelText('Cadastrar serviços (concluído)')).toBeInTheDocument(),
    )
    expect(screen.getByLabelText('Cadastrar barbeiros (pendente)')).toBeInTheDocument()
  })

  it('anuncia quando a barbearia já pode receber agendamentos', async () => {
    stubReadiness({
      ...TUDO_FALSE,
      profile_configured: true,
      schedule_configured: true,
      has_active_service: true,
      has_active_barber: true,
      booking_ready: true,
    })
    renderPage()

    await waitFor(() =>
      expect(screen.getByText(/já pode receber agendamentos/i)).toBeInTheDocument(),
    )
  })

  it('conta o progresso dos itens essenciais quando ainda não está pronto', async () => {
    stubReadiness({ ...TUDO_FALSE, profile_configured: true })
    renderPage()

    // 1 de 4 essenciais concluídos (profile).
    await waitFor(() => expect(screen.getByText(/1 de 4 concluídos/i)).toBeInTheDocument())
  })
})
