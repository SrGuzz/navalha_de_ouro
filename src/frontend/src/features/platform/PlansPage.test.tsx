import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlansPage } from './PlansPage'

const h = vi.hoisted(() => ({ update: vi.fn() }))

vi.mock('./api', () => ({
  listPlans: async () => [
    {
      id: 'pro', nome: 'Pro', slug: 'pro', preco: '149.90', priceOnRequest: false, billingInterval: 'monthly', trialDays: 14,
      maxBarbers: 8, maxUsers: 10, maxClients: 500, maxWhatsappMessages: 2000, allowCustomWhatsapp: false, allowOnlinePayments: true,
      features: ['agenda', 'advanced_reports'], ativo: true,
    },
    {
      id: 'rede', nome: 'Rede', slug: 'rede', preco: '899.00', priceOnRequest: true, billingInterval: 'monthly', trialDays: 0,
      maxBarbers: null, maxUsers: null, maxClients: null, maxWhatsappMessages: null, allowCustomWhatsapp: true, allowOnlinePayments: true,
      features: [], ativo: true,
    },
  ],
  updatePlan: (id: string, body: unknown) => h.update(id, body),
  createPlan: vi.fn(),
  togglePlan: vi.fn(),
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><PlansPage /></QueryClientProvider>)
}

beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  h.update.mockResolvedValue({})
})
afterEach(() => vi.clearAllMocks())

describe('PlansPage', () => {
  it('não oferece recursos que o sistema não aplica e preserva os gravados', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click((await screen.findAllByRole('button', { name: 'Editar' }))[0])
    // Recursos ainda não aplicados (agenda, relatórios avançados…) não aparecem como opção.
    expect(screen.queryByText(/Recursos do plano|Features/)).not.toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText('Pagamentos online')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled())
    const body = h.update.mock.calls[0][1] as Record<string, unknown>
    expect(body).toMatchObject({ allowOnlinePayments: true, maxBarbers: 8 })
    // Recursos gravados são preservados; relatórios avançados seguem ligados.
    expect(body.features).toEqual(['agenda', 'advanced_reports'])
  })

  it('o interruptor "Relatórios avançados" liga e desliga o recurso no plano', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click((await screen.findAllByRole('button', { name: 'Editar' }))[0])
    const interruptor = screen.getByRole('switch', { name: 'Relatórios avançados' })
    expect(interruptor).toBeChecked()
    await user.click(interruptor)
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(h.update).toHaveBeenCalled())
    expect((h.update.mock.calls[0][1] as { features: string[] }).features).toEqual(['agenda'])
  })

  it('mostra os planos em cards, com "Sob consulta" no lugar do preço público', async () => {
    renderPage()

    const rede = (await screen.findByRole('heading', { name: 'Rede' })).closest('article') as HTMLElement
    expect(within(rede).getByText('Sob consulta')).toBeInTheDocument()
    expect(within(rede).getAllByText('Ilimitado')).toHaveLength(4) // usuários, barbeiros, clientes, WhatsApp

    const pro = screen.getByRole('heading', { name: 'Pro' }).closest('article') as HTMLElement
    expect(within(pro).queryByText('Sob consulta')).not.toBeInTheDocument()
    expect(within(pro).getByText('Relatórios avançados')).toBeInTheDocument()
  })

  it('o interruptor "Preço sob consulta" vai no corpo salvo', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click((await screen.findAllByRole('button', { name: 'Editar' }))[0])
    const interruptor = screen.getByRole('switch', { name: /preço sob consulta/i })
    expect(interruptor).not.toBeChecked()
    await user.click(interruptor)
    expect(screen.getByText('Valor de cobrança (R$)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(h.update).toHaveBeenCalled())
    expect(h.update.mock.calls[0][1]).toMatchObject({ priceOnRequest: true, preco: 149.9 })
  })
})
