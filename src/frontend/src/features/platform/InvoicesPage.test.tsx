import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import { InvoicesPage } from './InvoicesPage'

const h = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>>, list: vi.fn() }))

vi.mock('./api', () => ({ listInvoices: (p: Record<string, unknown>) => h.list(p) }))

function row(page: number) {
  return { id: `i-${page}`, tenantId: 't', tenantNome: `Fatura pg ${page}`, amount: '50.00', status: 'pending', provider: 'asaas', providerPaymentId: null, dueAt: null, paidAt: null }
}

beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
  h.calls = []
  h.list.mockImplementation(async (params: Record<string, unknown>) => {
    h.calls.push({ ...params })
    if (params.status === 'cancelled') return { data: [], current_page: 1, last_page: 1, per_page: 20, total: 0 }
    if (params.status === 'paid') {
      return { data: [{ ...row(1), id: 'i-paid', tenantNome: 'Fatura Paga', status: 'paid', paidAt: '2026-01-01' }], current_page: 1, last_page: 1, per_page: 20, total: 1 }
    }
    return { data: [row(Number(params.page))], current_page: Number(params.page), last_page: 3, per_page: 20, total: 60 }
  })
})
afterEach(() => vi.clearAllMocks())

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <InvoicesPage />
    </QueryClientProvider>,
  )
}

describe('InvoicesPage — paginação server-side e filtro (P7)', () => {
  it('usa paginação do backend e troca de página envia page ao servidor', async () => {
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText('Fatura pg 1')).toBeInTheDocument()
    expect(h.calls[0]).toMatchObject({ page: 1, perPage: 20 })
    // Só a página atual é renderizada (60 no total, 1 linha) — sem dataset inteiro.
    expect(screen.getByText('60 registro(s)')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Próxima' }))
    expect(await screen.findByText('Fatura pg 2')).toBeInTheDocument()
    expect(h.calls.at(-1)).toMatchObject({ page: 2 })
  })

  it('mudar o filtro reseta para a página 1 (não fica preso na página 2)', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Fatura pg 1')

    await user.click(screen.getByRole('button', { name: 'Próxima' }))
    await screen.findByText('Fatura pg 2')

    // Aplica filtro "Paga" — deve voltar para page 1.
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Paga' }))

    await waitFor(() => expect(h.calls.at(-1)).toMatchObject({ page: 1, status: 'paid' }))
    expect(await screen.findByText('Fatura Paga')).toBeInTheDocument()
    expect(screen.queryByText('Fatura pg 2')).toBeNull()
  })

  it('erro na query mostra estado de erro (não fica em loading infinito)', async () => {
    h.list.mockRejectedValue(new ApiError(500, 'boom'))
    renderPage()
    expect(await screen.findByText(/Serviço temporariamente indisponível/i)).toBeInTheDocument()
    expect(screen.queryByText('Carregando…')).toBeNull()
  })

  it('filtro sem resultado mostra empty state', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Fatura pg 1')

    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Cancelada' }))

    expect(await screen.findByText('Nenhuma fatura encontrada.')).toBeInTheDocument()
  })
})
